import type { Chapter } from '../db'
import { cleanChapter } from '../epub/clean'
import { countChars, squash } from '../epub/text'
import { castDialogue, type Tone } from './dialogue'
import type { Cast } from './people'
import { indexBlocks, type Position } from './position'
import { rangeBetween } from './range'
import { hush, speak, type Utterance } from '../speech'
import { isAiVoice, type AppVoice } from '../ai-voice/player.svelte'
import type { VoicePlan } from './voice-plan'

export interface Sentence {
  text: string
  start: number
  end: number
  /** Bỏ trống là lời kể. */
  speaker?: string
  /** Lời dẫn ghi rõ tên, nên AI không được đổi. */
  firm?: boolean
  /** Những người chắc chắn không nói câu này. */
  not?: string[]
  /** Các câu cùng số nằm trong một lượt thoại, nên phải cùng một người nói. */
  quote?: number
  tone?: Tone
  /** Ngữ điệu do AI chọn: mức biểu cảm 1 đến 3, cao độ và tốc độ -2 đến 2, khoảng lặng trước câu 0 đến 3. */
  level?: number
  lift?: number
  pace?: number
  pause?: number
  /** Vị trí trong mạch nói, từ 1 (câu mở) xuống -1 (câu kết). */
  arc?: number
}

const MAX_LENGTH = 220
/** Chờ trước mỗi lần thử lại khi giọng bị lỗi. */
const RETRY = [80, 500]
/**
 * Mọi giọng đều không đọc được, thường do mạng chập chờn: chờ lâu dần rồi đọc lại đúng câu đó, tổng cộng vài phút.
 * Dừng hẳn thì người đang nghe phải lấy máy ra bấm lại.
 */
const OUTAGE = [1000, 2000, 4000, 8000, 15_000, 15_000]
const OUTAGE_PATIENCE = 5000
/** Những lỗi mà chờ thêm cũng vô ích. */
const HOPELESS = new Set(['not-allowed', 'language-unavailable', 'voice-unavailable', 'text-too-long', 'invalid-argument'])
/** Giọng online đôi khi kẹt mà không báo lỗi. Quá thời gian này mà chưa ra tiếng thì đọc lại. */
const STALL = 2500
/** Biết tốc độ thường ngày của giọng rồi thì chậm hơn chừng này lần đã coi là kẹt. */
const SLOW = 3
const MIN_STALL = 1800
/** Khựng chừng này lần trong khoảng thời gian này thì đổi hẳn sang giọng khác, dù gọi lại vẫn được. */
const MAX_STALLS = 3
const STALL_WINDOW = 15 * 60_000
/** Giọng AI phải nạp model rồi mới tạo tiếng, câu đầu có thể mất vài giây. */
const AI_PATIENCE = 45_000
/** Số câu tạo tiếng trước cho giọng AI. */
const LOOK_AHEAD = 6
/** Khoảng lặng thay cho câu chỉ có dấu, như "……" hay "***". */
const SILENT_LINE = 350

/**
 * Bỏ dấu ở đầu câu trước khi đưa cho giọng đọc: gặp "... Vâng." các giọng đa ngôn ngữ của Edge im
 * gấp đôi bình thường, còn "……" thì im tới hơn 2 giây. Trả về chuỗi rỗng khi không có gì để đọc.
 */
