/** Nhận ra người được nhắc tới trong câu văn: tên riêng, đại từ và cách gọi như "thiếu niên", "bà lão". */

export type Gender = 'm' | 'f' | ''
export type Age = 'old' | 'child' | ''

export interface Person {
  gender: Gender
  age: Age
  /** Số câu thoại ước tính trong cả truyện. */
  lines: number
  /** Truyện nhiều lần cho thấy rõ là nam hay nữ. */
  sure?: boolean
}

export interface Cast {
  /** Mọi tên riêng hay gặp, kể cả địa danh, để tách tên cho đúng. */
  names: Set<string>
  /** "Bình An" → "Trần Bình An". */
  alias: Map<string, string>
  people: Map<string, Person>
  /** Nhân vật chính do AI chọn; bỏ trống thì tính theo số câu thoại. */
  leads?: string[]
}

export interface Mention {
  kind: 'name' | 'role' | 'pronoun'
  /** Tên hiển thị; với đại từ thì là chính từ đó. */
  name: string
  gender: Gender
  age: Age
  /** Thứ tự từ trong câu. */
  at: number
  end: number
  /** Đứng sau "với", "nhìn", "của"... nên không phải người thực hiện hành động. */
  object: boolean
  /** Được gọi tên trong lời thoại: "Lý Vân, đi thôi!" */
  called: boolean
  /** Kèm cách gọi đứng trước, ví dụ "Anh Dậu". */
  titled?: string
  /** Mở đầu một vế câu. */
  leads: boolean
}

type Kind = 'role' | 'pronoun'
interface Lexeme {
  kind: Kind
  gender: Gender
  age: Age
}

const LEXICON = new Map<string, Lexeme>()
const define = (kind: Kind, gender: Gender, age: Age, words: string) =>
  words.split(',').forEach((word) => LEXICON.set(word.trim(), { kind, gender, age }))

define('pronoun', 'm', '', 'hắn, hắn ta, gã, gã ta, y, anh, anh ta, anh ấy, cậu, cậu ta, cậu ấy, chàng, chàng ta, ông, ông ta, ông ấy')
define('pronoun', 'm', 'old', 'lão, lão ta')
define('pronoun', 'f', '', 'nàng, nàng ta, cô, cô ta, cô ấy, cô nàng, ả, ả ta, bà, bà ta, bà ấy, chị, chị ta, chị ấy')
define('pronoun', '', '', 'nó, tôi')
define('role', 'm', '', `thiếu niên, thanh niên, nam tử, nam nhân, đại hán, hán tử, trung niên, chàng trai, anh chàng, gã đàn ông,
  người đàn ông, công tử, thiếu gia, thư sinh, hòa thượng, đạo sĩ, tiểu nhị, chưởng quầy, chưởng quỹ, hoàng đế, hoàng thượng, thái tử,
  vương gia, thái giám, bố, cha, phụ thân, ông chủ, quản gia, tướng quân, hộ vệ, thị vệ, thầy, thầy giáo, chú, tên lính, lính gác, tài xế, hắc y nhân, người áo đen, thích khách, sư huynh, sư đệ`)
define('role', 'm', 'old', 'lão giả, lão nhân, lão đầu, lão đạo, lão gia, lão gia tử, ông lão, ông cụ, cụ ông, ông nội, ông ngoại')
define('role', 'm', 'child', 'cậu bé, thằng bé, bé trai, tiểu nam hài')
define('role', 'f', '', `thiếu nữ, nữ tử, nữ nhân, cô gái, người phụ nữ, người đàn bà, phụ nhân, mỹ nhân, mỹ phụ, cô nương, tiểu thư, phu nhân,
  mẹ, mẫu thân, bà chủ, hoàng hậu, công chúa, quý phi, nha hoàn, tỳ nữ, cung nữ, cô giáo, sư tỷ, sư muội, dì, thím`)
define('role', 'f', 'old', 'bà lão, bà cụ, cụ bà, lão bà, lão phụ, lão phụ nhân, bà nội, bà ngoại, lão thái thái')
define('role', 'f', 'child', 'cô bé, bé gái, tiểu cô nương, tiểu nữ hài')
define('role', '', '', 'sư phụ, sư tôn, trưởng lão, tông chủ, chưởng môn, môn chủ, gia chủ, bác sĩ, đội trưởng, thư ký, giám đốc, trợ lý, luật sư, phục vụ, cảnh sát')
define('role', '', 'child', 'đứa bé, đứa trẻ, đứa nhỏ, tiểu hài, tiểu hài tử')

