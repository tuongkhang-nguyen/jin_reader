import Dexie, { type Table } from 'dexie'
import { db, getMeta, setMeta, type CloudBook, type OutboxEntry } from './db'
import { isReading } from './reader/pronounce'
import { isFinished, packScript, unpackScript } from './reader/script-pack'
import { isStyle, TWEAK_LIMIT } from './reader/voice-plan'

export type Kind = OutboxEntry['kind']
/** Kết quả AI: `script` là một chương, `aicast` là bảng nhân vật của một truyện. */
type AiKind = 'script' | 'aicast'
type PlainKind = Exclude<Kind, 'book' | AiKind>
const isAi = (kind: Kind): kind is AiKind => kind === 'script' || kind === 'aicast'

/** Bản ghi trao đổi với máy chủ đồng bộ và lưu trong file sao lưu. `data` rỗng nghĩa là đã xóa. */
export interface Change {
  kind: Kind
  id: string
  at: number
  data: unknown
}

const tables = {
  progress: db.progress,
  bookmark: db.bookmarks,
  highlight: db.highlights,
  day: db.days,
  cast: db.casts,
} as unknown as Record<PlainKind, Table<{ updatedAt: number }, string>>

type RowOf = {
  progress: import('./db').Progress
  bookmark: import('./db').Bookmark
  highlight: import('./db').Highlight
  day: import('./db').ReadingDay
  cast: import('./db').CastChoice
}

export const scriptId = (bookId: string, chapter: number) => `${bookId}_${chapter}`
const castKey = (bookId: string) => `aicast:${bookId}`
type Dated = Record<string, unknown> & { updatedAt: number }

async function readAi(kind: AiKind, id: string): Promise<Dated | undefined> {
  if (kind === 'aicast') {
    const row = await getMeta<Record<string, unknown>>(castKey(id))
    return row && { ...row, updatedAt: Number(row.updatedAt ?? 0) }
  }
  const [bookId, chapter] = id.split('_') as [string, string]
  const row = await db.scripts.get([bookId, Number(chapter)])
  return isFinished(row) ? { ...packScript(row.version, row.directions), updatedAt: row.updatedAt ?? 0 } : undefined
}

async function writeAi(kind: AiKind, id: string, data: Record<string, unknown>, updatedAt: number) {
  if (kind === 'aicast') return void (await setMeta(castKey(id), { ...data, updatedAt }))
  const [bookId, chapter] = id.split('_') as [string, string]
  await db.scripts.put({ bookId, chapter: Number(chapter), version: Number(data.version), directions: unpackScript(data)!, updatedAt })
}

