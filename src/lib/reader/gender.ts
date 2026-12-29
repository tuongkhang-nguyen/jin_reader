import { genderOfPhrase, type Person } from './people'
import { STYLES, type StyleId } from './voice-plan'

/** Điểm nam và nữ tích lũy cho một nhân vật. */
export interface Ballot {
  m: number
  f: number
}

/** Ý kiến của AI về một nhân vật. */
export interface Opinion {
  style: StyleId
  /** Có từ trong truyện chứng minh, ví dụ "ông ta", chứ không phải đoán. */
  sure: boolean
}

const PROVEN = 3
/** Cách biệt tối thiểu để đổi nam thành nữ hoặc ngược lại. */
const MARGIN = 2
/** Bằng chứng dài hơn mức này thường nhắc tới cả người khác. */
const MAX_PROOF_WORDS = 6

/** Đối chiếu bằng chứng AI đưa ra với chữ trong truyện. Bằng chứng trái với kiểu giọng thì tin bằng chứng. */
export function weigh(style: StyleId, proof: unknown, text: string): Opinion {
  // "Trẻ con" dùng chung cho bé trai và bé gái.
  if (style === 'child' || typeof proof !== 'string') return { style, sure: false }
  const phrase = proof.normalize('NFC').trim()
  const real = phrase && phrase.split(/\s+/).length <= MAX_PROOF_WORDS && text.toLowerCase().includes(phrase.toLowerCase())
  const gender = real ? genderOfPhrase(phrase) : ''
  if (!gender) return { style, sure: false }
  if (gender === STYLES[style].gender) return { style, sure: true }
  return { style: gender === 'm' ? 'man' : 'woman', sure: true }
}

/** Đoán suông chỉ được tính một lần, dù bao nhiêu chương cùng đoán như vậy. */
export function cast(ballot: Ballot | undefined, { style, sure }: Opinion): Ballot {
  const next = { m: ballot?.m ?? 0, f: ballot?.f ?? 0 }
  const { gender } = STYLES[style]
  if (style === 'child' || !gender) return next
  next[gender] = sure ? next[gender] + PROVEN : Math.max(next[gender], 1)
  return next
}

type Known = Pick<Person, 'gender' | 'age' | 'sure'> | undefined

/** Điểm của AI cộng với những gì bộ quy tắc đếm được trong cả truyện. */
function lead(ballot: Ballot | undefined, person: Known): number {
  const own = person?.gender ? (person.sure ? PROVEN : 1) * (person.gender === 'm' ? 1 : -1) : 0
  return (ballot?.m ?? 0) - (ballot?.f ?? 0) + own
}

export const isSettled = (ballot: Ballot | undefined, person: Known) => Math.abs(lead(ballot, person)) >= MARGIN

/** Kiểu giọng sau khi có thêm ý kiến. Chỉ đổi khi bằng chứng nghiêng hẳn về giới tính kia. */
export function settle(current: StyleId | undefined, opinion: Opinion, ballot: Ballot, person: Known): StyleId {
  const now = current ?? opinion.style
  if (now === 'child') return now
  const score = lead(ballot, person)
  const gender = score >= MARGIN ? 'm' : score <= -MARGIN ? 'f' : STYLES[now].gender
  if (STYLES[now].gender === gender) return now
  if (opinion.style !== 'child' && STYLES[opinion.style].gender === gender) return opinion.style
  const old = person?.age === 'old'
  return gender === 'm' ? (old ? 'oldMan' : 'man') : old ? 'oldWoman' : 'woman'
}
