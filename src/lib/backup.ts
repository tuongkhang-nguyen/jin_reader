import { strFromU8, strToU8, unzipSync, Zip, ZipPassThrough } from 'fflate'
import { db } from './db'
import { EpubError } from './epub/types'
import { importEpub } from './importer'
import { eachAi, readChange, restoreRecord, type Change, type Kind } from './records'
import { replaceSettings, settings } from './settings.svelte'

const MANIFEST = 'jin-reader.json'

interface BackupBook {
  id: string
  fileName: string
  addedAt: number
}

interface BackupManifest {
  app: 'jin-reader'
  version: 2
  exportedAt: string
  settings: unknown
  books: BackupBook[]
  records: Change[]
}

async function collectRecords(): Promise<Change[]> {
  const pack = (kind: Kind, rows: { updatedAt: number }[], id: (row: never) => string): Change[] =>
    rows.map((row) => ({ kind, id: id(row as never), at: row.updatedAt, data: row }))
  const fromAi: Change[] = []
  await eachAi(async (kind, id, at) => void fromAi.push(await readChange({ key: '', kind, id, at })))
  return [
    ...pack('progress', await db.progress.toArray(), (row: { bookId: string }) => row.bookId),
    ...pack('bookmark', await db.bookmarks.toArray(), (row: { id: string }) => row.id),
    ...pack('highlight', await db.highlights.toArray(), (row: { id: string }) => row.id),
    ...pack('cast', await db.casts.toArray(), (row: { bookId: string }) => row.bookId),
    ...pack('day', await db.days.toArray(), (row: { id: string }) => row.id),
    ...fromAi,
  ]
}

/** File sao lưu là một zip gồm các epub gốc, tiến độ, ghi chú, thống kê và setting. */
export async function createBackup(onProgress: (done: number, total: number) => void): Promise<Blob> {
  const books = await db.books.toArray()
  const manifest: BackupManifest = {
    app: 'jin-reader',
    version: 2,
    exportedAt: new Date().toISOString(),
    settings: { ...settings },
    books: books.map(({ id, fileName, addedAt }) => ({ id, fileName, addedAt })),
    records: await collectRecords(),
  }

  const blobs: Blob[] = []
  let chunks: Uint8Array<ArrayBuffer>[] = []
  let failure: Error | null = null
  const zip = new Zip((error, chunk) => {
    if (error) failure = error
    else chunks.push(chunk as Uint8Array<ArrayBuffer>)
  })
  const add = (name: string, bytes: Uint8Array) => {
    const entry = new ZipPassThrough(name)
    zip.add(entry)
    entry.push(bytes, true)
    // Gom thành Blob sau mỗi cuốn để trình duyệt đẩy được xuống đĩa, đỡ tốn RAM.
    blobs.push(new Blob(chunks))
    chunks = []
  }

  add(MANIFEST, strToU8(JSON.stringify(manifest)))
  for (const [index, book] of books.entries()) {
    const file = await db.files.get(book.id)
    if (file) add(`books/${book.id}.epub`, new Uint8Array(await file.blob.arrayBuffer()))
    onProgress(index + 1, books.length)
  }
  zip.end()
  if (failure) throw failure
  return new Blob([...blobs, ...chunks], { type: 'application/zip' })
}

function readManifest(bytes: Uint8Array): BackupManifest {
  // Bản 1 chỉ có tiến độ, chưa có ghi chú và thống kê.
  let data: (Omit<BackupManifest, 'version'> & { version: number; progress?: unknown }) | undefined
  try {
    const json = unzipSync(bytes, { filter: (file) => file.name === MANIFEST })[MANIFEST]
    data = json && JSON.parse(strFromU8(json))
  } catch {
    data = undefined
  }
  if (data?.app !== 'jin-reader' || !Array.isArray(data.books)) {
    throw new EpubError('Đây không phải file sao lưu của Jin Reader.')
  }
  if (data.version === 1 && Array.isArray(data.progress)) {
    const records = (data.progress as { bookId: string; updatedAt: number }[]).map(
      (row): Change => ({ kind: 'progress', id: row.bookId, at: row.updatedAt, data: row }),
    )
    return { ...data, version: 2, records }
  }
  if (data.version !== 2 || !Array.isArray(data.records)) {
    throw new EpubError('File sao lưu được tạo từ phiên bản mới hơn của app.')
  }
  return { ...data, version: 2 }
}

export interface RestoreResult {
  added: number
  existed: number
  failed: string[]
}

/** Gộp vào tủ sách hiện có: không xóa gì, bản ghi nào mới hơn thì giữ. */
export async function restoreBackup(
  file: Blob,
  onProgress: (done: number, total: number) => void,
): Promise<RestoreResult> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const manifest = readManifest(bytes)
  const result: RestoreResult = { added: 0, existed: 0, failed: [] }

  for (const [index, book] of manifest.books.entries()) {
    const fileName = typeof book.fileName === 'string' ? book.fileName : 'Sách.epub'
    try {
      const name = `books/${book.id}.epub`
      const epub = unzipSync(bytes, { filter: (entry) => entry.name === name })[name]
      if (!epub) throw new EpubError('Thiếu file trong bản sao lưu.')
      const addedAt = Number.isFinite(book.addedAt) ? book.addedAt : undefined
      const { existed } = await importEpub(new File([epub as Uint8Array<ArrayBuffer>], fileName), { addedAt })
      if (existed) result.existed++
      else result.added++
    } catch (error) {
      console.error(error)
      result.failed.push(fileName)
    }
    onProgress(index + 1, manifest.books.length)
  }
  for (const record of manifest.records) await restoreRecord(record)
  replaceSettings(manifest.settings)
  return result
}