export function speakable(text: string): string {
  if (!/[\p{L}\p{N}]/u.test(text)) return ''
  return text
    .replace(/^(["“”'‘’«「『(\[]*)[\s.…,;:!?~*·–—-]+/, '$1')
    .replace(/(?:\.{2,}|…)[.…]*(?=\s*[\p{L}\p{N}])/gu, ', ')
    .replace(/(?:\.{2,}|…)[.…]*/g, '…')
    .replace(/ {2,}/g, ' ')
}

/** Cắt đoạn văn thành câu ngắn: vài trình duyệt tự ngừng giữa chừng khi câu quá dài. */
export function splitSentences(text: string, start: number): Sentence[] {
  const sentences: Sentence[] = []
  let position = start
  const push = (part: string) => {
    const length = countChars(part)
    if (length) sentences.push({ text: part.trim(), start: position, end: position + length })
    position += length
  }
  for (const sentence of text.split(/(?<=[.!?…]["”’»)\]]*)\s+/)) {
    let rest = sentence
    while (rest.length > MAX_LENGTH) {
      const window = rest.slice(0, MAX_LENGTH)
      const comma = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '))
      const cut = comma > 60 ? comma + 1 : window.lastIndexOf(' ') > 60 ? window.lastIndexOf(' ') : MAX_LENGTH
      push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    push(rest)
  }
  return sentences
}

/**
 * Gộp những câu liền nhau của cùng một người trong một đoạn, vì sang câu mới là thêm khoảng 1,5 giây im lặng
 * và thêm một lần giọng online có thể bị khựng. Cũng gộp các mẩu của một câu ngập ngừng ("“..." + "Vâng.”").
 * Làm lúc đọc để kịch bản AI đã lưu theo từng mẩu vẫn khớp.
 */
export function joinBroken(sentences: readonly Sentence[]): Sentence[] {
  const joined: Sentence[] = []
  for (const next of sentences) {
    const last = joined.at(-1)
    const continues =
      last && last.start < last.end && last.end === next.start && last.speaker === next.speaker &&
      last.text.length + next.text.length < MAX_LENGTH &&
      (/^["“'‘«「『(]+[\s.…]+$/.test(last.text) ||
        (/(?:\.{2,}|…)$/.test(last.text) && /^\p{Ll}/u.test(next.text)) ||
        // `arc` giảm dần trong một đoạn, nên nhỏ hơn câu trước nghĩa là vẫn cùng đoạn.
        (next.arc !== undefined && last.arc !== undefined && next.arc < last.arc &&
          next.tone === last.tone && next.level === last.level && (next.pause ?? 0) < 2))
    if (!continues) {
      joined.push(next)
      continue
    }
    // Ngữ điệu theo mẩu dài hơn, còn khoảng ngắt là của mẩu đầu.
    const main = next.text.length > last.text.length ? next : last
    joined[joined.length - 1] = { ...main, text: `${last.text} ${next.text}`, start: last.start, end: next.end, pause: last.pause, arc: next.arc }
  }
  // `arc` lúc gộp là của câu cuối để so tiếp. Lượt đọc nhiều câu thì để giọng tự lên xuống.
  const single = new Set(sentences)
  return joined.map((sentence) => (single.has(sentence) || sentence.arc === undefined ? sentence : { ...sentence, arc: 0 }))
}

/** Các câu của một chương, đã bỏ những dòng mà trang đọc cũng ẩn đi. */
export function chapterSentences(row: Chapter, clean: boolean, cast?: Cast): Sentence[] {
  const body = document.createElement('div')
  body.innerHTML = row.html
  const title = clean ? cleanChapter(body, row.title) : ''
  const sentences: Sentence[] = title ? [{ text: title, start: 0, end: 0 }] : []
  const blocks = indexBlocks(body).map(({ start, length }) => ({
    start,
    text: squash(rangeBetween(body, start, start + length)?.toString() ?? ''),
  }))
  if (!cast) {
    for (const { text, start } of blocks) sentences.push(...splitSentences(text, start))
    return sentences
  }
  castDialogue(blocks.map(({ text }) => text), cast).forEach((segments, index) => {
    let { start } = blocks[index]!
    for (const { text, speaker, tone, firm, not } of segments) {
      const quote = start
      const parts = splitSentences(text, start)
      parts.forEach((sentence, i) => {
        const arc = parts.length > 1 ? 1 - (2 * i) / (parts.length - 1) : 0
        sentences.push(speaker ? { ...sentence, arc, speaker, tone, quote, ...(firm ? { firm } : {}), ...(not ? { not } : {}) } : { ...sentence, arc })
      })
      start += countChars(text)
    }
  })
  return sentences
}

interface SpeakerOptions {
  chapterCount: number
  load: (chapter: number) => Promise<Sentence[]>
  /** Đổi tên nước ngoài sang cách viết mà giọng này phát âm đúng. */
  say: (text: string, voice: AppVoice | undefined) => string
  plan: (sentence: Sentence) => VoicePlan<AppVoice>
  /** Giọng của nhân vật bị lỗi (thường do mất mạng). Trả về true nếu đã có giọng khác để thử lại. */
  onVoiceError: (voice: AppVoice | undefined, unreliable: boolean) => boolean
  /** Những câu sắp đọc, để giọng AI tạo tiếng trước. */
  onUpcoming: (next: { text: string; voice: AppVoice; rate: number }[]) => void
  onSentence: (chapter: number, sentence: Sentence) => void
  onState: (state: 'playing' | 'paused' | 'stopped', error?: string) => void
}

export const canSpeak = () => typeof speechSynthesis !== 'undefined'

/** Đọc thành tiếng bằng giọng có sẵn trong máy, tự sang chương sau. */
export class Speaker {
  #options: SpeakerOptions
  #chapter = 0
  #sentences: Sentence[] = []
  #index = 0
  #turn = 0
  /** Đang lùi sang chương trước: số câu tính từ cuối chương đó. 0 là không lùi. */
  #rewind = 0
  /** Đang đọc hoặc đang trong khoảng lặng giữa hai câu. */
  #active = false
  #gap: ReturnType<typeof setTimeout> | undefined
  #stall: ReturnType<typeof setTimeout> | undefined
  /** Thời gian mỗi giọng thường cần để ra chữ đầu tiên, mili giây. */
  readonly #usual = new Map<string, number>()
  /** Những lần mỗi giọng bị khựng gần đây. */
  readonly #stalls = new Map<string, number[]>()
  /** Số lần đã chờ vì không giọng nào đọc được. */
  #outage = 0

  constructor(options: SpeakerOptions) {
    this.#options = options
  }

  get chapter() {
    return this.#chapter
  }

  async start({ chapter, offset }: Position) {
    const turn = this.#interrupt()
    this.#options.onState('playing')
    const sentences = joinBroken(await this.#options.load(chapter))
    if (turn !== this.#turn) return
    this.#chapter = chapter
    this.#sentences = sentences
    const index = offset <= 0 ? 0 : sentences.findIndex((sentence) => sentence.end > offset)
    if (index < 0) return this.#nextChapter()
    this.#index = index
    this.#speak()
  }

  /** Dùng cancel thay cho pause() vì trên Android pause() không tiếp tục lại được. */
  pause() {
    this.#interrupt()
    this.#options.onState('paused')
  }

  resume() {
    this.#outage = 0
    this.#continue()
  }

  #continue() {
    this.#interrupt()
    this.#options.onState('playing')
    this.#speak()
  }

  /** Đọc lại câu hiện tại sau khi đổi giọng hoặc tốc độ. */
  refresh() {
    if (this.#active) this.resume()
  }

  /** Nạp lại cách chia câu của chương này mà không đổi chỗ đang đọc. */
  async reload() {
    const turn = this.#turn
    const at = this.#sentences[this.#index]
    if (!at) return
    const chapter = this.#chapter
    const pieces = await this.#options.load(chapter)
    if (turn !== this.#turn || chapter !== this.#chapter) return
    const current = this.#sentences[this.#index] ?? at // Có thể đã đọc sang câu khác trong lúc nạp.
    let sentences = joinBroken(pieces)
    const before = pieces.filter((piece) => piece.end <= current.start)
    const after = pieces.filter((piece) => piece.start >= current.end)
    // Cách gộp thay đổi thì vẫn đọc nốt lượt hiện tại, chỉ đổi từ lượt sau, để không bị đọc lại giữa câu.
    const fits = current.start < current.end && pieces.every((piece) => piece.end <= current.start || piece.start >= current.end || (piece.start >= current.start && piece.end <= current.end))
    if (this.#active && fits && !sentences.some(({ start, end }) => start === current.start && end === current.end)) {
      sentences = [...joinBroken(before), current, ...joinBroken(after)]
    }
    // Tên chương có độ dài 0 nên phải tìm câu trùng khớp trước.
    const exact = sentences.findIndex(({ start, end }) => start === current.start && end === current.end)
    const index = exact >= 0 ? exact : sentences.findIndex((sentence) => sentence.end > current.start)
    if (index < 0) return
    const same = exact >= 0
    this.#sentences = sentences
    this.#index = index
    if (!same) this.refresh()
  }

  skip(step: 1 | -1) {
    // Bấm tiếp trong lúc chương trước còn đang tải thì cộng dồn.
    if (this.#rewind) {
      this.#rewind = Math.max(1, this.#rewind - step)
      return
    }
    if (step < 0 && this.#index === 0 && this.#chapter > 0) return void this.#previousChapter()
    const target = this.#index + step
    if (target >= this.#sentences.length) {
      this.#interrupt()
      void this.#nextChapter()
      return
    }
    this.#index = Math.max(0, target)
    this.resume()
  }

  stop(error?: string) {
    this.#interrupt()
    this.#options.onState('stopped', error)
  }

  #interrupt() {
    const turn = ++this.#turn
    this.#rewind = 0
    clearTimeout(this.#gap)
    clearTimeout(this.#stall)
    hush(this.#active)
    this.#active = false
    return turn
  }

  async #nextChapter() {
    if (this.#chapter + 1 >= this.#options.chapterCount) return this.stop()
    await this.start({ chapter: this.#chapter + 1, offset: 0 })
  }

  /** Lùi sang câu cuối của chương trước, bỏ qua những chương không có chữ. */
  async #previousChapter() {
    const turn = this.#interrupt()
    this.#options.onState('playing')
    this.#rewind = 1
    for (let chapter = this.#chapter - 1; chapter >= 0; chapter--) {
      const sentences = joinBroken(await this.#options.load(chapter))
      if (turn !== this.#turn) return
      if (!sentences.length) continue
      this.#chapter = chapter
      this.#sentences = sentences
      this.#index = Math.max(0, sentences.length - this.#rewind)
      break
    }
    this.#rewind = 0
    this.#speak()
  }

  #next() {
    const sentence = this.#sentences[this.#index]
    const gap = sentence ? this.#options.plan(sentence).pause : 0
    // Tab chạy nền bị trình duyệt hãm hẹn giờ, chờ ở đó sẽ thành im lặng rất lâu.
    if (gap && document.visibilityState === 'visible') this.#gap = setTimeout(() => this.#speak(), gap)
    else this.#speak()
  }

  #speak(attempt = 0) {
    const sentence = this.#sentences[this.#index]
    if (!sentence) return void this.#nextChapter()
    let turn = this.#turn
    this.#active = true
    const text = speakable(sentence.text)
    if (!text) {
      this.#options.onSentence(this.#chapter, sentence)
      this.#index++
      this.#gap = setTimeout(() => this.#speak(), document.visibilityState === 'visible' ? SILENT_LINE : 0)
      return
    }
    const { voice, pitch, rate, volume } = this.#options.plan(sentence)
    const utterance: Utterance = { text: this.#options.say(text, voice), voice, rate, pitch, volume }
    const asked = performance.now()
    const usual = voice && this.#usual.get(voice.voiceURI)
    // Lần thử lại được chờ đủ lâu, phòng khi mạng chậm thật.
    const patience = isAiVoice(voice) ? AI_PATIENCE : this.#outage ? OUTAGE_PATIENCE : usual && !attempt ? Math.min(STALL, Math.max(MIN_STALL, usual * SLOW)) : STALL
    let heard = false
    // Đọc rất chậm cũng chỉ mất khoảng một nửa thời gian này.
    const longest = 6000 + (sentence.text.length * 200) / rate
    const watch = (limit: number) => {
      clearTimeout(this.#stall)
      this.#stall = setTimeout(() => {
        if (turn !== this.#turn) return
        // Đổi lượt để sự kiện của câu bị kẹt không chen vào nữa.
        turn = ++this.#turn
        hush(true)
        fail('stalled')
      }, limit)
    }
    utterance.onstart = () => {
      if (turn !== this.#turn) return
      // Giọng có báo từng chữ thì "bắt đầu" chưa đủ: có lúc nó im thêm vài giây rồi mới nói.
      if (usual && !heard) watch(Math.max(300, patience - (performance.now() - asked)))
      else watch(longest)
    }
    utterance.onboundary = () => {
      if (heard || turn !== this.#turn) return
      heard = true
      if (voice) {
        const took = performance.now() - asked
        this.#usual.set(voice.voiceURI, usual ? usual * 0.7 + took * 0.3 : took)
      }
      watch(longest)
    }
    utterance.onend = () => {
      if (turn !== this.#turn) return
      this.#outage = 0
      clearTimeout(this.#stall)
      this.#index++
      this.#next()
    }
    const fail = (error: string) => {
      clearTimeout(this.#stall)
      // Giọng online hay lỗi thoáng qua sau khi bị ngắt giữa câu, nên thử lại trước khi coi là hỏng.
      if (error === 'stalled' && voice) {
        const recent = [...(this.#stalls.get(voice.voiceURI) ?? []), Date.now()].filter((at) => at > Date.now() - STALL_WINDOW)
        this.#stalls.set(voice.voiceURI, recent)
        if (recent.length >= MAX_STALLS && this.#options.onVoiceError(voice, true)) return this.#continue()
      }
      // Kẹt thì đã mất vài giây rồi, nên chỉ thử lại một lần.
      const wait = RETRY[attempt]
      if (wait !== undefined) {
        this.#gap = setTimeout(() => this.#speak(error === 'stalled' ? RETRY.length : attempt + 1), wait)
        return
      }
      if (this.#options.onVoiceError(voice, false)) return this.#continue()
      const offline = navigator.onLine === false
      const pause = offline || HOPELESS.has(error) ? undefined : OUTAGE[this.#outage]
      if (pause !== undefined) {
        if (!this.#outage++) this.#options.onState('playing', 'Giọng đọc chưa phản hồi. App đang thử lại và sẽ tự đọc tiếp.')
        this.#gap = setTimeout(() => this.#speak(RETRY.length), pause)
        return
      }
      // Tạm dừng chứ không dừng hẳn, để bấm một nút là nghe tiếp từ đúng câu này.
      this.#interrupt()
      this.#options.onState(
        'paused',
        offline
          ? 'Đang mất mạng mà giọng này cần mạng. Có mạng lại thì bấm nghe tiếp, hoặc chọn giọng AI trên máy.'
          : 'Giọng đọc không phản hồi. Bấm nghe tiếp để thử lại, hoặc chọn giọng khác.',
      )
    }
    utterance.onerror = ({ error }) => {
      if (turn === this.#turn && error !== 'canceled' && error !== 'interrupted') fail(error)
    }
    watch(patience)
    this.#options.onSentence(this.#chapter, sentence)
    speak(utterance)
    this.#lookAhead()
  }

  #lookAhead() {
    const next = this.#sentences.slice(this.#index + 1, this.#index + 1 + LOOK_AHEAD)
    this.#options.onUpcoming(next.flatMap((sentence) => {
      const text = speakable(sentence.text)
      const { voice, rate } = this.#options.plan(sentence)
      return text && voice && isAiVoice(voice) ? [{ text: this.#options.say(text, voice), voice, rate }] : []
    }))
  }
}
