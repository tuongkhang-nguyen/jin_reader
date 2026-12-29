import { countChars, foldSameLength } from '../epub/text'

export interface SearchHit {
  chapter: number
  /** Vị trí và độ dài tính theo ký tự nhìn thấy được, giống vị trí đọc. */
  start: number
  end: number
  before: string
  match: string
  after: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' }

/** Lấy chữ từ HTML đã làm sạch mà không cần DOM, để chạy được trong worker. */
export const htmlToText = (html: string): string =>
  html
    .replace(/<\/?(?:p|div|h[1-6]|li|blockquote|section|article|tr|td|th|br|hr|figure|figcaption|pre|dt|dd)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/[^\S\n]+/g, ' ')

const hasMarks = (text: string) => foldSameLength(text) !== text.toLowerCase()

/** Gõ không dấu thì tìm không dấu; gõ có dấu thì phải khớp đúng dấu. */
export function createMatcher(query: string): (text: string, chapter: number, limit: number) => SearchHit[] {
  const clean = query.normalize('NFC').replace(/\s+/g, ' ').trim()
  const normalize = hasMarks(clean) ? (text: string) => text.toLowerCase() : foldSameLength
  const needle = normalize(clean)

  return (text, chapter, limit) => {
    const hits: SearchHit[] = []
    if (!needle) return hits
    let haystack = normalize(text)
    if (haystack.length !== text.length) haystack = foldSameLength(text) // Vài ký tự hiếm đổi độ dài khi viết thường.
    let counted = 0
    let countedTo = 0
    for (let at = haystack.indexOf(needle); at >= 0 && hits.length < limit; at = haystack.indexOf(needle, at + needle.length)) {
      const stop = at + needle.length
      counted += countChars(text.slice(countedTo, at))
      countedTo = at
      const match = text.slice(at, stop)
      const before = text.slice(Math.max(0, at - 50), at).split('\n').at(-1)!
      const after = text.slice(stop, stop + 80).split('\n')[0]!
      hits.push({ chapter, start: counted, end: counted + countChars(match), before: before.trimStart(), match, after: after.trimEnd() })
    }
    return hits
  }
}

/** Các đoạn văn của một chương, dùng cho việc quét nhân vật trong worker. */
export const textParagraphs = (html: string): string[] =>
  htmlToText(html).split('\n').map((line) => line.trim()).filter(Boolean)