/** Mọi kết quả AI đang có, kể cả của truyện đã xóa. */
export async function eachAi(visit: (kind: AiKind, id: string, at: number) => Promise<void>) {
  for (const key of await db.meta.where('key').startsWith('aicast:').primaryKeys()) {
    const id = key.slice('aicast:'.length)
    const row = await readAi('aicast', id)
    if (row?.roster) await visit('aicast', id, row.updatedAt || 1)
  }
  const chapters: { id: string; at: number }[] = []
  await db.scripts.each((row) => {
    if (isFinished(row)) chapters.push({ id: scriptId(row.bookId, row.chapter), at: row.updatedAt || 1 })
  })
  for (const { id, at } of chapters) await visit('script', id, at)
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isText = (value: unknown): value is string => typeof value === 'string'

const isStep = (value: unknown) => value === undefined || (isNumber(value) && Math.abs(value) <= TWEAK_LIMIT)
function isTweak(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const { voice, pitch, rate, reading } = value as Record<string, unknown>
  return (voice === undefined || isText(voice)) && isStep(pitch) && isStep(rate) && (reading === undefined || isReading(reading))
}

const isMap = (value: unknown, check: (item: unknown) => boolean) =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(check)
const isBallot = (value: unknown) => {
  const { m, f } = (value ?? {}) as Record<string, unknown>
  return isNumber(m) && isNumber(f)
}
const isTexts = (value: unknown) => Array.isArray(value) && value.every(isText)
const isRoster = (value: unknown) => {
  const { aliases, outsiders, leads } = (value ?? {}) as Record<string, unknown>
  return isMap(aliases, isText) && isTexts(outsiders) && isTexts(leads)
}

/** Dữ liệu đến từ ngoài (máy chủ, file sao lưu) phải đúng dạng mới được ghi vào máy. */
const valid: Record<Kind, (row: Record<string, unknown>) => boolean> = {
  book: (r) => isText(r.title) && isText(r.author) && isText(r.fileName) && isNumber(r.size) && isNumber(r.addedAt),
  progress: (r) => isText(r.bookId) && isNumber(r.chapter) && isNumber(r.offset) && isNumber(r.ratio),
  bookmark: (r) => isText(r.bookId) && isNumber(r.chapter) && isNumber(r.offset) && isText(r.text) && isNumber(r.createdAt),
  highlight: (r) =>
    isText(r.bookId) && isNumber(r.chapter) && isNumber(r.start) && isNumber(r.end) && isText(r.text) &&
    isText(r.note) && isText(r.color) && isNumber(r.createdAt),
  day: (r) => isText(r.day) && isText(r.bookId) && isText(r.title) && isNumber(r.seconds) && isNumber(r.chars),
  cast: (r) =>
    isText(r.bookId) && !!r.styles && typeof r.styles === 'object' && Object.values(r.styles).every(isStyle) &&
    (r.tweaks === undefined || (!!r.tweaks && typeof r.tweaks === 'object' && Object.values(r.tweaks).every(isTweak))),
  script: (r) => !!unpackScript(r),
  aicast: (r) => isNumber(r.version) && isMap(r.styles, isStyle) && isMap(r.readings, isReading) && isMap(r.votes, isBallot) && (r.roster === undefined || isRoster(r.roster)),
}
const isId = (kind: Kind, id: unknown): id is string => isText(id) && (kind !== 'script' || /^[\w-]+_\d+$/.test(id))

/** Mỗi truyện chỉ có một bản ghi loại này, nên dùng luôn mã truyện làm khóa. */
const keyFor = (kind: PlainKind, id: string) => (kind === 'progress' || kind === 'cast' ? { bookId: id } : { id })

export const queue = (kind: Kind, id: string, at: number) => db.outbox.put({ key: `${kind}/${id}`, kind, id, at })
export const queueBook = (id: string, at = Date.now()) => queue('book', id, at)

export async function saveRecord<K extends PlainKind>(kind: K, row: RowOf[K]) {
  const id = 'id' in row ? row.id : row.bookId
  await db.transaction('rw', [tables[kind], db.outbox], async () => {
    await tables[kind].put(row)
    await queue(kind, id, row.updatedAt)
  })
}

export async function removeRecord(kind: PlainKind, id: string) {
  await db.transaction('rw', [tables[kind], db.outbox], async () => {
    await tables[kind].delete(id)
    await queue(kind, id, Date.now())
  })
}

const everything = [
  db.books, db.chapters, db.images, db.files, db.progress, db.bookmarks, db.highlights, db.casts, db.scripts, db.cloud, db.outbox,
  db.meta,
]

async function dropContent(id: string) {
  await db.books.delete(id)
  await db.files.delete(id)
  // Kết quả AI được giữ lại: nó tốn lượt mới có, và mã truyện tính theo nội dung file nên thêm lại là dùng được ngay.
  await db.meta.bulkDelete([`cast:${id}`, `seats:${id}`, `scan:${id}`])
  await db.chapters.where('[bookId+index]').between([id, Dexie.minKey], [id, Dexie.maxKey]).delete()
  await db.images.where('[bookId+path]').between([id, Dexie.minKey], [id, Dexie.maxKey]).delete()
}

/** Xóa truyện cùng tiến độ, dấu trang và ghi chú. Thống kê thời gian đọc được giữ lại. */
export async function deleteBook(id: string, { fromRemote = false } = {}) {
  const at = Date.now()
  await db.transaction('rw', everything, async () => {
    await dropContent(id)
    await db.cloud.delete(id)
    const uploaded = (await getMeta<string[]>('uploaded')) ?? []
    await setMeta('uploaded', uploaded.filter((item) => item !== id))
    if (!fromRemote) {
      await queue('book', id, at)
      if (await db.progress.get(id)) await queue('progress', id, at)
      if (await db.casts.get(id)) await queue('cast', id, at)
      for (const row of await db.bookmarks.where({ bookId: id }).toArray()) await queue('bookmark', row.id, at)
      for (const row of await db.highlights.where({ bookId: id }).toArray()) await queue('highlight', row.id, at)
    }
    await db.progress.delete(id)
    await db.casts.delete(id)
    await db.bookmarks.where({ bookId: id }).delete()
    await db.highlights.where({ bookId: id }).delete()
  })
}

/** Chỉ gỡ nội dung khỏi máy này; tiến độ và ghi chú vẫn còn, tải lại được từ máy chủ. */
export async function unloadBook(id: string) {
  await db.transaction('rw', everything, async () => {
    // Không bao giờ gỡ bản duy nhất.
    if (!(await getMeta<string[]>('uploaded'))?.includes(id)) throw new Error('Truyện chưa có trên máy chủ')
    const data = await describeBook(id)
    if (!data) return
    await dropContent(id)
    await db.cloud.put(data)
  })
}

async function describeBook(id: string): Promise<CloudBook | undefined> {
  const book = await db.books.get(id)
  if (!book) return db.cloud.get(id)
  const file = await db.files.get(id)
  const { title, author, fileName, addedAt } = book
  return { id, title, author, fileName, addedAt, size: file?.blob.size ?? 0 }
}

export async function readChange({ kind, id, at }: OutboxEntry): Promise<Change> {
  const data = kind === 'book' ? await describeBook(id) : isAi(kind) ? await readAi(kind, id) : await tables[kind].get(id)
  return { kind, id, at, data: data ?? null }
}

/** Ghi một thay đổi từ máy chủ. Bỏ qua nếu máy này có thay đổi mới hơn chưa gửi. */
export async function applyRemote(change: Change): Promise<boolean> {
  const { kind, id, at, data } = change
  if (!Object.hasOwn(valid, kind) || !isId(kind, id) || !isNumber(at)) return false
  if (data !== null && (typeof data !== 'object' || !valid[kind](data as Record<string, unknown>))) return false
  const pending = await db.outbox.get(`${kind}/${id}`)
  if (pending && pending.at >= at) return false

  if (kind === 'book') {
    if (data === null) await deleteBook(id, { fromRemote: true })
    else if (!(await db.books.get(id))) await db.cloud.put({ ...(data as CloudBook), id })
    return true
  }
  if (isAi(kind)) {
    if (data === null || (await readAi(kind, id))?.updatedAt === at) return false
    await writeAi(kind, id, data as Record<string, unknown>, at)
    return true
  }
  const current = await tables[kind].get(id)
  if (data === null) await tables[kind].delete(id)
  else if (current?.updatedAt === at) return false // Chính bản ghi máy này vừa gửi lên.
  else await tables[kind].put({ ...(data as object), ...keyFor(kind, id), updatedAt: at })
  return true
}

/** Khi mới bật đồng bộ: đưa mọi dữ liệu sẵn có vào hàng chờ gửi, giữ nguyên thời điểm của từng bản ghi. */
export async function queueEverything() {
  await db.transaction('rw', [...everything, db.days], async () => {
    const pending = new Set(await db.outbox.toCollection().primaryKeys())
    const add = async (kind: Kind, id: string, at: number) => {
      if (!pending.has(`${kind}/${id}`)) await queue(kind, id, at)
    }
    for (const book of await db.books.toArray()) await add('book', book.id, book.addedAt)
    for (const row of await db.progress.toArray()) await add('progress', row.bookId, row.updatedAt)
    for (const row of await db.bookmarks.toArray()) await add('bookmark', row.id, row.updatedAt)
    for (const row of await db.highlights.toArray()) await add('highlight', row.id, row.updatedAt)
    for (const row of await db.casts.toArray()) await add('cast', row.bookId, row.updatedAt)
    for (const row of await db.days.toArray()) await add('day', row.id, row.updatedAt)
    await eachAi(add)
  })
}

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('')

/** Ghi một bản ghi từ file sao lưu nếu nó mới hơn bản đang có. */
export async function restoreRecord({ kind, id, at, data }: Change): Promise<void> {
  if (!Object.hasOwn(valid, kind) || kind === 'book' || !isId(kind, id) || !isNumber(at)) return
  if (!data || typeof data !== 'object' || !valid[kind](data as Record<string, unknown>)) return
  if (isAi(kind)) {
    const own = await readAi(kind, id)
    if (own && own.updatedAt >= at) return
    await db.transaction('rw', db.scripts, db.meta, db.outbox, async () => {
      await writeAi(kind, id, data as Record<string, unknown>, at)
      await queue(kind, id, at)
    })
    return
  }
  const current = await tables[kind].get(id)
  if (current && current.updatedAt >= at) return
  await saveRecord(kind, { ...(data as object), ...keyFor(kind, id), updatedAt: at } as never)
}
