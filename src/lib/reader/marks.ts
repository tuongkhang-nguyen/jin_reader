import { HIGHLIGHT_COLORS, type Highlight as SavedHighlight } from '../db'
import { rangeBetween } from './range'

export interface Span {
  chapter: number
  start: number
  end: number
}

const supported = typeof CSS !== 'undefined' && 'highlights' in CSS
const SAVED = [...Object.keys(HIGHLIGHT_COLORS).map((color) => `mark-${color}`), 'mark-note']

/** Tô màu lên chữ bằng CSS Custom Highlight, không chèn thẻ nào vào nội dung truyện. */
export class MarkPainter {
  #bodies = new Map<number, HTMLElement>()
  #saved: SavedHighlight[] = []
  #ranges = new Map<string, Range>()
  #single: Record<'found' | 'speaking', Span | undefined> = { found: undefined, speaking: undefined }

  attach(chapter: number, body: HTMLElement) {
    this.#bodies.set(chapter, body)
    this.#paint()
  }

  detach(chapter: number, body?: HTMLElement) {
    if (body && this.#bodies.get(chapter) !== body) return
    this.#bodies.delete(chapter)
    this.#paint()
  }

  bodyOf(node: Node): { chapter: number; body: HTMLElement } | undefined {
    for (const [chapter, body] of this.#bodies) if (body.contains(node)) return { chapter, body }
    return undefined
  }

  setSaved(highlights: SavedHighlight[]) {
    this.#saved = highlights
    this.#paint()
  }

  /** Đánh dấu tạm: kết quả tìm kiếm hoặc câu đang được đọc thành tiếng. */
  setSpan(kind: 'found' | 'speaking', span?: Span) {
    this.#single[kind] = span
    this.#paintSpan(kind)
  }

  /** Đoạn tô sáng nằm dưới điểm chạm. */
  hit(x: number, y: number): SavedHighlight | undefined {
    return this.#saved.find((item) =>
      Array.from(this.#ranges.get(item.id)?.getClientRects() ?? []).some(
        (rect) => x >= rect.left && x <= rect.right && y >= rect.top - 3 && y <= rect.bottom + 3,
      ),
    )
  }

  destroy() {
    this.#bodies.clear()
    if (supported) for (const name of [...SAVED, 'mark-found', 'mark-speaking']) CSS.highlights.delete(name)
  }

  #paint() {
    this.#ranges.clear()
    const groups = new Map(SAVED.map((name) => [name, [] as Range[]]))
    for (const item of this.#saved) {
      const body = this.#bodies.get(item.chapter)
      const range = body && rangeBetween(body, item.start, item.end)
      if (!range) continue
      this.#ranges.set(item.id, range)
      groups.get(`mark-${item.color}`)?.push(range)
      if (item.note) groups.get('mark-note')?.push(range)
    }
    if (!supported) return
    for (const [name, ranges] of groups) CSS.highlights.set(name, new Highlight(...ranges))
    this.#paintSpan('found')
    this.#paintSpan('speaking')
  }

  #paintSpan(kind: 'found' | 'speaking') {
    if (!supported) return
    const span = this.#single[kind]
    const body = span && this.#bodies.get(span.chapter)
    const range = body && rangeBetween(body, span.start, span.end)
    if (range) CSS.highlights.set(`mark-${kind}`, new Highlight(range))
    else CSS.highlights.delete(`mark-${kind}`)
  }
}
