import { countChars, isBlock } from '../epub/text'

/** Vị trí đọc theo chữ, không theo pixel, nên đổi cỡ chữ hay xoay màn hình vẫn đúng chỗ. */
export interface Position {
  chapter: number
  offset: number
}

export interface TextBlock {
  el: HTMLElement
  start: number
  length: number
}

/** Lập danh sách đoạn văn kèm vị trí ký tự. Đoạn bị ẩn vẫn được đếm nhưng không đưa vào danh sách. */
export function indexBlocks(root: HTMLElement): TextBlock[] {
  const blocks: TextBlock[] = []
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let total = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = countChars(node.nodeValue ?? '')
    if (!length) continue
    let el = node.parentElement!
    while (el !== root && !isBlock(el as Node)) el = el.parentElement!
    const last = blocks.at(-1)
    if (last?.el === el) last.length = total + length - last.start
    else blocks.push({ el, start: total, length })
    total += length
  }
  return blocks.filter((block) => !block.el.closest('[hidden]'))
}

/** Phần tử cuối cùng thỏa điều kiện trong danh sách đã sắp xếp, hoặc undefined. */
export function findLast<T>(items: readonly T[], matches: (item: T) => boolean): T | undefined {
  let low = 0
  let high = items.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (matches(items[middle]!)) low = middle + 1
    else high = middle
  }
  return items[low - 1]
}

export interface ReadingStats {
  /** Số ký tự đã đi qua tính từ đầu truyện. */
  read: number
  chapterRatio: number
  bookRatio: number
  minutesLeft: number
}

/** `speed` là số ký tự đọc được mỗi phút. */
export function readingStats(chapterChars: readonly number[], { chapter, offset }: Position, speed: number): ReadingStats {
  let before = 0
  let total = 0
  chapterChars.forEach((chars, index) => {
    if (index < chapter) before += chars
    total += chars
  })
  const size = chapterChars[chapter] ?? 0
  const read = Math.min(offset, size)
  return {
    read: before + read,
    chapterRatio: size ? read / size : 0,
    bookRatio: total ? (before + read) / total : 0,
    minutesLeft: Math.ceil((total - before - read) / speed),
  }
}

export function formatMinutes(minutes: number): string {
  if (minutes < 1) return 'sắp hết truyện'
  if (minutes < 60) return `còn khoảng ${minutes} phút`
  return `còn khoảng ${Math.round(minutes / 60).toLocaleString('vi')} giờ`
}