type Traits = [Gender, Age]
const table = (rows: [Gender, Age, string][]) =>
  new Map(rows.flatMap(([gender, age, words]) => words.split(',').map((word): [string, Traits] => [word.trim(), [gender, age]])))

/** Đứng ngay sau tên: "Lý cô nương", "Trần sư huynh". */
const AFTER_NAME = table([
  ['f', '', 'cô nương, tiểu thư, phu nhân, sư tỷ, sư muội, tỷ, tỷ tỷ, muội, muội muội, nữ hiệp, tiên tử, công chúa, nương nương, ma ma, đại nương, đại thẩm'],
  ['f', 'old', 'bà bà, nãi nãi'],
  ['m', 'old', 'gia gia'],
  ['m', '', 'công tử, thiếu gia, sư huynh, sư đệ, huynh, đệ, thúc, tiên sinh, thiếu hiệp, tướng quân, đại ca, đại hiệp, ca ca, đệ đệ, thúc thúc, bá bá'],
  ['m', 'old', 'lão gia, lão gia tử, lão đầu'],
  ['', '', 'trưởng lão, tông chủ, chưởng môn, gia chủ, tiền bối, đạo hữu, sư phụ, tổng, thiếu, lão sư'],
])
/** Chức danh trước tên. Tên lạ thì giữ cả chức danh: "Giám đốc Vương". */
const JOBS = new Set(
  'giám đốc, tổng giám đốc, phó giám đốc, thư ký, trợ lý, bác sĩ, luật sư, đội trưởng, trưởng phòng, chủ nhiệm, quản lý, thầy, trưởng lão, tông chủ, chưởng môn, quản gia'.split(', '),
)
/** Sau những từ này là tên nơi chốn, tổ chức chứ không phải người. */
const PLACE_BEFORE = /(?:^|\s)(?:tập đoàn|công ty|trấn|thị trấn|thành phố|thành|núi|sông|hồ|đảo|nước|quán|đường|phố|huyện|quận|tỉnh|làng|thôn|xã|học viện|trường|gia tộc|tông môn|môn phái|khách sạn|bệnh viện|đại lục|vương quốc|đế quốc)$/iu
const PLACE_NAME = /\S+ \S+ (?:Tông|Môn|Phái|Thành|Cốc|Viện|Quốc|Lâu|Tộc|Gia|Điện|Phong|Sơn|Trấn)$/
/** Đứng ngay trước tên: "cô Lan", "lão Hạc". */
const BEFORE_NAME = table([
  ['m', '', 'anh, cậu, chú, chàng, thằng, ông, gã, tên, thiếu niên, thanh niên, công tử, ca ca, đệ đệ, sư huynh, sư đệ, đại ca'],
  ['m', 'old', 'lão, cụ ông, ông lão'],
  ['m', 'child', 'cậu bé, thằng bé'],
  ['f', '', 'cô, chị, bà, nàng, dì, thím, mợ, cô gái, thiếu nữ, tiểu thư, muội muội, tỷ tỷ, sư tỷ, sư muội'],
  ['f', 'old', 'bà lão, bà cụ'],
  ['f', 'child', 'cô bé, bé gái'],
])

/** Từ có thể mở đầu một cách gọi; phần lớn chữ trong truyện bị loại ngay ở bước này. */
const FIRST_WORDS = new Set([...LEXICON.keys(), ...BEFORE_NAME.keys(), ...JOBS].map((phrase) => phrase.split(' ')[0]!))

const set = (words: string) => new Set(words.split(/,\s*/))

const OBJECT_AFTER = set(
  'với, cho, của, nhìn, hướng, cùng, bảo, hỏi, gọi, sang, phía, bị, thấy, nghe, đến, tới, vào, trước, sau, theo, từ, về, kéo, đỡ, ôm, nắm, đánh, giết, và, đối, trừng, liếc, ngắm, chờ, đợi, tìm, gặp, cứu, tay, vai, lưng, áo, môi, tóc, tại, ở',
)
const NOT_NAMES = set(
  'Một, Hai, Ba, Vị, Các, Những, Mấy, Vài, Có, Là, Thấy, Nhìn, Nghe, Khi, Lúc, Nếu, Nhưng, Và, Rồi, Vì, Sau, Trước, Trong, Ngoài, Đây, Đó, Này, Không, Chỉ, Cả, Mọi, Mỗi, Nào, Chương, Quyển, Hồi, Tập, Phần, Thứ, Tháng, Năm, Ngày, Đêm, Sáng, Trưa, Chiều, Tối, Hôm, Trời, Mưa, Gió, Người, Kẻ, Tiếng, Cửa, Đột, Bỗng, Xin, Thôi, Được, Vâng, Dạ, Đúng',
)

