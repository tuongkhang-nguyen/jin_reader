import { spellOut } from '../reader/spell-out'
import { wavOf } from './audio'
import { AI_VOICES, FILES, STORE, TOTAL_SIZE, urlOf, type EngineReply, type EngineRequest } from './model'

/** Giọng đọc của trình duyệt hoặc giọng AI trên máy; app đối xử như nhau. */
export type AppVoice = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'voiceURI'> & { gender?: 'm' | 'f' }

const PREFIX = 'jin-ai:'
export const isAiVoice = (voice: Pick<AppVoice, 'voiceURI'> | undefined) => !!voice?.voiceURI.startsWith(PREFIX)
const VOICES: readonly AppVoice[] = AI_VOICES.map(({ id, name, gender }) => ({ name: `${name} (AI)`, lang: 'vi-VN', localService: true, voiceURI: PREFIX + id, gender }))

export const aiVoice = $state({
  status: 'none' as 'none' | 'downloading' | 'ready',
  /** Phần đã tải, từ 0 đến 1. */
  progress: 0,
  error: '',
})
export const aiVoices = () => (aiVoice.status === 'ready' && !aiVoice.error ? VOICES : [])

/** Không chia được luồng thì đọc chậm hơn cả lúc nói bình thường, nghe sẽ đứt quãng. Model cần khoảng 1 GB bộ nhớ. */
export function aiVoiceBlocker(): string {
  if (typeof caches === 'undefined' || typeof Worker === 'undefined') return 'Trình duyệt này không chạy được giọng AI.'
  if (!globalThis.crossOriginIsolated) return 'Địa chỉ này chưa bật chế độ chạy nhiều luồng nên giọng AI sẽ đọc không kịp.'
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8
  return (navigator.hardwareConcurrency || 1) < 4 || memory < 4 ? 'Máy này không đủ mạnh để chạy giọng AI.' : ''
}

/** Xem model đã tải đủ trên máy này chưa. */
export async function findAiVoice() {
  if (aiVoiceBlocker() || !(await caches.has(STORE))) return
  const urls = new Set((await (await caches.open(STORE)).keys()).map(({ url }) => url))
  if (FILES.every(([path]) => urls.has(urlOf(path))) && aiVoice.status === 'none') aiVoice.status = 'ready'
}

let worker: Worker | undefined
const send = (message: EngineRequest) => {
  if (!worker) {
    worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<EngineReply>) => receive(data)
    worker.onerror = (event) => receive({ type: 'failed', message: event.message || 'worker' })
  }
  worker.postMessage(message)
}

export function downloadAiVoice() {
  if (aiVoice.status === 'downloading') return
  Object.assign(aiVoice, { status: 'downloading', progress: 0, error: '' })
  void navigator.storage?.persist?.()
  send({ type: 'download' })
}
export function stopDownload() {
  releaseAiVoice()
  aiVoice.status = 'none'
}
export async function removeAiVoice() {
  releaseAiVoice()
  Object.assign(aiVoice, { status: 'none', error: '' })
  await caches.delete(STORE)
}
/** Thử lại sau khi hỏng. */
export const retryAiVoice = () => void (aiVoice.error = '')

/** Nạp sẵn model lúc bắt đầu nghe, để câu đầu tiên của nhân vật không phải chờ. */
export const wakeAiVoice = () => aiVoices().length && send({ type: 'load' })

/** Trả lại bộ nhớ khi rời trang đọc. Đang tải model thì để tải nốt. */
export function releaseAiVoice(evenDownloading = true) {
  if (!evenDownloading && aiVoice.status === 'downloading') return
  cancelAiVoice()
  worker?.terminate()
  worker = undefined
  working = undefined
  wanted = []
  clips.clear()
}

/** Giọng hỏng giữa chừng: ẩn đi để app đọc tiếp bằng giọng khác. */
export function failAiVoice(message = '') {
  if (message) console.error('Giọng AI:', message)
  releaseAiVoice()
  aiVoice.error = 'Giọng AI bị lỗi trên máy này, đang đọc bằng giọng khác.'
}

// ---------- Tạo tiếng trước, rồi phát ----------

interface Clip {
  key: string
  text: string
  voice: string
  speed: number
}
export interface AiUtterance {
  text: string
  voice: AppVoice
  rate: number
  pitch: number
  volume: number
  onstart?: (() => void) | null
  onend?: (() => void) | null
  onerror?: ((event: { error: string }) => void) | null
}

const MAX_CLIPS = 12
const clips = new Map<string, Int16Array<ArrayBuffer>>()
/** Những câu cần tạo, câu gấp nhất đứng đầu. */
let wanted: Clip[] = []
let working: { id: number; key: string } | undefined
let nextId = 0
let playing: { utterance: AiUtterance; clip: Clip; url?: string } | undefined
let audio: HTMLAudioElement | undefined

