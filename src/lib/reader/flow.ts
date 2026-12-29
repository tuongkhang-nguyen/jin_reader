import type { Chapter } from '../db'
import { findLast, type Position, type TextBlock } from './position'
import { bodyOf, ChapterCache, findNote, renderChapter, showImages, type ReaderView, type ViewOptions } from './render'

interface Mounted {
  index: number
  article: HTMLElement
  blocks: TextBlock[]
  release: () => void
  /** Chương ở xa được rút nội dung, chỉ giữ lại chiều cao. */
  parked: boolean
}

/** Khoảng cách từ mép trên màn hình tới dòng được coi là "đang đọc". */
const READING_LINE = 96
const KEEP_AROUND = 2

/** Nối các chương thành một dòng cuộn liên tục, chỉ giữ vài chương gần chỗ đang đọc trong DOM. */
export class ChapterFlow implements ReaderView {
  position: Position = { chapter: 0, offset: 0 }

  #options: ViewOptions
  #mounted: Mounted[] = []
  #cache: ChapterCache
  #run = 0
  #filling = false
  #frame = 0
  #ownScrollTop = -1
  /** Trang chưa đủ dài để cuộn tới đúng chỗ, phải cuộn lại khi chương sau được nối vào. */
  #short = false
  #width = 0
  #resize: ResizeObserver
  /** Vị trí cuộn ở lần đo hoặc lần tự cuộn gần nhất. */
  #seenTop = 0
  #onFont = () => {
    // Font tải xong đúng lúc người đọc vừa cuộn mà chưa kịp đo thì theo chỗ mới, đừng kéo họ về chỗ cũ.
    if (Math.abs(this.#options.viewport.scrollTop - this.#seenTop) >= 1) this.#measure()
    else this.restore()
  }

  constructor(options: ViewOptions) {
    this.#options = options
    this.#cache = new ChapterCache(options.loadChapter)
    options.viewport.addEventListener('scroll', this.#onScroll, { passive: true })
    this.#resize = new ResizeObserver(() => {
      const width = options.viewport.clientWidth
      if (this.#width && width !== this.#width) this.reflow()
      else void this.#fill()
      this.#width = width
    })
    this.#resize.observe(options.viewport)
    document.fonts?.addEventListener('loadingdone', this.#onFont)
  }

  destroy() {
    this.#run++
    cancelAnimationFrame(this.#frame)
    this.#resize.disconnect()
    document.fonts?.removeEventListener('loadingdone', this.#onFont)
    this.#options.viewport.removeEventListener('scroll', this.#onScroll)
    this.#clear()
  }

  async goTo(position: Position) {
    const run = ++this.#run
    const last = this.#options.chapterChars.length - 1
    const chapter = Math.min(Math.max(0, position.chapter), last)
    const row = await this.#cache.get(chapter)
    if (run !== this.#run || !row) return
    this.#clear()
    this.position = { chapter, offset: chapter === position.chapter ? Math.max(0, position.offset) : 0 }
    const item = this.#create(chapter)
    this.#mounted = [item]
    this.#options.container.replaceChildren(item.article)
    this.#render(item, row)
    this.restore()
    this.#options.onMove(this.position)
    this.#filling = false
    await this.#fill()
  }

  /** Dựng lại quanh chỗ đang đọc sau khi đổi cỡ chữ, độ rộng... */
  reflow() {
    const current = this.#find(this.position.chapter)
    if (!current || current.parked) return
    for (const item of this.#mounted) {
      if (item === current) continue
      this.#release(item)
      // Gỡ từng chương khác thay vì gắn lại chương này, vì gắn lại sẽ làm mất chữ đang tô và đang bôi đen.
      item.article.remove()
    }
    this.#mounted = [current]
    this.restore()
    void this.#fill()
  }

  /** Cuộn tới đúng `position` theo bố cục hiện tại. */
  restore() {
    const item = this.#find(this.position.chapter)
    if (!item || item.parked) return
    const { viewport: scroller } = this.#options
    const top = scroller.getBoundingClientRect().top
    const block = this.position.offset > 0 && findLast(item.blocks, (b) => b.start <= this.position.offset)
    if (block) {
      const rect = block.el.getBoundingClientRect()
      const fraction = Math.min(1, (this.position.offset - block.start) / block.length)
      this.#scrollBy(rect.top + fraction * rect.height - top - READING_LINE)
    } else {
      this.#scrollBy(item.article.getBoundingClientRect().top - top)
    }
  }

  /** Nhảy tới ghi chú trong cùng chương, ví dụ [1]. */
  showNote(from: Element, id: string) {
    findNote(from, id)?.scrollIntoView({ block: 'center' })
  }

  visibleEnd() {
    const item = this.#find(this.position.chapter)
    const bottom = this.#options.viewport.getBoundingClientRect().bottom
    const block = item && findLast(item.blocks, (b) => b.el.getBoundingClientRect().top <= bottom)
    if (!block) return this.position.offset
    const rect = block.el.getBoundingClientRect()
    return block.start + Math.min(1, (bottom - rect.top) / (rect.height || 1)) * block.length
  }

  follow(position: Position) {
    const item = this.#find(position.chapter)
    if (!item || item.parked) return void this.goTo(position)
    const view = this.#options.viewport.getBoundingClientRect()
    const block = findLast(item.blocks, (b) => b.start <= position.offset)
    if (block) {
      const rect = block.el.getBoundingClientRect()
      const y = rect.top + ((position.offset - block.start) / block.length) * rect.height
      if (y > view.top + 60 && y < view.bottom - 140) return
    }
    this.position = position
    this.restore()
    this.#options.onMove(this.position)
    void this.#fill()
  }

  #find(index: number) {
    return this.#mounted.find((item) => item.index === index)
  }

  #create(index: number): Mounted {
    const article = document.createElement('article')
    article.dataset.chapter = String(index)
    return { index, article, blocks: [], release: () => {}, parked: true }
  }

  #render(item: Mounted, row: Chapter) {
    const { clean, chapterChars, loadImage } = this.#options
    item.article.style.height = ''
    item.blocks = renderChapter(item.article, row, { clean: clean(), last: item.index === chapterChars.length - 1 })
    item.parked = false
    const body = bodyOf(item.article)
    this.#options.onAttach(item.index, body)
    const releaseImages = showImages(item.article, loadImage, () => {
      if (item.index <= this.position.chapter) this.restore()
    })
    item.release = () => {
      releaseImages()
      this.#options.onDetach(item.index, body)
    }
  }

  #release(item: Mounted) {
    item.release()
    item.blocks = []
  }

  #clear() {
    for (const item of this.#mounted) this.#release(item)
    this.#mounted = []
    this.#options.container.replaceChildren()
  }

  #scrollBy(delta: number) {
    const { viewport: scroller } = this.#options
    const target = scroller.scrollTop + delta
    scroller.scrollTop = target
    this.#ownScrollTop = this.#seenTop = scroller.scrollTop
    this.#short = target - scroller.scrollTop > 2
  }