const SURNAMES = set(
  'Nguyễn, Trần, Lê, Phạm, Hoàng, Huỳnh, Phan, Vũ, Võ, Đặng, Bùi, Đỗ, Hồ, Ngô, Dương, Lý, Diệp, Tô, Triệu, Tiêu, Lâm, Vương, Trương, Lưu, Chu, Tống, Hàn, Đường, Tần, Tạ, Cố, Bạch, Tào, Quách, Mạc, Ninh, Thẩm, Tiết, Khương, Tôn, Mã, Cao, Đinh, Hà, Liễu, Phương, Sở, Nhiếp, Kỷ, La, Giang, Mạnh, Phó, Phùng, Đàm, Đào, Trịnh, Tưởng, Thạch, Thôi, Hạ, Viên, Lục, Cảnh, Ôn, Dịch, Dư, Nhan, Doãn, Ân, Trang, Lăng, Hứa, Hầu, Lạc, Nhạc, Thái, Ngụy, Bành, Kiều, Kim, Quan, Đoàn, Đoạn, Đồng, Lương, Mộc, Mục, Mộ, Thượng, Âu, Gia, Tư, Từ',
)

/** Từ thường mở đầu câu rồi mới tới tên: "Thấy Lan", "Còn Minh". */
const STARTERS = set(
  'thấy, nghe, nhìn, khi, lúc, nếu, nhưng, và, rồi, vì, sau, trước, trong, ngoài, còn, chỉ, để, với, cho, của, từ, đến, tới, tại, ở, về, theo, bởi, do, mà, thì, là, có, không, chính, ngay, đúng, bỗng, đợi, chờ, may, giờ, nay, hỏi, gọi, nhờ, dù, tuy, trên, dưới, bên, cả, hai, ba',
)

const FEMALE = set('Nguyệt, Tuyết, Hương, Lan, Mai, Hoa, Yến, Oanh, Phượng, Nhi, Dao, Vy, Hồng, Thảo, Trinh, Diễm, Kiều, Mỹ, Nga, Hằng, Loan, Thúy, Uyên, Quyên, Trâm, Tiên, Huyền, Nhu, Uyển, Thiến, Lệ, Cúc, Liên, Hạnh, Nhung, Quỳnh, Hà, Yên, Ngân, Hân')
const MALE = set('Long, Hùng, Cường, Dũng, Thiên, Phong, Hạo, Bá, Sơn, Tuấn, Quân, Đức, Trung, Kiệt, Hổ, Cương, Viêm, Phàm, Trạch, Thần, Kiên, Khải, Thắng, Quốc, Hải, Bách, Hưng, Tùng')

/** Chỉ là gợi ý khi truyện không cho manh mối nào khác. */
export function genderFromName(name: string): Gender {
  const words = name.split(' ')
  if (words.length > 2 && words.includes('Thị')) return 'f'
  if (words.length > 2 && words[1] === 'Văn') return 'm'
  // Đuôi tên Nhật khá chắc: Kyouko là nữ, Yousuke là nam.
  if (words.some((word) => /^[A-Z][a-z]+(?:suke|rou|hiko|ichi)$/.test(word))) return 'm'
  if (words.some((word) => /^[A-Z][a-z]{2,}ko$/.test(word))) return 'f'
  const last = words.at(-1)!
  return FEMALE.has(last) ? 'f' : MALE.has(last) ? 'm' : ''
}

const WORD = /[\p{L}\p{N}]+/gu
const CAPITALIZED = /^\p{Lu}\p{Ll}*$/u

export interface Token {
  text: string
  lower: string
  index: number
  /** Dính liền từ trước, chỉ cách một dấu cách. */
  joined: boolean
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let end = -9
  for (const { 0: word, index } of text.matchAll(WORD)) {
    tokens.push({ text: word, lower: word.toLowerCase(), index, joined: index === end + 1 && text[end] === ' ' })
    end = index + word.length
  }
  return tokens
}

/** Cụm dài nhất bắt đầu từ `from` có trong bảng tra. */
function longest<T>(tokens: Token[], from: number, get: (phrase: string) => T | undefined, lower = true, max = 4) {
  let limit = 1
  while (limit < max && tokens[from + limit]?.joined) limit++
  for (let size = limit; size > 0; size--) {
    const words = tokens.slice(from, from + size)
    const value = get(words.map((word) => (lower ? word.lower : word.text)).join(' '))
    if (value !== undefined) return { value, size }
  }
  return undefined
}