/** Nghe nhanh thì cho model đọc nhanh sẵn: đỡ tốn CPU mà vẫn rõ (đo thật tới 1,25 lần). */
const speedFor = (rate: number) => (rate >= 1.4 ? 1.25 : 1.05)
type Request = Pick<AiUtterance, 'text' | 'voice' | 'rate'>
function clipOf({ text, voice, rate }: Request): Clip {
  const speed = speedFor(rate)
  const spelled = spellOut(text)
  const id = voice.voiceURI.slice(PREFIX.length)
  return { key: `${id}|${speed}|${spelled}`, text: spelled, voice: id, speed }
}

function work() {
  if (working) return
  const next = wanted.find(({ key }) => !clips.has(key))
  if (!next) return
  working = { id: ++nextId, key: next.key }
  send({ type: 'say', id: working.id, text: next.text, voice: next.voice, speed: next.speed })
}

function want(list: Clip[]) {
  wanted = list
  // Việc đang làm không còn cần nữa thì bỏ, để khỏi bắt câu mới phải chờ.
  if (working && !list.some(({ key }) => key === working!.key)) send({ type: 'cancel', id: working.id })
  work()
}

/** Tạo sẵn tiếng cho những câu sắp đọc. */
export function prepareAiVoice(next: readonly Request[]) {
  if (aiVoices().length) want([...(playing ? [playing.clip] : []), ...next.map(clipOf)])
}

export function speakAiVoice(utterance: AiUtterance) {
  cancelAiVoice()
  const clip = clipOf(utterance)
  playing = { utterance, clip }
  want([clip, ...wanted.filter(({ key }) => key !== clip.key)])
  play()
}

export function cancelAiVoice() {
  if (audio) {
    audio.onended = audio.onerror = audio.onplaying = null
    audio.pause()
  }
  if (playing?.url) URL.revokeObjectURL(playing.url)
  playing = undefined
}
export const aiVoiceBusy = () => !!playing

function play() {
  const now = playing
  const samples = now && clips.get(now.clip.key)
  if (!now || now.url || !samples) return
  // Câu vừa dùng đưa xuống cuối, để câu cũ nhất bị bỏ trước.
  clips.delete(now.clip.key)
  clips.set(now.clip.key, samples)
  const { utterance, clip } = now
  audio ??= new Audio()
  now.url = URL.createObjectURL(wavOf(samples, utterance.pitch))
  const finish = (report: () => void) => {
    if (playing !== now) return
    cancelAiVoice()
    report()
  }
  audio.src = now.url
  audio.preservesPitch = true
  audio.defaultPlaybackRate = audio.playbackRate = utterance.rate / clip.speed / utterance.pitch
  audio.volume = utterance.volume
  audio.onplaying = () => utterance.onstart?.()
  audio.onended = () => finish(() => utterance.onend?.())
  audio.onerror = () => finish(() => utterance.onerror?.({ error: 'audio' }))
  audio.play().catch((error: unknown) => {
    // `AbortError` là do chính app dừng giữa chừng.
    if (!(error instanceof DOMException && error.name === 'AbortError')) finish(() => utterance.onerror?.({ error: 'audio' }))
  })
}

function receive(reply: EngineReply) {
  if (reply.type === 'progress') aiVoice.progress = reply.done / TOTAL_SIZE
  else if (reply.type === 'downloaded') {
    Object.assign(aiVoice, { status: 'ready', progress: 1 })
  } else if (reply.type === 'failed' && aiVoice.status === 'downloading') {
    console.error('Tải giọng AI:', reply.message)
    releaseAiVoice()
    const full = /quota/i.test(reply.message)
    Object.assign(aiVoice, { status: 'none', error: full ? 'Máy không còn đủ chỗ trống.' : 'Tải bị ngắt. Bấm tải lại để tải tiếp phần còn thiếu.' })
  } else if (reply.type === 'failed') {
    const waiting = playing?.utterance
    failAiVoice(reply.message)
    waiting?.onerror?.({ error: 'engine' })
  } else if (reply.type === 'audio' || reply.type === 'cancelled') {
    const done = working?.id === reply.id ? working : undefined
    working = undefined
    if (reply.type === 'audio' && done) {
      clips.set(done.key, reply.samples)
      const keep = new Set(wanted.map(({ key }) => key))
      for (const key of clips.keys()) {
        if (clips.size <= MAX_CLIPS) break
        if (!keep.has(key)) clips.delete(key)
      }
    }
    play()
    work()
  }
}
