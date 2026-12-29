import { liveQuery } from 'dexie'
import { db, getMeta, setMeta, type CloudBook } from './db'
import { EpubError } from './epub/types'
import { importEpub } from './importer'
import { applyRemote, queueEverything, readChange, type Change } from './records'

/** Cloudflare KV không nhận file lớn hơn mức này. */
const MAX_FILE = 25 * 1024 * 1024
const BATCH = 200
/** Máy chủ từ chối cả lô nếu có bản ghi lớn hơn 64 KB, hoặc cả lô lớn hơn 8 MB. */
const MAX_RECORD = 60_000
const MAX_BATCH = 4_000_000
/** Tăng khi có thêm loại bản ghi, để máy đã đồng bộ từ trước gửi và nhận đủ loại mới. */
const KINDS_VERSION = 2

export const sync = $state({
  enabled: false,
  running: false,
  lastSync: 0,
  error: '',
  /** Truyện quá lớn để gửi file lên máy chủ. */
  tooLarge: [] as string[],
})

let secret = ''
let current: Promise<void> | undefined
let timer: ReturnType<typeof setTimeout> | undefined

class SyncError extends EpubError {
  override name = 'SyncError'
}

async function request(path: string, init: RequestInit = {}, key = secret): Promise<Response> {
  let response: Response
  try {
    // Mật khẩu có thể chứa tiếng Việt, mà header chỉ nhận ký tự ASCII.
    response = await fetch(new URL(`api/${path}`, document.baseURI), {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${encodeURIComponent(key)}` },
    })
  } catch {
    throw new SyncError('Không kết nối được máy chủ. App sẽ tự thử lại khi có mạng.')
  }
  if (response.status === 401) throw new SyncError('Sai mật khẩu đồng bộ.')
  if (response.status === 503) throw new SyncError('Máy chủ chưa đặt mật khẩu đồng bộ (SYNC_SECRET), hoặc mật khẩu ngắn hơn 16 ký tự.')
  if (response.headers.get('x-jin-sync') !== '1') throw new SyncError('Địa chỉ này không có máy chủ đồng bộ.')
  if (!response.ok) throw new SyncError(`Máy chủ báo lỗi ${response.status}.`)
  return response
}

async function exchange() {
  for (;;) {
    const waiting = await db.outbox.limit(BATCH).toArray()
    const entries: typeof waiting = []
    const changes: Change[] = []
    let size = 0
    for (const entry of waiting) {
      const change = await readChange(entry)
      const isAi = entry.kind === 'script' || entry.kind === 'aicast'
      const length = isAi ? new TextEncoder().encode(JSON.stringify(change.data)).length : 0
      if (size + length > MAX_BATCH) break
      entries.push(entry)
      // Kết quả AI đang làm dở hoặc quá lớn thì không gửi; mất nó chỉ là phải hỏi AI lại.
      if (isAi && (change.data === null || length > MAX_RECORD)) continue
      size += length
      changes.push(change)
    }
    const since = (await getMeta<number>('syncSeq')) ?? 0
    const response = await request('sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ since, changes }),
    })
    const result = (await response.json()) as { changes: Change[]; seq: number; more: boolean }
    await db.transaction('rw', db.outbox, async () => {
      for (const entry of entries) {
        // Có thể đã có thay đổi mới hơn trong lúc gửi.
        if ((await db.outbox.get(entry.key))?.at === entry.at) await db.outbox.delete(entry.key)
      }
    })
    for (const change of result.changes) await applyRemote(change)
    await setMeta('syncSeq', result.seq)
    if (!result.more && entries.length === waiting.length && waiting.length < BATCH) return
  }
}

async function uploadFiles() {
  const tooLarge: string[] = []
  const uploaded = new Set((await getMeta<string[]>('uploaded')) ?? [])
  for (const id of await db.books.toCollection().primaryKeys()) {
    if (uploaded.has(id)) continue
    const file = await db.files.get(id)
    if (!file) continue
    if (file.blob.size > MAX_FILE) {
      tooLarge.push((await db.books.get(id))?.title ?? id)
      continue
    }
    await request(`files/${id}`, { method: 'PUT', body: file.blob })
    await markUploaded(id)
  }
  sync.tooLarge = tooLarge
}

const markUploaded = (id: string) =>
  db.transaction('rw', db.meta, async () => {
    const uploaded = (await getMeta<string[]>('uploaded')) ?? []
    if (!uploaded.includes(id)) await setMeta('uploaded', [...uploaded, id])
  })

export function syncNow(): Promise<void> {
  if (!sync.enabled) return Promise.resolve()
  current ??= (async () => {
    sync.running = true
    try {
      await exchange()
      await uploadFiles()
      sync.lastSync = Date.now()
      sync.error = ''
      await setMeta('lastSync', sync.lastSync)
    } catch (error) {
      if (!(error instanceof SyncError)) console.error(error)
      sync.error = error instanceof SyncError ? error.message : 'Đồng bộ bị lỗi. App sẽ tự thử lại.'
    } finally {
      sync.running = false
      current = undefined
    }
  })()
  return current
}

function schedule(delay: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), delay)
}

export async function enableSync(password: string) {
  const key = password.trim()
  if (key.length < 16) throw new SyncError('Mật khẩu đồng bộ phải có ít nhất 16 ký tự.')
  await request('check', {}, key)
  secret = key
  await setMeta('syncSecret', key)
  await setMeta('syncSeq', 0)
  await setMeta('syncKinds', KINDS_VERSION)
  await setMeta('uploaded', [])
  await queueEverything()
  sync.enabled = true
  await syncNow()
}

/** Tắt trên máy này. Dữ liệu ở cả hai nơi vẫn còn. */
export async function disableSync() {
  sync.enabled = false
  secret = ''
  await db.meta.bulkDelete(['syncSecret', 'syncSeq', 'uploaded'])
  await db.cloud.clear()
}

export async function downloadBook(book: CloudBook, onProgress?: (ratio: number) => void) {
  const response = await request(`files/${book.id}`).catch((error: unknown) => {
    if (error instanceof SyncError && error.message.includes('404')) {
      throw new SyncError('File truyện chưa có trên máy chủ. Hãy mở app trên máy đã thêm truyện rồi thử lại sau một phút.')
    }
    throw error
  })
  const file = new File([await response.blob()], book.fileName)
  const { id } = await importEpub(file, { onProgress, addedAt: book.addedAt, fromCloud: true })
  if (id !== book.id) throw new SyncError('File tải về không đúng với truyện này.')
  await markUploaded(id)
}

export async function startSync() {
  secret = (await getMeta<string>('syncSecret')) ?? ''
  sync.lastSync = (await getMeta<number>('lastSync')) ?? 0
  if (secret && (await getMeta<number>('syncKinds')) !== KINDS_VERSION) {
    await queueEverything()
    await setMeta('syncSeq', 0)
    await setMeta('syncKinds', KINDS_VERSION)
  }
  sync.enabled = !!secret
  void syncNow()

  addEventListener('online', () => schedule(500))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(200)
    else if (sync.enabled) void syncNow() // Gửi nốt trước khi chuyển sang thiết bị khác.
  })
  let first = true
  liveQuery(() => db.outbox.count()).subscribe({
    next: (count) => {
      if (count && !first && sync.enabled) schedule(6_000)
      first = false
    },
    error: console.error,
  })
}