  /** Thay đổi phía trên chỗ đang đọc mà không làm chữ trên màn hình nhảy. */
  #keepPlace(change: () => void) {
    const anchor = this.#find(this.position.chapter)?.article
    const before = anchor?.getBoundingClientRect().top ?? 0
    const scrolled = Math.abs(this.#options.viewport.scrollTop - this.#seenTop) >= 1
    change()
    const delta = (anchor?.getBoundingClientRect().top ?? 0) - before
    if (delta) this.#scrollBy(delta)
    if (scrolled) this.#measure()
  }

  #onScroll = () => {
    if (this.#frame) return
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0
      // Lần cuộn do chính app tạo ra không được tính lại vị trí, tránh trôi dần khi kéo thanh cỡ chữ.
      if (Math.abs(this.#options.viewport.scrollTop - this.#ownScrollTop) >= 1) {
        this.#ownScrollTop = -1
        this.#short = false
        this.#measure()
      }
      void this.#fill()
    })
  }

  #measure() {
    const { viewport: scroller, chapterChars, onMove } = this.#options
    this.#seenTop = scroller.scrollTop
    const line = scroller.getBoundingClientRect().top + READING_LINE
    const above = (el: HTMLElement) => el.getBoundingClientRect().top <= line
    const item = findLast(this.#mounted, (m) => above(m.article)) ?? this.#mounted[0]
    if (!item) return
    const lastChapter = chapterChars.length - 1
    const atEnd =
      this.#mounted.at(-1)?.index === lastChapter &&
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
    if (atEnd) {
      this.position = { chapter: lastChapter, offset: chapterChars[lastChapter] ?? 0 }
    } else {
      const block = findLast(item.blocks, (b) => above(b.el))
      let offset = 0
      if (block) {
        const rect = block.el.getBoundingClientRect()
        const fraction = rect.height ? Math.min(1, (line - rect.top) / rect.height) : 0
        offset = block.start + fraction * block.length
      }
      this.position = { chapter: item.index, offset }
    }
    onMove(this.position)
  }

  async #fill() {
    if (this.#filling || !this.#mounted.length) return
    this.#filling = true
    const run = this.#run
    try {
      while (run === this.#run && (await this.#fillStep(run)));
    } finally {
      if (run === this.#run) this.#filling = false
    }
  }

  /** Làm một việc còn thiếu, trả về false khi không còn gì để làm. */
  async #fillStep(run: number): Promise<boolean> {
    const { viewport: scroller, container, chapterChars } = this.#options
    const current = this.position.chapter
    const view = scroller.getBoundingClientRect()
    const near = (item: Mounted) => {
      if (Math.abs(item.index - current) <= KEEP_AROUND) return true
      // Chương rất ngắn có thể vẫn nằm trên màn hình dù cách vài số thứ tự.
      const rect = item.article.getBoundingClientRect()
      return rect.bottom > view.top - 2 * view.height && rect.top < view.bottom + 2 * view.height
    }

    const empty = this.#mounted.find((item) => item.parked && near(item))
    if (empty) {
      const row = await this.#cache.get(empty.index)
      if (run !== this.#run || !row || !this.#mounted.includes(empty)) return false
      this.#keepPlace(() => this.#render(empty, row))
      if (empty.index === current) this.#measure()
      return true
    }
    for (const item of this.#mounted) {
      if (item.parked || near(item)) continue
      item.article.style.height = `${item.article.getBoundingClientRect().height}px`
      item.article.replaceChildren()
      this.#release(item)
      item.parked = true
    }

    const first = this.#mounted[0]!.index
    const last = this.#mounted.at(-1)!.index
    const margin = scroller.clientHeight * 1.5
    const wantsNext =
      last < chapterChars.length - 1 && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < margin
    const wantsPrevious = first > 0 && scroller.scrollTop < margin
    if (!wantsNext && !wantsPrevious) {
      if (last < chapterChars.length - 1) void this.#cache.get(last + 1)
      return false
    }

    const index = wantsNext ? last + 1 : first - 1
    const row = await this.#cache.get(index)
    if (run !== this.#run || !row) return false
    // Đang chờ tải thì reflow() có thể đã đổi danh sách chương.
    if (this.#mounted[0]!.index !== first || this.#mounted.at(-1)!.index !== last) return true
    const short = this.#short
    const item = this.#create(index)
    this.#keepPlace(() => {
      if (wantsNext) {
        this.#mounted.push(item)
        container.append(item.article)
      } else {
        this.#mounted.unshift(item)
        container.prepend(item.article)
      }
      this.#render(item, row)
    })
    if (short && wantsNext) this.restore()
    return true
  }
}
