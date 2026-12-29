import { countChars } from '../epub/text'

const isSpace = (char: string) => /[\s\u200b]/.test(char)

/** Số ký tự nhìn thấy được từ đầu chương tới một điểm trong DOM. */
export function offsetAt(body: HTMLElement, node: Node, nodeOffset: number): number {
  const range = body.ownerDocument.createRange()
  range.setStart(body, 0)
  range.setEnd(node, nodeOffset)
  return countChars(range.toString())
}

/** Vị trí trong chuỗi ngay trước ký tự nhìn thấy được thứ `count` (tính từ 0). */
function indexOfChar(text: string, count: number): number {
  for (let i = 0; i < text.length; i++) {
    if (isSpace(text[i]!)) continue
    if (count-- === 0) return i
  }
  return text.length
}

/** Đổi khoảng [start, end) tính theo ký tự thành Range của trình duyệt. */
export function rangeBetween(body: HTMLElement, start: number, end: number): Range | undefined {
  if (end <= start) return
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const range = body.ownerDocument.createRange()
  let total = 0
  let started = false
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    const length = countChars(text)
    if (!length) continue
    if (!started && start < total + length) {
      range.setStart(node, indexOfChar(text, start - total))
      started = true
    }
    if (started && end <= total + length) {
      range.setEnd(node, indexOfChar(text, end - total - 1) + 1)
      return range
    }
    total += length
  }
  if (!started || !body.lastChild) return
  range.setEndAfter(body.lastChild)
  return range
}
