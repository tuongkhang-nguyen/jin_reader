import type { Sentence } from './speaker'

/** Gói miễn phí tính theo số lần gọi chứ không theo độ dài, nên mỗi lần gọi gom càng nhiều chương càng tốt. */
export interface Limit {
  chars: number
  /** Số lượt thoại AI phải trả lời; nhiều quá thì câu trả lời bị cắt cụt. */
  asked: number
}
export const BIG: Limit = { chars: 30_000, asked: 300 }
/** Model nhỏ dễ lẫn khi đoạn quá dài, mà lại có nhiều lượt. */
export const SMALL: Limit = { chars: 12_000, asked: 150 }

export interface ChapterText {
  chapter: number
  sentences: readonly Sentence[]
}

/** Một phần của một chương. */
export interface Piece {
  chapter: number
  sentences: Sentence[]
  /** Phần cuối của chương: xong phần này là xong chương. */
  last: boolean
}

export const isAsked = (sentence: Sentence) => !!sentence.speaker && !sentence.firm
const charsOf = (sentences: readonly Sentence[]) => sentences.reduce((sum, { text }) => sum + text.length, 0)
const quotesOf = (sentences: readonly Sentence[]) => new Set(sentences.filter(isAsked).map(({ quote, start }) => quote ?? start)).size
export const pieceChars = (pieces: readonly Piece[]) => pieces.reduce((sum, { sentences }) => sum + charsOf(sentences), 0)

/** Chia một chương thành các phần vừa sức, không cắt giữa một lượt thoại. Tên chương không cần gửi. */
export function splitChapter({ chapter, sentences }: ChapterText, limit: Limit): Piece[] {
  const parts: Sentence[][] = []
  let part: Sentence[] = []
  let chars = 0
  let asked = 0
  let quote: number | undefined
  for (const sentence of sentences) {
    if (sentence.end === sentence.start) continue
    const sameQuote = sentence.quote !== undefined && sentence.quote === quote
    if (part.length && !sameQuote && (asked >= limit.asked || chars + sentence.text.length > limit.chars)) {
      parts.push(part)
      part = []
      chars = asked = 0
    }
    if (isAsked(sentence) && !sameQuote) asked++
    quote = sentence.quote
    part.push(sentence)
    chars += sentence.text.length
  }
  if (part.length) parts.push(part)
  return parts.map((sentences, i) => ({ chapter, sentences, last: i === parts.length - 1 }))
}

/** Lô đầu tiên: gom các chương liền nhau tới khi đầy. */
export function nextBatch(chapters: readonly ChapterText[], limit: Limit): Piece[] {
  const batch: Piece[] = []
  let chars = 0
  let asked = 0
  for (const piece of chapters.flatMap((chapter) => splitChapter(chapter, limit))) {
    const [moreChars, moreAsked] = [charsOf(piece.sentences), quotesOf(piece.sentences)]
    if (batch.length && (chars + moreChars > limit.chars || asked + moreAsked > limit.asked)) break
    batch.push(piece)
    chars += moreChars
    asked += moreAsked
  }
  return batch
}

/** Chia đôi một lô bị từ chối hoặc trả lời hỏng, để phần lành vẫn dùng được. */
export function halve(pieces: readonly Piece[]): [Piece[], Piece[]] | undefined {
  if (pieces.length > 1) {
    const middle = Math.ceil(pieces.length / 2)
    return [pieces.slice(0, middle), pieces.slice(middle)]
  }
  const [only] = pieces
  if (!only || only.sentences.length < 2) return
  const parts = splitChapter(only, { chars: Math.ceil(charsOf(only.sentences) / 2), asked: Infinity })
  if (parts.length < 2) return
  const middle = Math.ceil(parts.length / 2)
  const pair = [parts.slice(0, middle), parts.slice(middle)].map((group, i): Piece[] => [
    { chapter: only.chapter, sentences: group.flatMap(({ sentences }) => sentences), last: only.last && i === 1 },
  ])
  return [pair[0]!, pair[1]!]
}
