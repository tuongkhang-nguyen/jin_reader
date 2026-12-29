import { isBlock, looksLikeChapterTitle, squash, titleKey } from './text'

const EDGE_SPACE = /^[\s\u00a0\u3000\u200b\ufeff]+/
const isBlank = (text: string | null) => !(text ?? '').replace(/[\s\u00a0\u3000\u200b\ufeff]+/g, '')

const hasBlockChild = (el: Element) => Array.from(el.children).some(isBlock)

/** Đổi "đoạn 1<br><br>đoạn 2" thành các thẻ <p> riêng để giãn đoạn và thụt đầu dòng có tác dụng. */
function splitLineBreaks(root: HTMLElement) {
  const holders = [root, ...root.querySelectorAll<HTMLElement>('p, div, section, article')]
  for (const holder of holders) {
    const lines: Node[][] = [[]]
    let breaks = 0
    for (const node of Array.from(holder.childNodes)) {
      if (node.nodeName === 'BR') {
        breaks++
        lines.push([])
      } else if (isBlock(node)) {
        lines.push([node], [])
      } else {
        lines.at(-1)!.push(node)
      }
    }
    const loose = lines.some((line) => line.some((node) => !isBlock(node) && !isBlank(node.textContent)))
    const mixed = hasBlockChild(holder) && loose
    // Một, hai <br> trong đoạn thường là thơ hoặc thư, giữ nguyên.
    if (!mixed && breaks < 3 && !(holder === root && loose)) continue

    const parts = lines.flatMap((line): Node[] => {
      const only = line[0]
      if (line.length === 1 && only && isBlock(only)) return [only]
      if (!line.some((node) => !isBlank(node.textContent) || node.nodeName === 'IMG')) return []
      const p = holder.ownerDocument.createElement('p')
      for (const attr of ['data-i', 'data-b', 'data-c']) if (holder.hasAttribute(attr)) p.setAttribute(attr, '')
      p.append(...line)
      return [p]
    })
    if (holder.tagName === 'P') holder.replaceWith(...parts)
    else holder.replaceChildren(...parts)
  }
}

function trimIndent(block: HTMLElement) {
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    node.nodeValue = text.replace(EDGE_SPACE, '')
    if (node.nodeValue) return
  }
}

const TITLE_PARTS = /[:\-–—.|]+/

/**
 * Ẩn các dòng đầu chương trùng với tên chương vì trang đọc đã tự hiện tên chương.
 * Chỉ ẩn chứ không xóa, để vị trí đọc không bị lệch khi bật/tắt phần dọn định dạng.
 */
function hideRepeatedTitle(root: HTMLElement, title: string): string {
  let shown = title
  let checked = 0
  for (const block of root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, p, div')) {
    if (hasBlockChild(block)) continue
    const text = squash(block.textContent ?? '')
    const key = titleKey(text)
    if (!key) continue
    const heading = /^H\d$/.test(block.tagName)
    const full = titleKey(shown)
    const same =
      key === full ||
      shown.split(TITLE_PARTS).some((part) => titleKey(part) === key) ||
      (heading && full.includes(key))
    const longer = !same && !!full && key.startsWith(full) && text.length <= 200 && (heading || looksLikeChapterTitle(text))
    if (!same && !longer) break
    if (longer) shown = text
    block.hidden = true
    if (++checked >= 4) break
  }
  return shown
}

/** Chuẩn hóa định dạng của một chương. Sửa trực tiếp `root`, trả về tên chương để hiển thị. */
export function cleanChapter(root: HTMLElement, title: string): string {
  splitLineBreaks(root)
  for (const block of root.querySelectorAll<HTMLElement>('p, div, h1, h2, h3, h4, h5, h6, blockquote, li')) {
    if (hasBlockChild(block)) continue
    if (isBlank(block.textContent) && !block.querySelector('img, hr')) block.remove()
    else trimIndent(block)
  }
  // <div> chỉ chứa chữ được đối xử như đoạn văn.
  for (const div of root.querySelectorAll<HTMLElement>('div')) {
    if (hasBlockChild(div) || isBlank(div.textContent)) continue
    const p = root.ownerDocument.createElement('p')
    for (const attr of Array.from(div.attributes)) p.setAttribute(attr.name, attr.value)
    p.append(...div.childNodes)
    div.replaceWith(p)
  }
  return title ? hideRepeatedTitle(root, title) : title
}