/** Giới tính mà một cách gọi cho thấy: "ông ta" là nam, "chị Lan" là nữ. */
export function genderOfPhrase(phrase: string): Gender {
  const tokens = tokenize(phrase)
  for (let i = 0; i < tokens.length; i++) {
    const found = longest(tokens, i, (words) => LEXICON.get(words)?.gender || BEFORE_NAME.get(words)?.[0] || AFTER_NAME.get(words)?.[0] || undefined)
    if (found) return found.value
  }
  return ''
}

/** "Tô cô nương" và "Tô Thanh Tuyết" cùng họ, nên nhiều khả năng là một người. */
export const sameFamilyTitle = (titled: string, full: string): boolean => {
  const [family, rest] = titled.split(' ', 2)
  return !!rest && rest === rest.toLowerCase() && /^\p{Lu}/u.test(full.split(' ')[1] ?? '') && full.split(' ')[0] === family
}

const labelled = (tokens: Token[], from: number, size: number) => {
  const label = tokens.slice(from, from + size).map((token) => token.lower).join(' ')
  return `${label[0]!.toUpperCase()}${label.slice(1)} ${tokens[from + size]!.text}`
}

export function findMentions(text: string, tokens: Token[], cast: Pick<Cast, 'names' | 'alias'>): Mention[] {
  const mentions: Mention[] = []
  const known = (phrase: string) => (cast.names.has(phrase) ? (cast.alias.get(phrase) ?? phrase) : undefined)

  const nameAt = (from: number) => {
    const token = tokens[from]
    if (!token || !CAPITALIZED.test(token.text)) return
    let found = longest(tokens, from, known, false)
    let end = from + (found?.size ?? 0)
    if (!found) {
      // "Lý cô nương": họ đứng một mình thì cách gọi là một phần của tên.
      if (NOT_NAMES.has(token.text) || !tokens[from + 1]?.joined) return
      const title = longest(tokens, from + 1, (phrase) => AFTER_NAME.get(phrase))
      if (!title || LEXICON.has(token.lower)) return
      end = from + 1 + title.size
      const words = tokens.slice(from + 1, end).map((word) => word.lower)
      return { name: [token.text, ...words].join(' '), end, traits: title.value }
    }
    const title = tokens[end]?.joined ? longest(tokens, end, (phrase) => AFTER_NAME.get(phrase)) : undefined
    if (title) end += title.size
    return { name: found.value, end, traits: title?.value }
  }

  for (let i = 0; i < tokens.length; ) {
    if (!FIRST_WORDS.has(tokens[i]!.lower) && !CAPITALIZED.test(tokens[i]!.text)) {
      i++
      continue
    }
    const start = i
    let named = nameAt(i)
    let before: Traits | undefined
    let place = false
    let titled: string | undefined
    if (!named) {
      const title = longest(tokens, i, (phrase) => BEFORE_NAME.get(phrase))
      const next = title && tokens[i + title.size]
      if (title && next?.joined) {
        named = nameAt(i + title.size)
        // "Lão Mã", "cô Ba": tên lạ thì cả cách gọi là tên.
        if (!named && CAPITALIZED.test(next.text)) named = { name: labelled(tokens, i, title.size), end: i + title.size + 1, traits: undefined }
        before = named && title.value
        if (named) titled = labelled(tokens, i, title.size)
      }
    }
    if (!named) {
      const job = longest(tokens, i, (phrase) => (JOBS.has(phrase) ? phrase : undefined))
      const next = job && tokens[i + job.size]
      if (job && next?.joined && CAPITALIZED.test(next.text)) {
        named = nameAt(i + job.size)
        named ??= { name: labelled(tokens, i, job.size), end: i + job.size + 1, traits: undefined }
      }
    } else if (!before) {
      place = PLACE_NAME.test(named.name) || PLACE_BEFORE.test(text.slice(0, tokens[i]!.index).trimEnd())
    }
    const word = named ? undefined : longest(tokens, i, (phrase) => LEXICON.get(phrase))
    if (!named && !word) {
      i++
      continue
    }
    const end = named ? named.end : i + word!.size
    const last = tokens[end - 1]!
    const [gender, age] = named ? (before ?? named.traits ?? ['', '']) : [word!.value.gender, word!.value.age]
    const phrase = tokens.slice(start, end).map((token) => token.lower).join(' ')
    const previous = tokens[start - 1]
    const nextChar = text.slice(last.index + last.text.length).trimStart()[0] ?? ''
    const previousChar = text.slice(0, tokens[start]!.index).trimEnd().at(-1) ?? ''
    // "chúng tôi", "các cô" là số nhiều, không phải một người nói.
    if (!place && !(word && previous && /^(?:chúng|các|những|bọn|mấy|hai)$/.test(previous.lower))) {
      mentions.push({
        kind: named ? 'name' : word!.value.kind,
        name: named ? named.name : word!.value.kind === 'role' ? phrase[0]!.toUpperCase() + phrase.slice(1) : phrase,
        titled,
        gender,
        age,
        at: start,
        end,
        object: !!previous && OBJECT_AFTER.has(previous.lower) && !/[,.;:!?…”"]/.test(previousChar),
        leads: previousChar === '' || /[,.;:!?…”"]/.test(previousChar),
        called: /[,!?.…]/.test(nextChar) && (previousChar === '' || /[,“"”.!?…\-–—]/.test(previousChar)),
      })
    }
    i = end
  }
  return mentions
}

/** Cụm viết hoa giữa câu gần như chắc chắn là tên riêng; đầu câu thì chưa biết. */
const MIDDLE_NAME = /(?<=(?<![\p{L}\p{N}])\p{Ll}+ |, )\p{Lu}\p{Ll}*(?: \p{Lu}\p{Ll}*){0,3}(?![\p{L}\p{N}])/gu
/** Đầu câu chữ nào cũng viết hoa, nên chỉ nhận khi mở đầu bằng một họ quen thuộc. */
const LEADING_NAME = /(?<=^|[.!?…:“"] ?)\p{Lu}\p{Ll}*(?: \p{Lu}\p{Ll}*){1,3}(?![\p{L}\p{N}])/gu

/** Tên một chữ hay đứng đầu câu ("Minh gật đầu"): là tên nếu hầu như không bao giờ viết thường. */
const LEADING_WORD = /(?<=^|[.!?…”"] |^[-–—] ?| [-–—] )\p{Lu}\p{Ll}+(?= \p{Ll})/gu
const LOWER_WORD = /(?<![\p{L}\p{N}])\p{Ll}{2,}(?![\p{L}\p{N}])/gu

const INTRODUCED = /^[^“"«:]{4,120}: ?[“"«]/u
const LEADING_JOB = /^\p{Lu}\p{Ll}* \p{Ll}+(?![\p{L}\p{N}])/u
const VERBAL = set(
  'vừa, nói, cười, đáp, lại, đang, cuối, lát, bấy, thế, người, xong, đoạn, chợt, nghĩ, lần, càng, mới, cũng, đã, liền, bèn, vẫn, sẽ, gật, lắc, quay, ngẩng, cúi, đứng, ngồi, bước, thở, im, nhíu, nhếch, khẽ, vội, lập, tức, lạnh, quát, hét, bảo, hỏi, gọi, nhìn, ngó, ngơ, trầm, giọng, sắc, ánh, đôi, tiếng, bên, như, thì, là, rồi, sau, nó, đều, chúng, không, trừng, trợn, run, ôm, cầm, giơ, chỉ, nghe, thấy, dừng, ngừng, tiếp, hơi, thật, rất, bỗng, đột',
)

export class NameCounts {
  readonly names = new Map<string, number>()
  readonly leading = new Map<string, number>()
  readonly lower = new Map<string, number>()
  readonly runs = new Map<string, number>()
  /** "Lý trưởng quát:", "Cai lệ thét:": chức danh riêng của từng truyện. */
  readonly jobs = new Map<string, number>()
  #seen = 0
  /** Chữ thường rất nhiều nên chỉ đếm một phần số đoạn văn. */
  readonly stride: number
  constructor(stride: number) {
    this.stride = stride
  }

  read(paragraphs: readonly string[]) {
    countNames(paragraphs, this.names)
    for (const text of paragraphs) {
      for (const [word] of text.matchAll(LEADING_WORD)) this.leading.set(word, (this.leading.get(word) ?? 0) + 1)
      const job = text.endsWith(':') || INTRODUCED.test(text) ? LEADING_JOB.exec(text)?.[0] : undefined
      if (job) this.jobs.set(job, (this.jobs.get(job) ?? 0) + 1)
      for (const [run] of text.matchAll(LEADING_NAME)) {
        const first = run.slice(0, run.indexOf(' '))
        if (!SURNAMES.has(first) && !NOT_NAMES.has(first) && !STARTERS.has(first.toLowerCase()) && !FIRST_WORDS.has(first.toLowerCase())) {
          this.runs.set(run, (this.runs.get(run) ?? 0) + 1)
        }
      }
      if (this.#seen++ % this.stride) continue
      for (const [word] of text.matchAll(LOWER_WORD)) this.lower.set(word, (this.lower.get(word) ?? 0) + 1)
    }
  }

  finish(): Map<string, number> {
    const inJobs = new Map<string, number>()
    for (const [job, count] of this.jobs) {
      const [first, second] = job.split(' ') as [string, string]
      const lower = first.toLowerCase()
      const common = NOT_NAMES.has(first) || STARTERS.has(lower) || FIRST_WORDS.has(lower) || VERBAL.has(lower) || VERBAL.has(second)
      if (count >= 3 && !common && (this.names.get(first) ?? 0) < count) {
        this.names.set(job, count)
        inJobs.set(first, (inJobs.get(first) ?? 0) + count)
      }
    }
    for (const [word, total] of this.leading) {
      const count = total - (inJobs.get(word) ?? 0) // "Lý trưởng" không có nghĩa là có người tên Lý.
      const lower = word.toLowerCase()
      if (count < 3 || FIRST_WORDS.has(lower) || NOT_NAMES.has(word)) continue
      if ((this.lower.get(lower) ?? 0) * this.stride <= count * 0.1) this.names.set(word, (this.names.get(word) ?? 0) + count)
    }
    for (const [run, count] of this.runs) if (count >= 2) this.names.set(run, (this.names.get(run) ?? 0) + count)
    return this.names
  }
}

function countNames(paragraphs: readonly string[], counts: Map<string, number>) {
  for (const text of paragraphs) {
    for (const [name] of text.matchAll(MIDDLE_NAME)) {
      if (!NOT_NAMES.has(name)) counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    for (const [name] of text.matchAll(LEADING_NAME)) {
      if (SURNAMES.has(name.slice(0, name.indexOf(' ')))) counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
}

/** Chọn những cụm đủ hay gặp để coi là tên, và gộp tên gọi tắt vào tên đầy đủ. */
export function chooseNames(counts: Map<string, number>, small: boolean): Pick<Cast, 'names' | 'alias'> {
  const enough = ([name, count]: [string, number]) => count >= (small ? 1 : 2) + (name.includes(' ') ? 0 : 1)
  const chosen = [...counts].filter(enough).sort((a, b) => b[1] - a[1]).slice(0, 4000)
  const names = new Set(chosen.map(([name]) => name))

  const longer = new Map<string, [string, number][]>()
  for (const [name, count] of chosen) {
    const words = name.split(' ')
    for (let from = 1; from < words.length; from++) {
      const short = words.slice(from).join(' ')
      if (names.has(short)) longer.set(short, [...(longer.get(short) ?? []), [name, count]])
    }
  }
  const alias = new Map<string, string>()
  for (const [short, options] of longer) {
    const [first, second] = options // Đã xếp theo số lần gặp.
    if (first![1] * 10 >= counts.get(short)! && (!second || first![1] >= second[1] * 3)) alias.set(short, first![0])
  }
  for (const [short, full] of alias) alias.set(short, alias.get(full) ?? full)
  return { names, alias }
}

const HONORIFIC = /[-\s](?:san|kun|chan|sama|senpai|sensei|dono)$/i
/**
 * AI phân tích chương đôi khi viết tên thiếu hoặc kèm kính ngữ. Chỉ nhận khi khớp đúng một người,
 * vì "Satou" có thể là cả hai anh em.
 */
export function matchName(raw: string, cast: Pick<Cast, 'alias' | 'people'>): string {
  const lower = new Map([...cast.alias, ...[...cast.people.keys()].map((name): [string, string] => [name, name])].map(([from, to]) => [from.toLowerCase(), to]))
  for (const name of [raw, raw.replace(HONORIFIC, '')]) {
    const exact = lower.get(name.toLowerCase())
    if (exact) return exact
    const words = name.toLowerCase().split(' ')
    const found = [...cast.people.keys()].filter((full) => {
      const parts = full.toLowerCase().split(' ')
      return parts.length > words.length && words.every((word) => parts.includes(word))
    })
    if (found.length === 1) return found[0]!
  }
  return raw
}
