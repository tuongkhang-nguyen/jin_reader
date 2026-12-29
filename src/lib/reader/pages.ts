import type { Chapter } from '../db'
import { findLast, type Position, type TextBlock } from './position'
import { bodyOf, ChapterCache, findNote, renderChapter, showImages, type ReaderView, type ViewOptions } from './render'

export interface PageInfo {
  /** Trang trong chương, tính từ 1. */
  page: number
  pages: number
}

export interface PagedOptions extends ViewOptions {
  /** Hiện hai trang cạnh nhau khi màn hình đủ rộng. */
  spread: () => boolean
  /** Đang thu gọn thì khung sách đã được dàn sẵn cho hai trang. */
  compact: () => boolean
  animate: () => boolean
  margin: () => number
  onPage: (info: PageInfo) => void
}

interface Mounted {
  index: number
  article: HTMLElement
  blocks: TextBlock[]
  images: HTMLElement[]
  release: () => void
  /** Tọa độ trang của trang đầu chương trên dải trang; có thể âm. */
  start: number
  pages: number
}

/** Chỗ đang đọc tính theo phần tử, để dàn lại chữ hay ảnh tải xong vẫn ở đúng trang. */
interface Anchor {
  el: HTMLElement
  fraction: number
}

const SPREAD_MIN_WIDTH = 900
const EASING = 'transform 220ms cubic-bezier(0.2, 0.7, 0.2, 1)'

/** Chia chương thành trang bằng CSS multi-column, các chương nối nhau trên một dải ngang. */
export class PagedView implements ReaderView {
  position: Position = { chapter: 0, offset: 0 }

  #options: PagedOptions
  #cache: ChapterCache
  #track = document.createElement('div')
  #mounted: Mounted[] = []
  #anchor: Anchor | null = null
  #page = 0
  #step = 1
  #viewportSize = ''
  #run = 0
  #filling: Promise<void> | null = null
  #resize: ResizeObserver
  #relayout = () => this.#layout()

