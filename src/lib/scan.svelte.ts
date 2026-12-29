import { liveQuery } from 'dexie'
import { ai, AiError, classifyQuietly, directBatch, finishedChapters, forgetScripts, scanWait } from './ai.svelte'
import { loadCast } from './cast'
import { db, getMeta, setMeta } from './db'
import { BIG, type ChapterText } from './reader/batches'
import { mergeCast } from './reader/roster'
import { chapterSentences } from './reader/speaker'
import { settings } from './settings.svelte'

/** Quét AI cả truyện ở chế độ nền: làm một lần, lưu lại, hết lượt thì hôm sau làm tiếp. */
export interface ScanJob {
  bookId: string
  state: 'on' | 'paused' | 'done'
  /** Số chương đã xong trong phần định quét. */
  done: number
  total: number
  /** Thứ tự xếp hàng. */
  at: number
  error?: string
}

/** Truyện dài hơn mức này thì chỉ quét trước một đoạn, nếu không sẽ mất nhiều tháng. */
export const WHOLE_BOOK = 100
export const AHEAD = 20
const RETRY = 10 * 60_000
/** Hẹn giờ quá dài sẽ bị trôi khi máy ngủ, nên cứ chừng này lại xem lại. */
const LONGEST_WAIT = 30 * 60_000

export const scan = $state({
  /** Tự quét khi thêm truyện mới. */
  auto: false,
  /** Truyện đang được quét ngay lúc này. */
  active: '',
  /** Hết lượt, chờ tới lúc này. */
  waitUntil: 0,
})

const jobKey = (bookId: string) => `scan:${bookId}`
const getJob = (bookId: string) => getMeta<ScanJob>(jobKey(bookId))
export const allJobs = async () => (await db.meta.where('key').startsWith('scan:').toArray()).map(({ value }) => value as ScanJob)

/** Sửa việc quét nếu nó vẫn còn. Trả về bản mới. */
const change = (bookId: string, patch: Partial<ScanJob>) =>
  db.transaction('rw', db.meta, async () => {
    const job = await getJob(bookId)
    if (!job) return
    const next = { ...job, ...patch }
    await setMeta(jobKey(bookId), next)
    return next
  })

export async function setAuto(on: boolean) {
  scan.auto = on
  await setMeta('aiAutoScan', on)
}

export async function queueScan(bookId: string) {
  const old = await getJob(bookId)
  await setMeta(jobKey(bookId), { bookId, done: old?.done ?? 0, total: old?.total ?? 0, state: 'on', at: Date.now() } satisfies ScanJob)
  wake()
}
export const pauseScan = (bookId: string) => change(bookId, { state: 'paused' })
export async function rescan(bookId: string) {
  await forgetScripts(bookId)
  await setMeta(jobKey(bookId), { bookId, done: 0, total: 0, state: 'on', at: Date.now() } satisfies ScanJob)
  wake()
}

/** Quét từ chỗ đang đọc trở đi, rồi mới vòng lại phần đầu. */
export function targets(chapterCount: number, from: number): number[] {
  const all = Array.from({ length: chapterCount }, (_, i) => i)
  if (chapterCount <= WHOLE_BOOK) return [...all.slice(from), ...all.slice(0, from)]
  return all.slice(from, from + AHEAD)
}

