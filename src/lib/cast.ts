import { db, getMeta, setMeta } from './db'
import type { CastRequest, CastUpdate } from './reader/cast.worker'
import type { Cast } from './reader/people'

/** Tăng số này khi sửa cách nhận diện, để truyện cũ được quét lại. */
const VERSION = 6
interface Saved {
  version: number
  cast: Cast
}

/** Lấy danh sách nhân vật đã lưu, hoặc quét cả truyện một lần rồi lưu lại. */
export function loadCast(bookId: string, chapters: number, onProgress: (ratio: number) => void) {
  let worker: Worker | undefined
  let cancelled = false
  const result = (async (): Promise<Cast | undefined> => {
    const saved = await getMeta<Saved>(`cast:${bookId}`)
    if (saved?.version === VERSION) return saved.cast
    if (cancelled) return
    const cast = await new Promise<Cast>((resolve, reject) => {
      worker = new Worker(new URL('./reader/cast.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<CastUpdate>) => {
        onProgress(data.progress)
        if (data.cast) resolve(data.cast)
      }
      worker.onerror = (event) => reject(new Error(event.message))
      worker.postMessage({ bookId, chapters } satisfies CastRequest)
    }).finally(() => worker?.terminate())
    // Truyện có thể vừa bị xóa trong lúc quét.
    if (await db.books.get(bookId)) await setMeta(`cast:${bookId}`, { version: VERSION, cast } satisfies Saved)
    return cast
  })()
  return {
    result,
    cancel: () => {
      cancelled = true
      worker?.terminate()
    },
  }
}
