import { db, getMeta, setMeta, type ChapterScript } from './db'
import { EpubError } from './epub/types'
import type { Cast } from './reader/people'
import { addSamples, buildRosterPrompt, makeCandidates, parseRoster, shareWord, ROSTER_INSTRUCTIONS, ROSTER_SCHEMA, type Roster } from './reader/roster'
import { textParagraphs } from './reader/search-core'
import { BIG, halve, isAsked, nextBatch, pieceChars, SMALL, type ChapterText, type Piece } from './reader/batches'
import { applyDirections, buildPrompt, INSTRUCTIONS, parseReply, REPLY_SCHEMA, type Reply } from './reader/script'
import type { Sentence } from './reader/speaker'
import { isFinished, MIN_VERSION } from './reader/script-pack'
import { queue, scriptId } from './records'
import { cast as castVote, isSettled, settle, type Ballot } from './reader/gender'
import { autoStyle, mainCharacters, type StyleId } from './reader/voice-plan'

/**
 * Nhận diện nhân vật và ngữ điệu bằng Gemini, dùng khóa API miễn phí của chính người đọc.
 * Khóa chỉ nằm trong IndexedDB của máy này: không vào file sao lưu, không đồng bộ.
 */
const API = 'https://generativelanguage.googleapis.com/v1beta'
/** Tăng số này khi đổi đề bài. Chương đã phân tích vẫn được giữ; muốn làm lại thì người dùng tự bấm quét lại. */
const VERSION = 7
/** Bảng nhân vật đổi cách làm thì chỉ lập lại bảng, không phải phân tích lại từng chương. */
const CAST_VERSION = 7
/** Suy luận kỹ một chương dài có thể mất vài phút. */
const TIMEOUT = 240_000
const MAX_KNOWN = 60
/** AI trả lời được chừng này thì dùng luôn, phần thiếu để bộ quy tắc lo; hỏi lại thì tốn thêm một lượt. */
const COMPLETE = 0.8
/** Lô nhỏ hơn mức này mà vẫn hỏng thì không chia đôi nữa. */
const MIN_CHARS = 9000
/** Số lượt miễn phí mỗi ngày của từng dòng model, dùng tới khi biết con số thật. */
const DAILY = { strong: 20, fast: 500 }
/** Quét nền chừa lại chừng này lượt cho chương đang nghe. */
const RESERVE = { strong: 4, fast: 50 }

export const ai = $state({
  enabled: false,
  /** Model nhanh, nhiều lượt miễn phí. */
  model: '',
  /** Model nhận diện chính xác hơn nhưng ít lượt; bỏ trống khi khóa không dùng được. */
  strong: '',
  /** Model mạnh hết lượt thì dùng model nhanh tới lúc này. */
  strongPausedUntil: 0,
  /** Số chương đang chờ hoặc đang phân tích. */
  busy: 0,
  error: '',
  /** Hết lượt miễn phí thì nghỉ tới lúc này. */
  pausedUntil: 0,
})

type Reason = 'key' | 'quota' | 'model' | 'blocked' | 'format' | 'network' | 'server'

export class AiError extends EpubError {
  override name = 'AiError'
  readonly reason: Reason
  /** Hết lượt thì nghỉ tới lúc này. */
  readonly until: number
  readonly daily: boolean
  constructor(reason: Reason, message: string, until = 0, daily = false) {
    super(message)
    this.reason = reason
    this.until = until
    this.daily = daily
  }
}

let key = ''
/** Người dùng bật AI từ bản app cũ thì chưa từng tìm model mạnh. */
let searched = false

/** Số lần đã gọi trong ngày, theo ngày của Google. `limits` là hạn mức đã thấy thật khi bị báo hết lượt. */
interface Usage {
  until: number
  strong: number
  fast: number
  limits: { strong?: number; fast?: number }
}
let usage: Usage = { until: 0, strong: 0, fast: 0, limits: {} }
type Tier = 'strong' | 'fast'
const tierOf = (model: string): Tier => (model === ai.strong && model !== ai.model ? 'strong' : 'fast')