/** Làm một bước nhỏ của một truyện. Trả về false khi truyện này không còn gì để làm. */
async function step(bookId: string): Promise<boolean> {
  const book = await db.books.get(bookId)
  if (!book) {
    await db.meta.delete(jobKey(bookId))
    return false
  }
  const chapterCount = book.chapterChars.length
  const scanned = await loadCast(bookId, chapterCount, () => {}).result
  if (!scanned) return false
  const choice = await db.casts.get(bookId)
  const pinned = new Set([...Object.keys(choice?.styles ?? {}), ...Object.keys(choice?.tweaks ?? {})])
  const { roster } = await classifyQuietly({ bookId, title: book.title, chapterCount, cast: scanned, pinned })
  const cast = mergeCast(scanned, roster)

  const wanted = targets(chapterCount, (await db.progress.get(bookId))?.chapter ?? 0)
  const report = async () => {
    const finished = await finishedChapters(bookId, wanted)
    await change(bookId, { done: finished.size, total: wanted.length, error: undefined })
    return wanted.filter((chapter) => !finished.has(chapter))
  }
  const left = await report()
  if ((await getJob(bookId))?.state !== 'on') return false
  if (left.length) {
    // Lấy vừa đủ chương cho một lô.
    const chapters: ChapterText[] = []
    let chars = 0
    for (const chapter of left) {
      const row = await db.chapters.get([bookId, chapter])
      if (!row) continue
      chapters.push({ chapter, sentences: chapterSentences(row, settings.clean, cast) })
      chars += book.chapterChars[chapter] ?? 0
      if (chars > BIG.chars) break
    }
    if (await directBatch({ bookId, title: book.title, cast, chapters }, true)) {
      await report()
      return true
    }
  }
  if ((await report()).length === 0) await change(bookId, { state: 'done' })
  else await change(bookId, { state: 'paused', error: 'Có chương không đọc được.' })
  return false
}

let timer: ReturnType<typeof setTimeout> | undefined
let running = false
let again = false

/** Có việc thì làm. Gọi bao nhiêu lần cũng được. */
export function wake() {
  clearTimeout(timer)
  if (running) {
    again = true
    return
  }
  running = true
  // Mở app ở nhiều tab thì chỉ một tab được quét.
  const work = navigator.locks ? navigator.locks.request('jin-reader:scan', run) : run()
  void work.catch(console.error).finally(() => {
    running = false
    scan.active = ''
    if (again) {
      again = false
      wake()
    }
  })
}

const sleepUntil = (at: number) => {
  scan.waitUntil = at
  timer = setTimeout(wake, Math.min(LONGEST_WAIT, Math.max(1000, at - Date.now())))
}

async function run() {
  scan.waitUntil = 0
  while (ai.enabled && navigator.onLine !== false) {
    const job = (await allJobs()).filter(({ state }) => state === 'on').sort((a, b) => a.at - b.at)[0]
    if (!job) return
    const wait = scanWait()
    if (wait) return sleepUntil(wait)
    scan.active = job.bookId
    try {
      await step(job.bookId)
    } catch (error) {
      if (error instanceof AiError && ['quota', 'server', 'network'].includes(error.reason)) return sleepUntil(error.until || Date.now() + RETRY)
      if (!(error instanceof AiError)) console.error(error)
      // Lỗi khác thì thử lại cũng vậy, nên dừng truyện này để khỏi tốn lượt; truyện sau vẫn được quét.
      await change(job.bookId, { state: 'paused', error: error instanceof AiError ? error.message : 'Quét bị lỗi.' })
    }
  }
}

/** Đọc sang chỗ khác thì phần cần quét trước cũng dời theo. */
async function followReading() {
  for (const { bookId, state } of await allJobs()) {
    if (state !== 'done') continue
    const chapterCount = (await db.books.get(bookId))?.chapterChars.length ?? 0
    if (chapterCount <= WHOLE_BOOK) continue
    const wanted = targets(chapterCount, (await db.progress.get(bookId))?.chapter ?? 0)
    const finished = await finishedChapters(bookId, wanted)
    // Chờ thiếu một nửa rồi mới quét tiếp, để mỗi lần gọi gom được nhiều chương.
    if (wanted.length - finished.size >= AHEAD / 2) await change(bookId, { state: 'on', done: finished.size, total: wanted.length })
  }
}

export async function startScan() {
  scan.auto = (await getMeta<boolean>('aiAutoScan')) ?? false
  addEventListener('online', wake)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') wake()
  })
  let last = ''
  liveQuery(async () => (await db.progress.toArray()).map(({ bookId, chapter }) => `${bookId}/${chapter}`).join()).subscribe({
    next: (places) => {
      if (places === last) return
      last = places
      void followReading().then(wake).catch(console.error)
    },
    error: console.error,
  })
}
