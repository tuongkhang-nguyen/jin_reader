/** Các hàm xử lý chữ dùng chung cho phần đọc epub và phần hiển thị. */

const BLOCK_TAGS = new Set([
  'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'SECTION', 'ARTICLE',
  'ASIDE', 'FIGURE', 'FIGCAPTION', 'PRE', 'UL', 'OL', 'DL', 'DT', 'DD', 'TABLE', 'TR', 'TD', 'TH',
  'TBODY', 'THEAD', 'HR',
])

export const isBlock = (node: Node): node is HTMLElement =>
  node.nodeType === 1 && BLOCK_TAGS.has((node as Element).tagName)

/** Số ký tự nhìn thấy được. Bỏ khoảng trắng để vị trí đọc không đổi khi dọn định dạng. */
export const countChars = (text: string): number => text.replace(/[\s\u200b]+/g, '').length

export const squash = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Bỏ dấu tiếng Việt để tìm "chuong" cũng ra "Chương". */
export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()

const folded = new Map<string, string>()

/** Như fold() nhưng giữ nguyên độ dài, để vị trí tìm thấy khớp với văn bản gốc. Cần đầu vào dạng NFC. */
export const foldSameLength = (text: string): string =>
  text.replace(/[^\x00-\x60\x7b-\x7f]|[A-Z]/g, (char) => {
    let base = folded.get(char)
    if (base === undefined) {
      base = fold(char)
      if (base.length !== char.length) base = char
      folded.set(char, base)
    }
    return base
  })

/** Chỉ giữ chữ và số, dùng để so hai tên chương có phải là một không. */
export const titleKey = (text: string): string =>
  text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const CHAPTER_LINE =
  /^(?:(?:chương|chuong|hồi|quyển|tập|phần|tiết|chapter|chap|volume|book)\s*(?:thứ\s+)?(?:\d+|[ivxlc]+\b|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười)|第\s*[\d零〇一二三四五六七八九十百千两]+\s*[章回卷节]|(?:phiên ngoại|ngoại truyện|mở đầu|văn án|lời tựa|lời mở đầu|kết thúc|vĩ thanh|prologue|epilogue)\s*(?:\d*\s*)?(?:[:.\-–—]|$))/iu

/** Dòng ngắn mở đầu bằng "Chương 12", "Hồi 3", "第十章"... */
export const looksLikeChapterTitle = (text: string): boolean => {
  const line = squash(text)
  return line.length > 0 && line.length <= 120 && CHAPTER_LINE.test(line.normalize('NFC'))
}
