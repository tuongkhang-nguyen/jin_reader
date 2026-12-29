import { db, type Book } from './db'
import { parseEpub } from './epub/parse'
import { EpubError, type EpubFiles } from './epub/types'
import { queueBook } from './records'

export interface ImportResult {
  id: string
  title: string
  existed: boolean
}

/** Mã nhận diện theo nội dung file (cyrb53), để không thêm trùng một cuốn hai lần. */
export function fingerprint(bytes: Uint8Array): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < bytes.length; i++) {
    const value = bytes[i]!
    a = Math.imul(a ^ value, 2654435761)
    b = Math.imul(b ^ value, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  const hash = 4294967296 * (2097151 & b) + (a >>> 0)
  return `${hash.toString(36)}-${bytes.length.toString(36)}`
}

function unzipInWorker(buffer: ArrayBuffer): Promise<EpubFiles> {
  const worker = new Worker(new URL('./epub/unzip.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<EpubFiles>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<{ files?: EpubFiles; error?: string }>) =>
      data.files ? resolve(data.files) : reject(new EpubError(data.error))
    worker.onerror = () => reject(new EpubError('Không giải nén được file epub.'))
    worker.postMessage(buffer, [buffer])
  }).finally(() => worker.terminate())
}

/** Bìa trong epub có khi nặng vài MB, thu nhỏ để tủ sách cuộn mượt. */
async function shrinkCover(cover: Blob | null): Promise<Blob | null> {
  if (!cover) return null
  try {
    const source = await createImageBitmap(cover)
    const scale = Math.min(1, 480 / source.width)
    const canvas = new OffscreenCanvas(Math.round(source.width * scale), Math.round(source.height * scale))
    canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
    source.close()
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })
  } catch {
    return cover // Ví dụ bìa SVG: dùng nguyên bản.
  }
}

interface ImportOptions {
  onProgress?: (ratio: number) => void
  /** Thời điểm thêm vào tủ, dùng khi khôi phục hoặc tải từ máy chủ. */
  addedAt?: number
  /** Truyện tải từ máy chủ thì không cần báo ngược lại. */
  fromCloud?: boolean
}

export async function importEpub(file: File, options: ImportOptions = {}): Promise<ImportResult> {
  const { onProgress, addedAt = Date.now(), fromCloud = false } = options
  const buffer = await file.arrayBuffer()
  const id = fingerprint(new Uint8Array(buffer))
  const existing = await db.books.get(id)
  if (existing) return { id, title: existing.title, existed: true }

  const parsed = await parseEpub(await unzipInWorker(buffer), file.name.replace(/\.epub$/i, ''), onProgress)
  const book: Book = {
    id,
    title: parsed.title,
    author: parsed.author,
    description: parsed.description,
    cover: await shrinkCover(parsed.cover),
    toc: parsed.toc,
    chapterChars: parsed.chapters.map((chapter) => chapter.chars),
    fileName: file.name,
    addedAt,
  }
  const source = new Blob([file], { type: 'application/epub+zip' })

  await db.transaction('rw', [db.books, db.chapters, db.images, db.files, db.cloud, db.outbox], async () => {
    await db.chapters.bulkPut(
      parsed.chapters.map(({ title, html }, index) => ({ bookId: id, index, title, html })),
    )
    await db.images.bulkPut(parsed.images.map((image) => ({ bookId: id, ...image })))
    await db.files.put({ bookId: id, blob: source })
    await db.books.put(book)
    await db.cloud.delete(id)
    if (!fromCloud) await queueBook(id)
  })
  return { id, title: book.title, existed: false }
}

export function describeError(error: unknown): string {
  if (error instanceof EpubError) return error.message
  const name = (error as Error | undefined)?.name
  const inner = (error as { inner?: Error } | undefined)?.inner?.name
  if (name === 'QuotaExceededError' || inner === 'QuotaExceededError') {
    return 'Trình duyệt đã hết chỗ lưu. Hãy xóa bớt sách rồi thử lại.'
  }
  console.error(error)
  return 'Có lỗi khi xử lý file này.'
}
