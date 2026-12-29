import type { Chapter } from '../db'
import { cleanChapter } from '../epub/clean'
import { indexBlocks, type Position, type TextBlock } from './position'

export interface ViewOptions {
  /** Khung nhìn: phần tử cuộn ở chế độ cuộn, phần tử nhận thao tác vuốt ở chế độ lật trang. */
  viewport: HTMLElement
  container: HTMLElement
  chapterChars: readonly number[]
  loadChapter: (index: number) => Promise<Chapter | undefined>
  loadImage: (path: string) => Promise<Blob | undefined>
  clean: () => boolean
  onMove: (position: Position) => void
  /** Nội dung một chương vừa được đưa vào hoặc rút khỏi trang. */
  onAttach: (chapter: number, body: HTMLElement) => void
  onDetach: (chapter: number, body: HTMLElement) => void
}

/** Phần chung của hai chế độ đọc: cuộn dọc và lật trang. */
export interface ReaderView {
  readonly position: Position
  goTo(position: Position): Promise<void>
  /** Ký tự cuối cùng đang thấy trong chương hiện tại. */
  visibleEnd(): number
  /** Đưa đoạn đang được đọc thành tiếng vào màn hình, không làm gì nếu đã thấy sẵn. */
  follow(position: Position): void
  /** Dàn lại chữ sau khi đổi cỡ chữ, lề... mà vẫn giữ đoạn đang đọc. */
  reflow(): void
  showNote(from: Element, id: string): void
  destroy(): void
}

/** Nhớ vài chương quanh chỗ đang đọc để chuyển chương không phải chờ. */
export class ChapterCache {
  #rows = new Map<number, Promise<Chapter | undefined>>()

  constructor(private read: (index: number) => Promise<Chapter | undefined>) {}

  get(index: number) {
    let row = this.#rows.get(index)
    if (!row) {
      row = this.read(index)
      this.#rows.set(index, row)
      for (const key of this.#rows.keys()) if (Math.abs(key - index) > 4) this.#rows.delete(key)
    }
    return row
  }
}

/** Đổ nội dung một chương vào `article`, trả về danh sách đoạn văn để tính vị trí đọc. */
export function renderChapter(article: HTMLElement, row: Chapter, { clean, last }: { clean: boolean; last: boolean }): TextBlock[] {
  const body = document.createElement('div')
  body.className = 'chapter-body'
  body.innerHTML = row.html // Đã qua DOMPurify lúc import.
  const parts: HTMLElement[] = [body]
  if (clean) {
    const title = cleanChapter(body, row.title)
    if (title) {
      const heading = document.createElement('h2')
      heading.className = 'chapter-title'
      heading.textContent = title
      parts.unshift(heading)
    }
  }
  if (last) {
    const end = document.createElement('p')
    end.className = 'book-end'
    end.textContent = 'Hết truyện'
    parts.push(end)
  }
  for (const link of body.querySelectorAll('a[href]')) {
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')
  }
  article.replaceChildren(...parts)
  return indexBlocks(body)
}

/** Nạp ảnh của chương. Trả về hàm giải phóng bộ nhớ. */
export function showImages(
  article: HTMLElement,
  loadImage: ViewOptions['loadImage'],
  onload: () => void,
): () => void {
  const urls: string[] = []
  let released = false
  for (const img of article.querySelectorAll<HTMLImageElement>('img[data-src]')) {
    void loadImage(img.dataset.src ?? '').then((blob) => {
      if (!blob || released) return
      const url = URL.createObjectURL(blob)
      urls.push(url)
      img.onload = () => {
        if (!released) onload()
      }
      img.src = url
    })
  }
  return () => {
    released = true
    for (const url of urls) URL.revokeObjectURL(url)
  }
}

export const bodyOf = (article: HTMLElement) => article.querySelector<HTMLElement>('.chapter-body')!

export const findNote = (from: Element, id: string): HTMLElement | undefined =>
  Array.from(from.closest('article')?.querySelectorAll<HTMLElement>('[data-id]') ?? []).find(
    (el) => el.dataset.id === id,
  )