function today(): Usage {
  if (Date.now() >= usage.until) usage = { until: nextReset(), strong: 0, fast: 0, limits: usage.limits }
  return usage
}
async function countCall(model: string, exhausted = false) {
  const tier = tierOf(model)
  const row = today()
  if (exhausted) row.limits[tier] = Math.max(1, row[tier])
  else if (++row[tier] > (row.limits[tier] ?? Infinity)) row.limits[tier] = row[tier]
  await setMeta('aiUsage', row)
}

/** Quét nền phải chờ tới lúc nào; 0 là làm được ngay. Chỉ dùng model tốt nhất, vì kết quả được giữ lâu dài. */
export function scanWait(): number {
  const now = Date.now()
  const tier: Tier = ai.strong && ai.strong !== ai.model ? 'strong' : 'fast'
  const paused = tier === 'strong' ? ai.strongPausedUntil : ai.pausedUntil
  if (paused > now) return paused
  const row = today()
  const limit = row.limits[tier] ?? DAILY[tier]
  return row[tier] >= Math.max(Math.ceil(limit / 2), limit - RESERVE[tier]) ? row.until : 0
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

export async function startAi() {
  key = (await getMeta<string>('aiKey')) ?? ''
  ai.model = (await getMeta<string>('aiModel')) ?? ''
  usage = (await getMeta<Usage>('aiUsage')) ?? usage
  const strong = await getMeta<string>('aiStrong')
  searched = strong !== undefined
  ai.strong = strong ?? ''
  ai.strongPausedUntil = (await getMeta<number>('aiStrongPausedUntil')) ?? 0
  ai.pausedUntil = (await getMeta<number>('aiPausedUntil')) ?? 0
  ai.enabled = !!key && !!ai.model
}

/** Hạn mức theo ngày của Google tính lại lúc nửa đêm giờ Thái Bình Dương. */
export function nextReset(now = Date.now()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(now)
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return now + (86_400 - read('hour') * 3600 - read('minute') * 60 - read('second')) * 1000
}

interface ApiErrorBody {
  error?: {
    message?: string
    details?: { '@type'?: string; reason?: string; retryDelay?: string; violations?: { quotaId?: string }[] }[]
  }
}

/** Lỗi 429 có hai loại: vượt số lượt mỗi phút (chờ một chút) và hết lượt trong ngày (chờ tới mai). */
export function readQuota({ error }: ApiErrorBody): { daily: boolean; wait: number } {
  const details = error?.details ?? []
  const ids = details.flatMap((detail) => detail.violations ?? []).map((violation) => violation.quotaId ?? '')
  const daily = ids.some((id) => /PerDay/i.test(id)) || (!ids.length && /per day|daily/i.test(error?.message ?? ''))
  const seconds = Number.parseFloat(details.find((detail) => detail.retryDelay)?.retryDelay ?? '')
  return { daily, wait: Number.isFinite(seconds) ? seconds * 1000 : 20_000 }
}

async function call(path: string, body?: unknown, apiKey = key): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    let response: Response
    try {
      response = await fetch(`${API}/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-goog-api-key': apiKey, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT),
        referrerPolicy: 'no-referrer',
      })
    } catch {
      throw new AiError('network', 'Không kết nối được tới Gemini. Hãy kiểm tra mạng.')
    }
    const data = (await response.json().catch(() => ({}))) as ApiErrorBody
    if (response.ok) return data
    const { status } = response
    if (status === 429) {
      const { daily, wait } = readQuota(data)
      if (!daily && attempt === 0 && wait <= 65_000) {
        await sleep(wait + 500)
        continue
      }
      const until = daily ? nextReset() : Date.now() + 10 * 60_000
      throw new AiError('quota', daily ? 'Đã dùng hết lượt Gemini miễn phí hôm nay.' : 'Gemini đang giới hạn số lượt gọi.', until, daily)
    }
    if (status >= 500) {
      if (attempt < 2) {
        await sleep(3000 * 3 ** attempt)
        continue
      }
      throw new AiError('server', 'Gemini đang quá tải. App sẽ thử lại ở chương sau.')
    }
    if (status === 404) throw new AiError('model', 'Model Gemini này không còn nữa.')
    const badKey = status === 401 || status === 403 || data.error?.details?.some((detail) => detail.reason === 'API_KEY_INVALID')
    if (badKey) throw new AiError('key', 'Gemini từ chối khóa API này. Hãy kiểm tra lại khóa trong Google AI Studio.')
    console.error('Gemini', status, data.error?.message)
    throw new AiError('format', `Gemini báo lỗi ${status}.`)
  }
}

interface ModelInfo {
  name?: string
  supportedGenerationMethods?: string[]
}

/** Lấy bản mới nhất của một dòng: Flash-Lite nhiều lượt miễn phí nhất, Flash hiểu truyện tốt hơn. */
export function pickModel(models: readonly ModelInfo[], line: 'flash' | 'flash-lite' = 'flash-lite'): string | undefined {
  const pattern = new RegExp(`^models/(gemini-(\\d+(?:\\.\\d+)?)-${line}(-preview)?)$`)
  const usable = models.flatMap(({ name = '', supportedGenerationMethods = [] }) => {
    const match = pattern.exec(name)
    return match && supportedGenerationMethods.includes('generateContent')
      ? [{ id: match[1]!, version: Number(match[2]), preview: !!match[3] }]
      : []
  })
  return usable.sort((a, b) => Number(a.preview) - Number(b.preview) || b.version - a.version)[0]?.id
}

async function findModel(apiKey: string): Promise<string> {
  const { models = [] } = (await call('models?pageSize=1000', undefined, apiKey)) as { models?: ModelInfo[] }
  const strong = pickModel(models, 'flash') ?? ''
  const model = pickModel(models) ?? strong
  if (!model) throw new AiError('model', 'Khóa này không dùng được model Gemini Flash nào.')
  await setMeta('aiModel', model)
  await setMeta('aiStrong', strong)
  searched = true
  Object.assign(ai, { model, strong })
  return model
}

export async function enableAi(input: string) {
  const next = input.trim()
  if (!/^[\x21-\x7e]{20,300}$/.test(next)) throw new AiError('key', 'Khóa API không đúng dạng. Hãy chép lại nguyên khóa từ Google AI Studio.')
  await findModel(next)
  key = next
  await setMeta('aiKey', key)
  await setMeta('aiPausedUntil', 0)
  await setMeta('aiStrongPausedUntil', 0)
  Object.assign(ai, { enabled: true, error: '', pausedUntil: 0, strongPausedUntil: 0 })
  failed.clear()
}

/** Xóa khóa khỏi máy này. Những chương đã phân tích vẫn dùng được. */
export async function disableAi() {
  key = ''
  Object.assign(ai, { enabled: false, error: '', model: '', strong: '' })
  await db.meta.bulkDelete(['aiKey', 'aiModel', 'aiStrong', 'aiPausedUntil', 'aiStrongPausedUntil'])
}

interface GenerateReply {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[]
  promptFeedback?: { blockReason?: string }
}

/** Google từ chối một số cảnh bạo lực hoặc nhạy cảm; gửi lại cũng vậy nên không thử lại. */
const BLOCKED = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'RECITATION', 'SPII'])

interface Task {
  instructions: string
  schema: object
}
const DIRECTING: Task = { instructions: INSTRUCTIONS, schema: REPLY_SCHEMA }
const CASTING: Task = { instructions: ROSTER_INSTRUCTIONS, schema: ROSTER_SCHEMA }

/**
 * Dùng model mạnh trước; nó hết lượt, quá tải hoặc bị gỡ thì chuyển sang model nhanh.
 * Riêng quét nền thì chờ model mạnh có lại, và không đụng vào phần lượt để dành.
 */
async function ask(prompt: string, { instructions, schema }: Task, background: boolean): Promise<unknown> {
  if (!searched) await findModel(key)
  const wait = background ? scanWait() : 0
  if (wait) throw new AiError('quota', 'Đã dùng hết phần lượt dành cho quét nền.', wait)
  if (ai.strong && ai.strong !== ai.model && Date.now() >= ai.strongPausedUntil) {
    try {
      return await generate(ai.strong, prompt, instructions, schema)
    } catch (error) {
      if (!(error instanceof AiError) || !['quota', 'server', 'model'].includes(error.reason)) throw error
      if (background && error.reason === 'model') throw error
      ai.strongPausedUntil = error.until || Date.now() + 10 * 60_000
      await setMeta('aiStrongPausedUntil', ai.strongPausedUntil)
      if (background) throw new AiError('quota', error.message, ai.strongPausedUntil)
    }
  }
  try {
    return await generate(ai.model, prompt, instructions, schema)
  } catch (error) {
    if (error instanceof AiError && error.reason === 'quota') {
      ai.pausedUntil = error.until
      await setMeta('aiPausedUntil', ai.pausedUntil)
    }
    throw error
  }
}

async function generate(model: string, prompt: string, instructions: string, schema: object): Promise<unknown> {
  const version = Number(/gemini-(\d+(?:\.\d+)?)/.exec(model)?.[1])
  const request = call(`models/${model}:generateContent`, {
    systemInstruction: { parts: [{ text: instructions }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
      // Phần suy luận cũng tính vào giới hạn này.
      maxOutputTokens: 65_536,
      ...(version >= 3 ? { thinkingConfig: { thinkingLevel: 'HIGH' } } : {}),
    },
  })
  const data = (await request.catch(async (error: unknown) => {
    if (error instanceof AiError && error.reason === 'quota' && error.daily) await countCall(model, true)
    throw error
  })) as GenerateReply
  await countCall(model)
  const candidate = data.candidates?.[0]
  if (data.promptFeedback?.blockReason || BLOCKED.has(candidate?.finishReason ?? '')) {
    throw new AiError('blocked', 'Gemini từ chối phân tích đoạn này.')
  }
  const text = (candidate?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? '').join('')
  try {
    return JSON.parse(text)
  } catch {
    throw new AiError('format', 'Gemini trả lời không trọn vẹn.')
  }
}

const styleKey = (bookId: string) => `aicast:${bookId}`
export interface AiCast {
  version: number
  styles: Record<string, StyleId>
  readings: Record<string, string>
  /** Bằng chứng nam nữ gom được qua các chương. */
  votes: Record<string, Ballot>
  /** Bảng nhân vật của cả truyện; bỏ trống khi AI chưa lập. */
  roster?: Roster
  updatedAt?: number
}

/** Truyện này đã từng được AI phân tích, kể cả bằng bản app cũ. */
export const hasAiCast = async (bookId: string) => !!(await getMeta(styleKey(bookId)))

export async function loadAiCast(bookId: string): Promise<AiCast> {
  const saved = await getMeta<AiCast>(styleKey(bookId))
  if (saved?.version === CAST_VERSION) return saved
  // Bảng cũ có thể đã gộp nhầm người, nên chỉ giữ kiểu giọng và cách đọc.
  const { styles = {}, readings = {} } = saved && saved.version >= 4 ? saved : {}
  return { version: CAST_VERSION, styles, readings, votes: {} }
}

/** Kịch bản do bản app cũ tạo vẫn tốt hơn bộ quy tắc, nên dùng tạm trong lúc chờ bản mới. */
export const anyScript = (bookId: string, chapter: number) => db.scripts.get([bookId, chapter])

export async function savedScript(bookId: string, chapter: number): Promise<ChapterScript | undefined> {
  const script = await anyScript(bookId, chapter)
  return isFinished(script) ? script : undefined
}

export async function finishedChapters(bookId: string, chapters: readonly number[]): Promise<Set<number>> {
  const rows = await db.scripts.bulkGet(chapters.map((chapter): [string, number] => [bookId, chapter]))
  return new Set(rows.filter(isFinished).map(({ chapter }) => chapter))
}

/** Ghi bảng nhân vật và xếp vào hàng chờ đồng bộ. Gọi trong transaction có `meta` và `outbox`. */
async function putAiCast(bookId: string, aiCast: AiCast) {
  const updatedAt = Date.now()
  await setMeta(styleKey(bookId), { ...aiCast, updatedAt })
  await queue('aicast', bookId, updatedAt)
}

export interface DirectRequest {
  bookId: string
  title: string
  cast: Cast
  /** Các chương cần phân tích, chương cần trước đứng trước. */
  chapters: readonly ChapterText[]
}

type Listener = (bookId: string, chapters: readonly number[]) => void
const listeners = new Set<Listener>()
/** Báo mỗi khi có thêm kết quả, dù do đang nghe hay do quét nền. Trả về hàm hủy. */
export function onDirected(listener: Listener) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Câu của các chương nằm chung một lô, mà vị trí lại tính riêng từng chương, nên phải tách ra cho khỏi trùng. */
const SPACE = 1e8
const shift = (sentence: Sentence, by: number): Sentence => ({
  ...sentence, start: sentence.start + by, end: sentence.end + by, ...(sentence.quote === undefined ? {} : { quote: sentence.quote + by }),
})

async function saveReply(bookId: string, cast: Cast, pieces: readonly Piece[], reply: Reply) {
  const updatedAt = Date.now()
  await db.transaction('rw', db.scripts, db.meta, db.outbox, async () => {
    for (const [i, { chapter, sentences, last }] of pieces.entries()) {
      const old = await db.scripts.get([bookId, chapter])
      const start = sentences[0]!.start
      const done = old && old.version >= MIN_VERSION && old.until !== undefined ? old.directions.filter((direction) => direction.end <= start) : []
      const own = reply.directions.filter((direction) => Math.floor(direction.start / SPACE) === i)
        .map((direction) => ({ ...direction, start: direction.start - i * SPACE, end: direction.end - i * SPACE }))
      await db.scripts.put({
        bookId, chapter, version: VERSION, updatedAt, directions: [...done, ...own], ...(last ? {} : { until: sentences.at(-1)!.end }),
      })
      if (last) await queue('script', scriptId(bookId, chapter), updatedAt)
    }
    // Đọc lại bản mới nhất, vì quét nền và chương đang nghe có thể cùng ghi.
    const aiCast = await loadAiCast(bookId)
    const { styles, readings, votes } = aiCast
    // Tên đã có cách đọc thì giữ nguyên, để cả truyện đọc một kiểu.
    for (const [name, reading] of Object.entries(reply.readings)) readings[name] ??= reading
    // Kiểu giọng cũng giữ nguyên, trừ khi truyện chứng minh là đã nhầm nam với nữ.
    for (const [name, opinion] of Object.entries(reply.opinions)) {
      votes[name] = castVote(votes[name], opinion)
      styles[name] = settle(styles[name], opinion, votes[name], cast.people.get(name))
    }
    await putAiCast(bookId, aiCast)
  })
  const finished = pieces.filter(({ last }) => last).map(({ chapter }) => chapter)
  if (finished.length) for (const listener of listeners) listener(bookId, finished)
}

const nothing = (): Reply => ({ opinions: {}, readings: {}, directions: [] })

/** Gửi một lô. Lô bị từ chối hoặc hỏng thì chia đôi, để một cảnh nhạy cảm không làm mất cả lô. */
async function direct(request: DirectRequest, pieces: readonly Piece[], background: boolean): Promise<void> {
  const { bookId, title, cast, chapters } = request
  const { styles, votes, roster } = await loadAiCast(bookId)
  const unsure = (sentence: Sentence) => {
    const name = sentence.speaker
    return !!name && !name.startsWith('*') && name !== 'Tôi' && !isSettled(votes[name], cast.people.get(name))
  }
  const part = pieces.flatMap(({ sentences }, i) => sentences.map((sentence) => shift(sentence, i * SPACE)))
  // Ai nói và nam hay nữ đều đã rõ thì khỏi tốn một lượt.
  if (!part.some((sentence) => isAsked(sentence) || unsure(sentence))) return saveReply(bookId, cast, pieces, nothing())

  const othersOf = (name: string) => Object.entries(roster?.aliases ?? {}).flatMap(([alias, main]) => (main === name ? [alias] : []))
  const names = [...new Set([...Object.keys(styles), ...cast.people.keys()])]
  // Người có mặt trong đoạn phải nằm trong danh sách, kể cả khi ít thoại.
  const here = new Set(part.map((sentence) => sentence.speaker))
  const text = part.map((sentence) => sentence.text).join('\n')
  const present = new Set(names.filter((name) => here.has(name) || text.includes(name)))
  names.sort((a, b) => Number(present.has(b)) - Number(present.has(a)))
  const known = names.slice(0, MAX_KNOWN).map((name): [string, StyleId | undefined, string[], boolean] => [
    name, styles[name] ?? autoStyle(name, cast.people.get(name)), othersOf(name), !isSettled(votes[name], cast.people.get(name)),
  ])
  const people = new Map([...cast.people, ...Object.keys(styles).map((name) => [name, { gender: '', age: '', lines: 0 }] as const)])

  const [first, final] = [pieces[0]!, pieces.at(-1)!]
  const textOf = (chapter: number) => chapters.find((item) => item.chapter === chapter)?.sentences ?? []
  const earlier = textOf(first.chapter).filter(({ end }) => end <= first.sentences[0]!.start)
  const before = earlier.length ? applyDirections(earlier, (await anyScript(bookId, first.chapter))?.directions ?? []) : []
  const after = textOf(final.chapter).filter(({ start }) => start >= final.sentences.at(-1)!.end)
  const starts = new Set<number>()
  let count = 0
  for (const [i, piece] of pieces.entries()) {
    if (i && piece.chapter !== pieces[i - 1]!.chapter) starts.add(count)
    count += piece.sentences.length
  }
  const prompt = buildPrompt(title, part, known, before, mainCharacters(cast), after, starts)

  let reply: Reply | undefined
  let refused = false
  for (let attempt = 0; !reply && attempt < 2; attempt++) {
    try {
      reply = parseReply(await ask(prompt, DIRECTING, background), part, { alias: cast.alias, people }, attempt ? undefined : COMPLETE)
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      if (error.reason === 'model' && attempt === 0) {
        await findModel(key)
        continue
      }
      refused = error.reason === 'blocked'
      if (!refused && (error.reason !== 'format' || attempt)) throw error
    }
    if (reply) break
    const halves = pieceChars(pieces) > MIN_CHARS ? halve(pieces) : undefined
    if (halves) {
      await direct(request, halves[0], background)
      return direct(request, halves[1], background)
    }
    if (refused) reply = nothing()
  }
  if (!reply) throw new AiError('format', 'Gemini trả lời thiếu nhiều câu thoại.')
  await saveReply(bookId, cast, pieces, reply)
}

/** Chương nào đang được phân tích, để chương đang nghe và quét nền không cùng hỏi một chỗ. */
const working = new Map<string, Promise<unknown>>()

/** Phân tích lô kế tiếp. Trả về false khi không còn gì để làm. */
export async function directBatch(request: DirectRequest, background: boolean): Promise<boolean> {
  const { bookId, chapters } = request
  const idOf = (chapter: number) => `${bookId}/${chapter}`
  const others = chapters.flatMap(({ chapter }) => working.get(idOf(chapter)) ?? [])
  if (others.length) {
    await Promise.allSettled(others)
    return directBatch(request, background)
  }
  const rows = await db.scripts.bulkGet(chapters.map(({ chapter }): [string, number] => [bookId, chapter]))
  const left = chapters.flatMap(({ chapter, sentences }, i): ChapterText[] => {
    const script = rows[i]
    if (isFinished(script)) return []
    const from = script && script.version >= MIN_VERSION ? (script.until ?? 0) : 0
    return [{ chapter, sentences: sentences.filter(({ start }) => start >= from) }]
  })
  // Chương chỉ có ảnh hoặc mỗi tên chương thì không có gì để hỏi.
  for (const { chapter, sentences } of left) {
    if (sentences.some(({ start, end }) => end > start)) continue
    const old = await db.scripts.get([bookId, chapter])
    await db.scripts.put({ bookId, chapter, version: VERSION, updatedAt: Date.now(), directions: old?.until === undefined ? [] : old.directions })
  }
  const strong = ai.strong && ai.strong !== ai.model && Date.now() >= ai.strongPausedUntil
  const pieces = nextBatch(left, strong || ai.strong === ai.model ? BIG : SMALL)
  if (!pieces.length) return false
  // Bên kia có thể vừa bắt đầu trong lúc đọc dữ liệu.
  if (pieces.some(({ chapter }) => working.has(idOf(chapter)))) return directBatch(request, background)
  const job = direct(request, pieces, background)
  const ids = pieces.map(({ chapter }) => idOf(chapter))
  for (const id of ids) working.set(id, job)
  try {
    await job
  } finally {
    for (const id of ids) if (working.get(id) === job) working.delete(id)
  }
  return true
}

/** Quên kết quả của một truyện để phân tích lại từ đầu. */
export const forgetScripts = (bookId: string) =>
  db.scripts.where('[bookId+chapter]').between([bookId, -Infinity], [bookId, Infinity]).delete()

const waiting = new Map<string, Promise<unknown>>()
const failed = new Set<string>()
let line: Promise<unknown> = Promise.resolve()

/** Có thể gọi AI ngay lúc này hay không. */
export const aiReady = () => ai.enabled && Date.now() >= ai.pausedUntil && navigator.onLine !== false

/** Từng việc một, vì gói miễn phí giới hạn số lượt mỗi phút. Trả về undefined khi AI không dùng được. */
function enqueue<T>(id: string, job: () => Promise<T>): Promise<T | undefined> {
  if (!aiReady() || failed.has(id)) return Promise.resolve(undefined)
  const current = waiting.get(id)
  if (current) return current as Promise<T | undefined>
  ai.busy++
  const task = line.then(async () => {
    try {
      if (!ai.enabled || Date.now() < ai.pausedUntil) return
      const result = await job()
      ai.error = ''
      return result
    } catch (error) {
      if (!(error instanceof AiError)) console.error(error)
      ai.error = error instanceof AiError ? error.message : 'Nhận diện bằng AI bị lỗi.'
      // Lỗi mạng và hết lượt sẽ tự hết; lỗi khác thì không thử lại việc này trong lần mở app này.
      if (!(error instanceof AiError && (error.reason === 'network' || error.reason === 'quota'))) failed.add(id)
      return
    } finally {
      ai.busy--
      waiting.delete(id)
    }
  })
  waiting.set(id, task)
  line = task
  return task
}

/** Phân tích chương đang nghe và vài chương sau. Lô đầu luôn chạy; các lô sau chỉ chạy khi `more()` còn đúng. */
export const directChapters = (request: DirectRequest, more: () => boolean) =>
  enqueue(`${request.bookId}/${request.chapters[0]?.chapter}`, async () => {
    while (await directBatch(request, false)) if (!more() || !aiReady()) break
  })

export interface RosterRequest {
  bookId: string
  title: string
  chapterCount: number
  /** Danh sách do bộ quy tắc quét được, chưa gộp tên. */
  cast: Cast
  /** Những tên người dùng đã tự chỉnh giọng. */
  pinned: ReadonlySet<string>
}

/** Lập bảng nhân vật của cả truyện. Mỗi truyện chỉ cần một lần. */
export const classifyCast = (request: RosterRequest, again = false) => {
  const id = `${request.bookId}/cast`
  if (again) failed.delete(id)
  return enqueue(id, () => classifyOnce(request, again, false))
}
/** Như trên nhưng cho quét nền: lỗi được ném ra để nơi gọi tự quyết định chờ hay dừng. */
export const classifyQuietly = (request: RosterRequest) => classifyOnce(request, false, true)

async function classifyOnce(request: RosterRequest, again: boolean, background: boolean): Promise<AiCast> {
  const id = `${request.bookId}/cast`
  await working.get(id)?.catch(() => {})
  const job = classify(request, again, background)
  working.set(id, job)
  try {
    return await job
  } finally {
    if (working.get(id) === job) working.delete(id)
  }
}

const MAX_SAMPLED = 40

/** Những cặp họ và tên có viết liền nhau ở đâu đó trong truyện. */
async function fullNames(bookId: string, pairs: readonly [string, string][]): Promise<Set<string>> {
  const found = new Set<string>()
  const forms = pairs.flatMap(([a, b]) => [`${a} ${b}`, `${b} ${a}`])
  if (!forms.length) return found
  await db.chapters.where('[bookId+index]').between([bookId, 0], [bookId, Infinity]).each(({ html }) => {
    for (const form of forms) if (!found.has(form) && html.includes(form)) found.add(form)
  })
  return found
}

async function classify({ bookId, title, chapterCount, cast, pinned }: RosterRequest, again: boolean, background: boolean): Promise<AiCast> {
  const saved = await loadAiCast(bookId)
  if (saved.roster && !again) return saved
  const candidates = makeCandidates(cast, Object.keys(saved.styles))
  let reply: ReturnType<typeof parseRoster> = { aliases: {}, outsiders: [], leads: [], opinions: {}, readings: {} }
  if (candidates.length) {
    // Vài chương đầu giới thiệu nhân vật, còn lại rải đều cả truyện.
    const count = Math.min(MAX_SAMPLED, chapterCount)
    const picks = new Set([0, 1, 2, ...Array.from({ length: count }, (_, i) => Math.floor((i * chapterCount) / count))])
    for (const index of picks) {
      const row = await db.chapters.get([bookId, index])
      if (row && addSamples(candidates, textParagraphs(row.html))) break
    }
    const send = async () => {
      const answer = await ask(buildRosterPrompt(title, candidates), CASTING, background)
      const loose = parseRoster(answer, candidates, pinned, () => true)
      if (!loose) return
      const groups = Map.groupBy(candidates.map(({ name }) => name), (name) => loose.aliases[name] ?? name)
      const pairs = [...groups.values()].flatMap((names) => names.flatMap((a) => names.filter((b) => a < b && !shareWord(a, b)).map((b): [string, string] => [a, b])))
      const full = await fullNames(bookId, pairs)
      return parseRoster(answer, candidates, pinned, (a, b) => full.has(`${a} ${b}`) || full.has(`${b} ${a}`))
    }
    try {
      reply = await send()
    } catch (error) {
      if (!(error instanceof AiError)) throw error
      if (error.reason === 'model') await findModel(key)
      // Đoạn trích có cảnh nhạy cảm thì chỉ gửi tên.
      else if (error.reason === 'blocked') candidates.forEach(({ samples }) => (samples.length = 0))
      else if (error.reason !== 'format') throw error
      reply = await send()
    }
    reply ??= await send()
    if (!reply) throw new AiError('format', 'Gemini phân loại thiếu nhiều nhân vật.')
  }
  const { opinions, readings, ...roster } = reply
  const votes = { ...saved.votes }
  const styles: Record<string, StyleId> = {}
  // Kiểu giọng cũ cũng phải hợp với những gì truyện cho thấy.
  for (const [name, style] of Object.entries(saved.styles)) {
    styles[name] = settle(style, { style, sure: false }, votes[name] ?? { m: 0, f: 0 }, cast.people.get(name))
  }
  for (const [name, opinion] of Object.entries(opinions)) {
    votes[name] = castVote(votes[name], opinion)
    styles[name] = settle(undefined, opinion, votes[name], cast.people.get(name))
  }
  const result: AiCast = {
    version: CAST_VERSION,
    votes,
    // Phân loại lại thì theo ý kiến mới; người không có trong danh sách gửi đi thì giữ nguyên.
    styles,
    readings: { ...saved.readings, ...readings },
    roster,
  }
  await db.transaction('rw', db.meta, db.outbox, () => putAiCast(bookId, result))
  return result
}