  constructor(options: PagedOptions) {
    this.#options = options
    this.#cache = new ChapterCache(options.loadChapter)
    this.#track.className = 'page-track'
    options.viewport.scrollTop = 0
    options.container.replaceChildren(this.#track)
    this.#resize = new ResizeObserver(() => {
      if (this.#mounted.length && this.#sizeKey() !== this.#viewportSize) this.reflow()
    })
    this.#resize.observe(options.viewport)
    document.fonts?.addEventListener('loadingdone', this.#relayout)
  }

  destroy() {
    this.#run++
    this.#resize.disconnect()
    document.fonts?.removeEventListener('loadingdone', this.#relayout)
    for (const item of this.#mounted) item.release()
    this.#mounted = []
    const { container } = this.#options
    container.replaceChildren()
    container.classList.remove('spread')
    container.removeAttribute('style')
  }

  async goTo(position: Position) {
    const run = ++this.#run
    const chapter = Math.min(Math.max(0, position.chapter), this.#options.chapterChars.length - 1)
    const row = await this.#cache.get(chapter)
    if (run !== this.#run || !row) return
    for (const item of this.#mounted) item.release()
    this.#track.replaceChildren()
    this.position = { chapter, offset: chapter === position.chapter ? Math.max(0, position.offset) : 0 }
    this.#anchor = null
    this.#measureBox()
    const item = this.#create(chapter, row)
    this.#mounted = [item]
    this.#layout()
    this.#options.onMove(this.position)
    this.#filling = null
    await this.#fill()
  }

  reflow() {
    this.#measureBox()
    this.#layout()
  }

  /** Lật tới (1) hoặc lui (-1). Trả về false khi đã ở đầu hoặc cuối truyện. */
  async turn(direction: 1 | -1): Promise<boolean> {
    const run = this.#run
    if (!this.#itemAt(this.#page + direction)) await this.#fill()
    if (run !== this.#run) return false
    if (!this.#itemAt(this.#page + direction)) {
      this.#show(true)
      return false
    }
    this.#setPage(this.#page + direction)
    return true
  }

  toChapterEdge(edge: 'start' | 'end') {
    const item = this.#current()
    if (item) this.#setPage(edge === 'start' ? item.start : item.start + item.pages - 1)
  }

  /** Dải trang đi theo ngón tay. */
  drag(distance: number) {
    const blocked = !this.#itemAt(this.#page + (distance < 0 ? 1 : -1))
    this.#track.style.transition = 'none'
    this.#move(blocked ? distance / 4 : distance)
  }

  /** Thả tay: lật nếu kéo đủ xa hoặc đủ nhanh, không thì trả trang về chỗ cũ. */
  release(distance: number, velocity: number): Promise<boolean> {
    const far = Math.abs(distance) > this.#step * 0.22
    const fast = Math.abs(velocity) > 0.35 && Math.sign(velocity) === Math.sign(distance)
    if (distance && (far || fast)) return this.turn(distance < 0 ? 1 : -1)
    this.#show(true)
    return Promise.resolve(false)
  }

  showNote(from: Element, id: string) {
    const target = findNote(from, id)
    if (target) this.reveal(target)
  }

  /** Lật tới trang chứa phần tử, dùng cho ghi chú và khi di chuyển bằng phím Tab. */
  reveal(el: HTMLElement) {
    const item = this.#mounted.find(({ article }) => article.contains(el))
    if (!item) return
    const page = item.start + this.#pageOf(item, { el, fraction: 0 })
    if (page !== this.#page) this.#setPage(page)
  }

  visibleEnd() {
    const item = this.#current()
    if (!item) return this.position.offset
    const local = this.#page - item.start
    const block = findLast(item.blocks, (b) => (this.#fragments(item, b.el)[0]?.page ?? 0) <= local)
    if (!block) return this.position.offset
    const fragments = this.#fragments(item, block.el)
    const sum = (list: typeof fragments) => list.reduce((total, fragment) => total + fragment.height, 0)
    const seen = sum(fragments.filter((fragment) => fragment.page <= local)) / (sum(fragments) || 1)
    return block.start + seen * block.length
  }

  follow(position: Position) {
    const item = this.#mounted.find(({ index }) => index === position.chapter)
    if (!item) return void this.goTo(position)
    const page = item.start + this.#pageOf(item, this.#locate(item, position.offset))
    if (page !== this.#page) this.#setPage(page)
  }

  #current() {
    return this.#mounted.find((item) => item.index === this.position.chapter)
  }

  #itemAt(page: number) {
    return this.#mounted.find((item) => page >= item.start && page < item.start + item.pages)
  }

  #sizeKey() {
    const { viewport } = this.#options
    return `${viewport.clientWidth}x${viewport.clientHeight}`
  }

  #measureBox() {
    const { viewport, container, spread, compact, margin } = this.#options
    this.#viewportSize = this.#sizeKey()
    const roomy = viewport.clientWidth >= SPREAD_MIN_WIDTH && viewport.clientWidth > viewport.clientHeight
    const two = spread() && (compact() || roomy)
    container.classList.toggle('spread', two)
    container.style.width = '' // Đo lại bề rộng tối đa mà CSS cho phép.
    // Sách mở có bóng ở gáy, nên chữ phải lùi ra thêm.
    const gap = Math.max(48, Math.round(margin()) * 2) + (two && compact() ? 16 : 0)
    // Bề rộng cột phải là số nguyên, nếu không các trang sau sẽ lệch dần.
    let width = Math.floor(container.clientWidth)
    if (two) width -= (width - gap) % 2
    container.style.width = `${width}px`
    container.style.setProperty('--page-width', `${width}px`)
    container.style.setProperty('--page-gap', `${gap}px`)
    container.style.setProperty('--page-height', `${Math.floor(container.clientHeight)}px`)
    container.style.setProperty('--page-columns', two ? '2' : '1')
    this.#step = width + gap
  }

  #create(index: number, row: Chapter): Mounted {
    const { clean, chapterChars, loadImage } = this.#options
    const article = document.createElement('article')
    article.dataset.chapter = String(index)
    const blocks = renderChapter(article, row, { clean: clean(), last: index === chapterChars.length - 1 })
    this.#track.append(article)
    const body = bodyOf(article)
    const releaseImages = showImages(article, loadImage, this.#relayout)
    this.#options.onAttach(index, body)
    return {
      index,
      article,
      blocks,
      images: Array.from(article.querySelectorAll('img')),
      release: () => {
        releaseImages()
        this.#options.onDetach(index, body)
      },
      start: 0,
      pages: this.#countPages(article),
    }
  }

  #countPages(article: HTMLElement) {
    const gap = this.#step - article.clientWidth
    return Math.max(1, Math.ceil((article.scrollWidth + gap - 2) / this.#step))
  }

  /** Đếm lại số trang, xếp các chương quanh chương hiện tại và quay về đúng chỗ đang đọc. */
  #layout() {
    const current = this.#current()
    if (!current) return
    for (const item of this.#mounted) item.pages = this.#countPages(item.article)
    current.start = 0
    this.#place()
    this.#page = this.#pageOf(current, this.#anchor)
    this.#show(false)
    this.#report()
  }

  #place() {
    const current = this.#current()
    if (!current) return
    this.#mounted.sort((a, b) => a.index - b.index)
    const middle = this.#mounted.indexOf(current)
    for (let i = middle + 1; i < this.#mounted.length; i++) {
      const before = this.#mounted[i - 1]!
      this.#mounted[i]!.start = before.start + before.pages
    }
    for (let i = middle - 1; i >= 0; i--) {
      this.#mounted[i]!.start = this.#mounted[i + 1]!.start - this.#mounted[i]!.pages
    }
    for (const item of this.#mounted) {
      item.article.style.left = `${item.start * this.#step}px`
      item.article.inert = item !== current
    }
  }

  #move(distance: number) {
    this.#track.style.transform = `translateX(${distance - this.#page * this.#step}px)`
  }

  #show(animated: boolean) {
    this.#track.style.transition = animated && this.#options.animate() ? EASING : 'none'
    this.#move(0)
  }

  #setPage(page: number) {
    const item = this.#itemAt(page)
    if (!item) return
    this.#page = page
    this.#show(true)
    this.#measure(item)
    for (const other of this.#mounted) other.article.inert = other !== item
    this.#options.onMove(this.position)
    this.#report()
    void this.#fill()
  }

  #report() {
    const item = this.#current()
    if (item) this.#options.onPage({ page: this.#page - item.start + 1, pages: item.pages })
  }

  /** Một đoạn văn vắt qua nhiều trang sẽ có nhiều mảnh, mỗi mảnh thuộc một trang. */
  #fragments(item: Mounted, el: HTMLElement) {
    const left = item.article.getBoundingClientRect().left
    return Array.from(el.getClientRects(), (rect) => ({
      page: Math.floor((rect.left - left + 1) / this.#step),
      height: rect.height,
    }))
  }

  #locate(item: Mounted, offset: number): Anchor | null {
    const block = findLast(item.blocks, (b) => b.start <= offset)
    return block ? { el: block.el, fraction: Math.min(1, (offset - block.start) / block.length) } : null
  }

  #pageOf(item: Mounted, anchor: Anchor | null): number {
    const { chapter, offset } = this.position
    const { chapterChars } = this.#options
    let target = anchor
    if (!target) {
      if (offset <= 0) return 0
      if (chapter === chapterChars.length - 1 && offset >= (chapterChars[chapter] ?? 0)) return item.pages - 1
      target = this.#locate(item, offset)
      if (!target) return 0
    }
    const fragments = this.#fragments(item, target.el)
    let left = target.fraction * fragments.reduce((sum, fragment) => sum + fragment.height, 0)
    for (const fragment of fragments) {
      if (left < fragment.height) return Math.min(item.pages - 1, Math.max(0, fragment.page))
      left -= fragment.height
    }
    return Math.min(item.pages - 1, Math.max(0, fragments.at(-1)?.page ?? 0))
  }

  /** Ghi lại chữ (hoặc ảnh) đầu tiên trên trang hiện tại làm vị trí đọc. */
  #measure(item: Mounted) {
    const { chapterChars } = this.#options
    const local = this.#page - item.start
    const chapter = item.index
    const chars = chapterChars[chapter] ?? 0
    if (local === 0) {
      this.#anchor = null
      this.position = { chapter, offset: 0 }
      return
    }

    let low = 0
    let high = item.blocks.length
    while (low < high) {
      const middle = (low + high) >> 1
      if ((this.#fragments(item, item.blocks[middle]!.el).at(-1)?.page ?? 0) >= local) high = middle
      else low = middle + 1
    }
    const block = item.blocks[low]
    const fragments = block ? this.#fragments(item, block.el) : []
    const first = fragments.findIndex((fragment) => fragment.page === local)
    if (block && first >= 0) {
      const total = fragments.reduce((sum, fragment) => sum + fragment.height, 0)
      const before = fragments.slice(0, first).reduce((sum, fragment) => sum + fragment.height, 0)
      // Lùi vào trong mảnh một chút để làm tròn số không đẩy về trang trước.
      const fraction = total ? (before + Math.min(14, fragments[first]!.height / 2)) / total : 0
      this.#anchor = { el: block.el, fraction }
      this.position = { chapter, offset: block.start + fraction * block.length }
    } else {
      // Trang chỉ có ảnh.
      const image = item.images.find((img) => this.#fragments(item, img)[0]?.page === local)
      this.#anchor = image ? { el: image, fraction: 0 } : null
      this.position = { chapter, offset: block?.start ?? chars }
    }
    if (chapter === chapterChars.length - 1 && local === item.pages - 1) {
      this.position = { chapter, offset: chars }
    }
  }

  /** Dựng sẵn chương trước và chương sau để lật qua ranh giới chương không bị khựng. */
  #fill(): Promise<void> {
    this.#filling ??= this.#fillNeighbours().finally(() => (this.#filling = null))
    return this.#filling
  }

  async #fillNeighbours() {
    const run = this.#run
    for (;;) {
      const current = this.position.chapter
      const wanted = [current + 1, current - 1].find(
        (index) =>
          index >= 0 && index < this.#options.chapterChars.length && !this.#mounted.some((m) => m.index === index),
      )
      if (wanted === undefined) break
      const row = await this.#cache.get(wanted)
      if (run !== this.#run || !row) return
      if (Math.abs(wanted - this.position.chapter) > 1) continue
      this.#mounted.push(this.#create(wanted, row))
      this.#place()
    }
    const near = (item: Mounted) => Math.abs(item.index - this.position.chapter) <= 1
    for (const item of this.#mounted) {
      if (near(item)) continue
      item.release()
      item.article.remove()
    }
    this.#mounted = this.#mounted.filter(near)
  }
}
