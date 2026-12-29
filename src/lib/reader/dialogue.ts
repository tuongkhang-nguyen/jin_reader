import {
  chooseNames, findMentions, genderFromName, NameCounts, sameFamilyTitle, tokenize,
  type Age, type Cast, type Gender, type Mention, type Person, type Token,
} from './people'

/** Đoán lời thoại, người nói và giọng điệu bằng quy tắc. Chạy tại chỗ, không cần mạng. */

export const TONES = [
  'plain', 'excited', 'shout', 'whisper', 'cold', 'sad', 'happy',
  // Bộ quy tắc không đoán được những giọng dưới đây, chỉ AI mới dùng.
  'angry', 'fear', 'tender', 'mocking', 'urgent', 'solemn', 'tired',
] as const
export type Tone = (typeof TONES)[number]

export interface Segment {
  text: string
  /** Bỏ trống là lời kể. Tên bắt đầu bằng `*` là người chưa rõ tên: `*`, `*m`, `*f`. */
  speaker?: string
  /** Lời dẫn ghi rõ tên người nói: “...” Lan trả lời. */
  firm?: boolean
  /** Những người chắc chắn không nói câu này, vì chính câu đó gọi hoặc nhắc tới họ. */
  not?: string[]
  tone: Tone
}

const phrases = (text: string) => new Set(text.split(/,\s*/))

const SPEECH = phrases(
  'nói, hỏi, đáp, trả lời, quát, hét, thét, la, kêu, gọi, thì thầm, thầm thì, thì thào, lẩm bẩm, lầm bầm, mắng, chửi, than, bảo, ra lệnh, giải thích, nhắc, nhắc nhở, khuyên, gầm, rống, gào, thốt, lên tiếng, mở miệng, cất tiếng, cất giọng, đề nghị, phản bác, tiếp lời, ngắt lời, hô, reo, thưa, bẩm, tuyên bố, khẳng định, nhấn mạnh, cằn nhằn, càu nhàu, hừ, phân phó, trầm giọng, cao giọng, truyền âm, thầm nghĩ, nghĩ thầm, lặp lại, chen vào, trêu, giục, an ủi, van xin, cầu xin, tự nhủ',
)
const NOT_BEFORE_SPEECH = phrases('không, chưa, chẳng, lời, câu, giọng, đừng')
const SUBORDINATE = /^\s*(?:(?:cho )?(?:đến|tới) (?:khi|lúc)|thấy|nghe|nhìn thấy|nhìn|(?:trong |giữa |đúng |ngay )?(?:khi|lúc)(?! (?:này|đó|ấy|nãy))|đợi|chờ|sau khi|trước khi|vì|do|nếu|theo)(?![\p{L}\p{N}])/iu

/** Tách câu thành các vế. "Trong lúc Narumi bày thức ăn thì Yukawa bước vào:": người nói nằm ở vế sau chữ "thì". */
const clausesOf = (sentence: string) => sentence.split(SUBORDINATE.test(sentence) ? /(?<=[,;:])\s|\s(?=thì\s)/ : /(?<=[,;:])\s/)

/** Những từ có thể đứng trước chủ ngữ mà không làm đổi nghĩa: "Lúc này Lý Vân...", "Sắc mặt Lý Vân...". */
const LEAD_IN = phrases(
  'lúc, này, bấy, giờ, cuối, cùng, rồi, nhưng, còn, chỉ, có, đột, nhiên, bỗng, một, bên, ngay, đúng, sau, đó, thế, là, vậy, tên, vị, ấy, mà, và, thì, mắt, sắc, mặt, giọng, đến, lượt, cả, chính',
)

/** Xếp theo độ ưu tiên: "cười lạnh" phải ra lạnh lùng chứ không phải vui. */
const TONE_WORDS: [Tone, RegExp][] = [
  ['whisper', /thì thầm|thầm thì|thì thào|nói nhỏ|nhỏ giọng|khe khẽ|khẽ (?:nói|hỏi|đáp|gọi)|lẩm bẩm|lầm bầm|thầm nghĩ|nghĩ thầm|tự nhủ|truyền âm|hạ giọng/i],
  ['shout', /quát|(?<!\p{L})(?:hét|thét|gầm|rống|gào)|la lớn|hô lớn|kêu lên|giận|phẫn nộ|lớn tiếng|lớn giọng|gắt/iu],
  ['cold', /lạnh lùng|lạnh giọng|cười lạnh|lạnh nhạt|lạnh băng|trầm giọng|âm trầm|nghiêm (?:nghị|giọng|mặt)|gằn/i],
  ['sad', /khóc|nức nở|nghẹn|run rẩy|run run|buồn|yếu ớt|thở dài|than(?!h)|rơi lệ|đau đớn|mệt mỏi/i],
  ['happy', /cười|vui|hớn hở|mừng|reo|phấn khích|hào hứng/i],
]

function toneOf(tag: string, said: string): Tone {
  const fromTag = TONE_WORDS.find(([, pattern]) => pattern.test(tag))?.[0]
  return fromTag ?? (/!["”»」』\s]*$/.test(said) ? 'excited' : 'plain')
}

const sentencesOf = (text: string) => text.split(/(?<=[.!?…]["”’»)\]]*)\s+/).filter((part) => /[\p{L}\p{N}]/u.test(part))

/** Thứ tự của từ chỉ hành động nói, hoặc -1. */
function speechVerb(tokens: Token[]): number {
  return tokens.findIndex((token, i) => {
    const next = tokens[i + 1]
    if (!SPEECH.has(token.lower) && !(next?.joined && SPEECH.has(`${token.lower} ${next.lower}`))) return false
    if (/^\p{Lu}/u.test(token.text) && next?.joined && /^\p{Lu}/u.test(next.text)) return false // Tên riêng như "Bảo Ngọc".
    if (token.lower === 'gọi' && next?.lower === 'là') return false
    return !NOT_BEFORE_SPEECH.has(tokens[i - 1]?.lower ?? '')
  })
}

const speaks = (text: string) => speechVerb(tokenize(text)) >= 0

// ---------- Tách lời thoại khỏi lời kể ----------

interface Piece {
  text: string
  said: boolean
}

/** Dấu “ và ” coi như nhau vì nhiều epub gõ lẫn lộn. */
const QUOTED = /[“”„][^“”„]*(?:[“”]|$)|"[^"]*"|^\s*"[^"]*$|«[^»]*(?:»|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)/g
const OPENING_DASH = /^\s*[-–—―]\s*(?=[\p{L}\p{N}“"‘….])/u
/** "- Mới tới thôi. - Minh cười.": lời dẫn không có từ "nói". */
const ACTION_TAG = /^\s*[-–—―]\s*(?:\p{Lu}\p{Ll}*|\p{Ll}+)(?: \p{L}+){0,3}? (?:cười|gật|lắc|thở dài|nhún|vẫy|xua|nhìn|liếc|quay|cau|nhíu|nhếch|bĩu|nháy|ngẩng|cúi|đứng dậy|ngồi xuống|giơ|chỉ tay|khoát|trợn|trừng|mỉm)(?![\p{L}])[^?!]*$/u
const INNER_DASH = /\s[-–—―]\s*(?=\p{L})/gu

/** Chữ trong ngoặc kép có thể chỉ là nhấn mạnh, ví dụ: cái gọi là “thiên tài”. */
function isSaid(quote: string, before: string, after: string): boolean {
  const finished = /[.!?…,~—–-]["”»」』\s]*$/.test(quote)
  const tagged = speaks(sentencesOf(after)[0] ?? '')
  const lead = before.trimEnd()
  if (lead.endsWith(':')) return true
  if (lead && !/[.!?…,”"»]$/.test(lead)) return false
  return finished || !/[\p{L}\p{N}]/u.test(after) || tagged
}

export function splitDialogue(text: string, continued = false): Piece[] {
  const pieces: Piece[] = []
  const add = (part: string, said: boolean) => {
    if (!part) return
    const last = pieces.at(-1)
    // Mẩu chỉ có dấu câu thì nhập vào phần trước, để máy khỏi đọc riêng một dấu chấm.
    if (last && (last.said === said || !/[\p{L}\p{N}]/u.test(part))) last.text += part
    else pieces.push({ text: part, said })
  }

  if (OPENING_DASH.test(text)) {
    const cuts = [...text.matchAll(INNER_DASH)].map((match) => match.index)
    const parts = [0, ...cuts].map((from, i, all) => text.slice(from, all[i + 1] ?? text.length))
    // "- Đi thôi! - Hắn nói. - Mau lên!": phần xen giữa phải có từ chỉ hành động nói.
    const tagged = parts.length > 1 && (speaks(parts[1]!) || (/[.!?…,]\s*$/.test(parts[0]!) && ACTION_TAG.test(parts[1]!)))
    parts.forEach((part, i) => add(part, !tagged || i % 2 === 0))
    return pieces
  }

  let at = 0
  if (continued && /^[^“”]*”/.test(text)) {
    at = text.indexOf('”') + 1
    add(text.slice(0, at), true)
  }
  const rest = text.slice(at)
  const base = at
  for (const { 0: quote, index } of rest.matchAll(QUOTED)) {
    const from = base + index
    if (!isSaid(quote, text.slice(0, from), text.slice(from + quote.length))) continue
    add(text.slice(at, from), false)
    add(quote, true)
    at = from + quote.length
  }
  add(text.slice(at), false)
  return pieces
}

/** Lời thoại dài nhiều đoạn: đoạn đầu mở ngoặc mà chưa đóng. */
const leavesOpen = (text: string) => text.lastIndexOf('“') > text.lastIndexOf('”')

// ---------- Tìm người nói ----------

interface Votes {
  m: number
  f: number
  old: number
  child: number
}

/** Phiếu bầu nam/nữ, già/trẻ, gom dần khi quét cả truyện. */
export type VoteMap = Map<string, Votes>

function vote(votes: VoteMap | undefined, name: string, gender: Gender, age: Age, weight: number) {
  if (!votes) return
  const row = votes.get(name) ?? { m: 0, f: 0, old: 0, child: 0 }
  if (gender) row[gender] += weight
  if (age) row[age] += weight
  votes.set(name, row)
}

interface Line {
  paragraph: number
  /** Người được nhắc tới như người thứ ba, kèm mức chắc chắn. */
  mentioned: Map<string, number>
  /** Cách xưng hô dùng trong lời thoại. */
  terms: Set<string>
  asks: boolean
  addressee: Gender
  /** Người nói của từng mẩu thoại trong đoạn. */
  who: (string | undefined)[]
  /** Người được lời dẫn trong đoạn này ghi rõ tên. */
  named: Set<string>
  addressed: Set<string>
  /** Tên mà câu này hỏi thẳng người nghe: “Anh là Yukawa phải không?” */
  asksName?: string
  /** Người nói tạm đoán theo lượt, dùng để hiểu "hắn", "nàng" ở câu sau. */
  turn: string | undefined
}

const MAX_GAP = 3
/** Người có mặt trong lời kể chừng này đoạn trước cuộc trò chuyện thì có thể tham gia. */
const NEARBY = 4
const MAX_CANDIDATES = 8

/** Điểm dùng để xếp người nói cho cả cuộc trò chuyện. */
const SCORE = {
  unknown: -1.2, // Không ai hợp hơn mức này thì để trống tên.
  silent: -0.6, // Có mặt nhưng chưa thấy nói.
  addressed: -8,
  mentioned: -2.5,
  /** “Hôm nay anh Yukawa cũng đi à?” */
  titled: -5,
  /** “Chào anh!” thì người nói không phải người nam duy nhất ở đó. */
  addressee: -2,
  fullName: -6,
  beat: 4,
  pronounBeat: 3,
  again: -3.5, // Hai đoạn thoại liền nhau hiếm khi của cùng một người.
  againAfterNarration: -1,
  afterQuestion: -0.5,
  takesTurn: 1, // A, B rồi lại A.
  answers: 1, // B vừa hỏi thì A càng dễ là người đáp.
  answersCall: 2.5, // Vừa được gọi tên thì thường là người đáp.
  called: 1, // Câu sau gọi tên ai thì câu này thường của người đó.
  /** Câu đã rõ người nói chỉ góp ít điểm lượt, để không kéo lệch những câu trước nó. */
  knownShare: 0.3,
  notYet: -0.7, // Tới sau mới lên tiếng.
  term: 0.3,
}
const TERMS = phrases(
  'tôi, ta, tớ, tao, ngươi, cậu, mày, huynh, đệ, muội, tỷ, em, anh, chị, cháu, con, ông, bà, cô, chú, bác, ạ, dạ, vâng, thưa, bẩm, thầy, bản tọa, lão phu, tại hạ, trưởng lão, sư phụ, đệ tử, tiền bối, thiếu gia, tiểu thư, đại nhân',
)
function termsIn(tokens: Token[], terms: Set<string>) {
  tokens.forEach((token, i) => {
    const next = tokens[i + 1]
    const pair = next?.joined ? `${token.lower} ${next.lower}` : ''
    if (TERMS.has(pair)) terms.add(pair)
    else if (TERMS.has(token.lower)) terms.add(token.lower)
  })
}
/** Người nghe là nam hay nữ, theo cách người nói gọi họ. "Anh" đi với "em" thì có thể là tự xưng nên bỏ qua. */
const ADDRESS = /(?<![\p{L}])(anh|ông|chú|cậu|cô|chị|bà)(?= (?!ấy|ta(?![\p{L}])|nàng|gái|bé|chàng|\p{Lu})|[^\p{L} ]|$)/giu
const SELF_WORD = /(?<![\p{L}])(?:tôi|cháu|con|tớ)(?![\p{L}])/iu
const ADDRESSING = /(?<![\p{L}])(?:chào|cảm ơn|xin lỗi|mời|thưa|nhờ|(?:à|ừ|vâng|này|còn),?) (?:anh|ông|chú|cậu|cô|chị|bà)(?![\p{L}])/iu
function addressee(text: string): Gender {
  if (/(?<![\p{L}])em(?![\p{L}])/iu.test(text)) return ''
  if (!SELF_WORD.test(text) && !ADDRESSING.test(text) && !/\?["”»」』\s]*$/.test(text)) return ''
  const genders = new Set([...text.matchAll(ADDRESS)].map(([word]) => (/^(?:cô|chị|bà)$/i.test(word) ? 'f' : 'm')))
  return genders.size === 1 ? ([...genders][0] as Gender) : ''
}
/** "Yukawa đây, ...", "Là tôi, Yukawa đây.", "Yukawa nghe." */
const SELF_AFTER = /^\s*(?:đây(?: ạ)?|nghe(?: đây| máy)?(?: ạ)?|xin nghe)\s*(?:[,.!…–—”"»」』-]|$)/iu
/** "Tôi là Yukawa.", "Tôi tên là Yukawa.", "Tên tôi là Yukawa." */
const SELF_BEFORE = /(?:^|[^\p{L}])(?:(?:tôi|tớ|mình|ta|tại hạ|em|cháu) (?:tên )?là|(?:tôi|tớ|mình|ta|tại hạ|em|cháu) tên|tên (?:của )?(?:tôi|tớ|mình|ta|em|cháu) là)\s*$/iu
const SELF_END = /^\s*(?:ạ\s*)?(?:[,.!…”"»」』]|$)/u
/** "Anh là Yukawa phải không?", "Cô có phải là Lan không?": hỏi thẳng người nghe, nên người nghe là người mang tên đó. */
const ASKS_NAME_BEFORE = /(?:^|[^\p{L}\p{N}\s]\s*)(?:(?:xin lỗi|vậy|thế|hay|chắc|có phải|hình như|có lẽ) )?(?:anh|chị|cô|ông|bà|cậu|em|cháu|chú|bác|ngươi|huynh|tỷ|cô nương|công tử) (?:(?:có phải|chính|hẳn|chắc) )?là\s*$/iu
const ASKS_NAME_AFTER = /^[\s,.…]*(?:(?:có )?(?:phải|đúng) (?:không|chứ|chăng)|không|à|hả|ư|sao|nhỉ)(?: (?:ạ|nhỉ|vậy|thế))?\s*\?/iu
const ENTRANCE = /^[^.!?…]*(?:giọng|tiếng)[^.!?…]*(?:vang lên|truyền đến|truyền tới|cất lên|vọng)/iu

export function castDialogue(paragraphs: readonly string[], cast: Cast, votes?: VoteMap): Segment[][] {
  /** Những người vừa được nhắc tới, mới nhất ở cuối. */
  const recent: string[] = []
  const traits = new Map<string, Gender>()
  /** Giới tính có manh mối trong truyện, không tính đoán theo tên. */
  const knownGender = (name: string): Gender => {
    const row = votes?.get(name)
    const lead = row ? row.m - row.f : 0
    return cast.people.get(name)?.gender || (lead > 1 ? 'm' : lead < -1 ? 'f' : '') || traits.get(name) || ''
  }
  /** "Tô cô nương" → "Tô Thanh Tuyết" nếu người này vừa xuất hiện. */
  const identify = (name: string) =>
    recent.findLast((full) => sameFamilyTitle(name, full) || (full.startsWith(`${name} `) && /\p{Lu}\p{Ll}*$/u.test(full))) ?? name

  const touch = (name: string) => {
    const index = recent.indexOf(name)
    if (index >= 0) recent.splice(index, 1)
    recent.push(name)
    if (recent.length > 10) recent.shift()
  }

  /** `answering` là người vừa nói ở đoạn trước, nên ít khả năng nói tiếp ở đoạn này. */
  let answering: string | undefined
  /** "Anh Dậu" và "chị Dậu" là hai người, dù cùng một tên. */
  const nameOf = ({ name, titled, gender }: Mention): string => {
    const known = titled && gender ? knownGender(name) : ''
    return known && known !== gender ? titled! : identify(name)
  }
  const resolve = (mention: Mention, others: Mention[]): string => {
    if (mention.kind !== 'pronoun') return nameOf(mention)
    if (mention.name === 'tôi') return 'Tôi'
    const busy = new Set(others.filter((other) => other.object && other.kind !== 'pronoun').map(nameOf))
    const free = recent.filter((name) => !busy.has(name) && name !== 'Tôi')
    if (!mention.gender) return free.at(-1) ?? '*'
    const guess = (name: string | undefined) => {
      if (name) vote(votes, name, mention.gender, mention.age, 1)
      return name
    }
    const same = free.filter((name) => (knownGender(name) || genderFromName(name)) === mention.gender)
    const unsure = free.filter((name) => !knownGender(name))
    return (
      same.findLast((name) => name !== answering) ??
      same.at(-1) ??
      guess(unsure.findLast((name) => name !== answering) ?? unsure.at(-1)) ??
      `*${mention.gender}`
    )
  }

  let previousSubject: string | undefined
  /** Đoạn văn đầu tiên nhắc tới từng người. */
  const firstSeen = new Map<string, number>()
  let current = 0
  /** Ghi nhớ ai vừa xuất hiện trong lời kể, đồng thời gom manh mối nam nữ. */
  const consume = (text: string) => {
    for (const sentence of sentencesOf(text)) {
      const mentions = findMentions(sentence, tokenize(sentence), cast)
      for (const mention of mentions) if (mention.kind !== 'pronoun') mention.name = nameOf(mention)
      for (const mention of mentions) {
        if (mention.kind === 'pronoun') continue
        if (!firstSeen.has(mention.name)) firstSeen.set(mention.name, current)
        const here = present.get(current)
        if (here) here.add(mention.name)
        else present.set(current, new Set([mention.name]))
        if (mention.gender) traits.set(mention.name, mention.gender)
        vote(votes, mention.name, mention.gender, mention.age, 3)
      }
      const first = mentions[0]
      if (first?.kind === 'pronoun' && first.gender && previousSubject) vote(votes, previousSubject, first.gender, first.age, 2)
      const subject = mentions.find((mention) => mention.kind !== 'pronoun' && !mention.object)
      const second = subject && mentions[mentions.indexOf(subject) + 1]
      if (second?.kind === 'pronoun' && second.leads) vote(votes, subject!.name, second.gender, second.age, 1)
      if (subject) previousSubject = subject.name
      else if (first?.kind !== 'pronoun') previousSubject = undefined
      for (const mention of mentions) if (mention.kind !== 'pronoun' && mention.object) touch(mention.name)
      for (const mention of mentions.toReversed()) if (mention.kind !== 'pronoun' && !mention.object) touch(mention.name)
    }
  }

  /** Người có mặt trong lời kể của từng đoạn. */
  const present = new Map<number, Set<string>>()

  /** Người thực hiện hành động ở câu sát lời thoại. */
  const subjectOf = (text: string, side: 'before' | 'after'): { who?: string; verb: boolean; pronoun?: boolean } => {
    const sentences = sentencesOf(text)
    const sentence = side === 'before' ? sentences.at(-1) : sentences[0]
    if (!sentence) return { verb: false }
    const clauses = clausesOf(sentence).map((clause) => {
      const tokens = tokenize(clause)
      return { clause, tokens, verb: speechVerb(tokens), mentions: findMentions(clause, tokens, cast) }
    })
    const all = clauses.flatMap(({ mentions }) => mentions)
    // "Trong lúc anh tìm cách hỏi thì Yukawa đã lên tiếng:": chữ "hỏi" ở vế phụ không phải lời dẫn.
    const main = clauses.findIndex(({ clause, verb }) => verb >= 0 && !SUBORDINATE.test(clause))
    const at = main >= 0 ? main : clauses.findIndex(({ verb }) => verb >= 0)
    const leading = (index: number) => {
      const { tokens, mentions, verb, clause } = clauses[index]!
      if (SUBORDINATE.test(clause)) return
      const mention = mentions.find((item) => !item.object && (index !== at || item.at < verb))
      return mention && tokens.slice(0, mention.at).every((token) => LEAD_IN.has(token.lower)) ? mention : undefined
    }
    const pick = (mention: Mention | undefined) => mention && resolve(mention, all.filter((other) => other !== mention))
    // Vế không có chủ ngữ riêng thì mượn của vế trước: "Lý Vân ghé tai Trần An, thì thầm".
    for (let index = at >= 0 ? at : clauses.length - 1; index >= 0; index--) {
      const mention = leading(index)
      if (mention) return { who: pick(mention), verb: at >= 0, pronoun: mention.kind === 'pronoun' }
    }
    if (at >= 0) {
      const { verb, mentions } = clauses[at]!
      const direct = mentions.find((mention) => !mention.object && mention.at < verb)
      if (direct) return { who: pick(direct), verb: true }
    }
    const order = at >= 0 ? clauses.slice(0, at).reverse() : clauses
    for (const { clause, mentions } of order) {
      if (SUBORDINATE.test(clause)) continue
      const mention = mentions.find((item) => !item.object)
      if (mention) return { who: pick(mention), verb: at >= 0 }
    }
    // Có người nói nhưng không nhận ra là ai: để trống tên còn hơn gán bừa cho người khác.
    const words = at >= 0 && side === 'after' ? clauses[at]!.verb : 0
    return { who: words > 1 ? '*' : undefined, verb: at >= 0 }
  }

  /** Chỉ nhận dạng chắc chắn nhất: câu dẫn mở đầu bằng tên, rồi tới ngay từ "nói", "hỏi", "trả lời"... */
  const namedIn = (text: string, side: 'before' | 'after'): string | undefined => {
    const sentences = sentencesOf(text)
    const clauses = clausesOf((side === 'before' ? sentences.at(-1) : sentences[0]) ?? '')
    // Vế phụ mở đầu không cho biết ai nói: "Trong lúc anh còn nghĩ thì Yukawa đã lên tiếng:".
    const from = side === 'before' && SUBORDINATE.test(clauses[0]!) ? clauses.findIndex((part) => /^thì\s/.test(part)) : 0
    const clause = clauses[from]?.replace(/^thì\s+/, '')
    if (!clause) return
    const tokens = tokenize(clause)
    const [first, second] = findMentions(clause, tokens, cast)
    const verb = speechVerb(tokens)
    if (first?.kind !== 'name' || first.at !== 0 || verb < first.end || verb > first.end + 2) return
    if (second && second.at < verb) return
    return tokens.slice(first.end, verb).some((token) => /^\p{Lu}/u.test(token.text)) ? undefined : nameOf(first)
  }

  /** Dòng "* * *" ngăn hai cảnh. */
  const breaks = paragraphs.map((text) => !/[\p{L}\p{N}“"]/u.test(text))
  const split: Piece[][] = []
  const tones: Tone[][] = []
  const lines: Line[] = []
  /** Người hành động trong lời kể ngay trước lời thoại: "Lý Vân nhíu mày." rồi xuống dòng. */
  const beats: ({ who?: string; pronoun?: boolean } | undefined)[] = []
  let open = false

  paragraphs.forEach((text, index) => {
    current = index
    if (breaks[index]) recent.length = 0
    const pieces = splitDialogue(text, open)
    split.push(pieces)
    tones.push(pieces.map(() => 'plain'))
    if (!pieces.some((piece) => piece.said)) {
      open = false
      consume(text)
      return
    }
    const wasOpen = open
    previousSubject = undefined
    open = leavesOpen(text)

    const line: Line = { paragraph: index, mentioned: new Map(), terms: new Set(), asks: false, addressee: '', who: [], named: new Set(), addressed: new Set(), turn: undefined }
    const previousLine = lines.at(-1)
    answering = previousLine && previousLine.paragraph >= index - 2 ? previousLine.turn : undefined
    if (index > 0 && paragraphs[index - 1]!.length < 200 && !split[index - 1]!.some((piece) => piece.said)) {
      const text = paragraphs[index - 1]!
      // "Hắn ngừng một lát" ngay sau lời của Lý Vân: "hắn" là Lý Vân, không phải người sắp đáp.
      const talking = answering
      answering = undefined
      const near = subjectOf(text, 'before')
      beats[index - 1] = near.who ? near : subjectOf(text, 'after')
      answering = talking
    }
    const lead = index > 0 && !split[index - 1]!.some((piece) => piece.said) ? paragraphs[index - 1]!.trimEnd() : ''
    pieces.forEach((piece, i) => {
      if (!piece.said) {
        consume(piece.text)
        return
      }
      const tokens = tokenize(piece.text)
      termsIn(tokens, line.terms)
      line.addressee ||= addressee(piece.text)
      line.asks = /\?["”»」』\s]*$/.test(piece.text)
      let self: string | undefined
      for (const mention of findMentions(piece.text, tokens, cast)) {
        if (mention.kind !== 'name') continue
        const name = nameOf(mention)
        const last = tokens[mention.end - 1]!
        const tail = piece.text.slice(last.index + last.text.length)
        const head = piece.text.slice(0, tokens[mention.at]!.index)
        if (SELF_AFTER.test(tail) || (SELF_BEFORE.test(head) && SELF_END.test(tail))) self ??= name
        else if (ASKS_NAME_BEFORE.test(head) && ASKS_NAME_AFTER.test(tail)) {
          line.addressed.add(name)
          line.asksName = name
        } else if (mention.called && !(mention.at === 0 && mention.end === tokens.length && /^\s*\./.test(tail))) line.addressed.add(name) // “Chú Ishigami.” là câu trả lời, không phải lời gọi.
        // Chỉ gọi bằng tên thì có thể là tự xưng: "Uyển Nhi đi được mà."
        else if (mention.titled && mention.gender) line.mentioned.set(name, SCORE.titled)
        else line.mentioned.set(name, mention.end - mention.at > 1 && name.split(' ').length === mention.end - mention.at ? SCORE.fullName : (line.mentioned.get(name) ?? SCORE.mentioned))
      }
      if (self) {
        line.addressed.delete(self)
        line.mentioned.delete(self)
      }
      const before = pieces[i - 1]?.text ?? ''
      const after = pieces[i + 1]?.text ?? ''
      const colon = before.trimEnd().endsWith(':')
      const intro = colon ? subjectOf(before, 'before') : undefined
      const outro = after ? subjectOf(after, 'after') : undefined
      const earlier = line.who.findLast((name) => name)
      let who =
        intro?.who ??
        (outro?.verb ? outro.who : undefined) ??
        self ??
        earlier ??
        (wasOpen && previousLine?.paragraph === index - 1 ? answering : undefined) ??
        (i === 0 && lead.endsWith(':') ? (subjectOf(lead, 'before').who ?? '*') : undefined) ??
        (before && !colon ? subjectOf(before, 'before').who : undefined) ??
        outro?.who
      const ruledOut = who && (line.addressed.has(who) || line.mentioned.get(who) === SCORE.fullName)
      if (ruledOut && !intro?.who && !outro?.verb) who = undefined
      line.who[i] = who
      if (self && self === who) line.named.add(self)
      const named = colon ? namedIn(before, 'before') : after ? namedIn(after, 'after') : undefined
      if (named && named === who) line.named.add(named)
      if (who && !who.startsWith('*')) {
        touch(who)
        if (!firstSeen.has(who)) firstSeen.set(who, index)
      }
      const tag = `${sentencesOf(before).at(-1) ?? ''} ${sentencesOf(after)[0] ?? ''}`
      tones[index]![i] = toneOf(before || after ? tag : lead.endsWith(':') ? (sentencesOf(lead).at(-1) ?? '') : '', piece.text)
    })
    const known = line.who.find((name) => name)
    pieces.forEach((piece, i) => {
      if (piece.said) line.who[i] ??= known
    })
    line.turn = known ?? lines.findLast((item) => item.turn && item.turn !== answering)?.turn
    lines.push(line)
    answering = previousSubject = undefined
  })

  // "“Dừng tay!”" rồi mới tới "Một giọng nữ vang lên. Tô Thanh Tuyết bước vào."
  for (const line of lines) {
    const next = paragraphs[line.paragraph + 1]
    if (line.who.some(Boolean) || !next || split[line.paragraph + 1]!.some((piece) => piece.said)) continue
    const person = findMentions(next, tokenize(next), cast).find((mention) => mention.kind !== 'pronoun' && !mention.object)
    const entrance = ENTRANCE.test(next) || (person?.at === 0 && person.kind === 'name' && firstSeen.get(person.name) === line.paragraph + 1)
    if (person && entrance && !line.addressed.has(person.name)) line.who = line.who.length ? Array.from(line.who, () => person.name) : line.who
  }

  // "“Xin lỗi.” Nishiguchi gọi." / "Người đàn ông quay lại." / "“Anh là Yukawa phải không?”": người đàn ông chính là
  // Yukawa lúc chưa lộ tên, nên câu hỏi là của người vừa gọi chứ không phải của người quay lại.
  lines.forEach((line, i) => {
    const stranger = beats[line.paragraph - 1]?.who
    const caller = lines[i - 1]
    if (!line.asksName || !stranger || !caller || line.paragraph - caller.paragraph > MAX_GAP) return
    if (stranger.startsWith('*') || cast.names.has(stranger)) return
    const asker = caller.who.findLast((name) => name)
    const revealed = firstSeen.get(line.asksName) ?? Infinity
    if (revealed < line.paragraph || asker === stranger || asker === line.asksName) return
    beats[line.paragraph - 1] = asker ? { who: asker } : undefined
    line.mentioned.set(stranger, SCORE.fullName)
  })

  // Những câu không ghi ai nói: xét cả cuộc trò chuyện một lượt rồi chọn cách xếp hợp lý nhất,
  // thay vì đoán từng câu, vì sai một câu là lệch lượt của mọi câu sau.
  const last = (line: Line | undefined) => line?.who.findLast((name) => name)
  let group: Line[] = []
  const settle = () => {
    if (group.some((line) => !last(line))) {
      const cands = candidatesOf(group)
      const chosen = arrange(group, cands)
      group.forEach((line, i) => {
        if (last(line)) return
        split[line.paragraph]!.forEach((piece, k) => {
          if (piece.said) line.who[k] = chosen[i]!
        })
      })
    }
    group = []
  }

  /** Người có thể đang nói, kèm điểm khởi đầu. */
  const candidatesOf = (group: Line[]): Map<string, number> => {
    const cands = new Map<string, number>([['*', SCORE.unknown]])
    const add = (name: string | undefined, score: number) => {
      if (name && !cands.has(name) && cands.size <= MAX_CANDIDATES) cands.set(name, score)
    }
    for (const line of group) add(last(line), 0)
    for (const line of group) add(beats[line.paragraph - 1]?.who, 0)
    // Người nói rồi thì được gọi tên cũng là người trong cuộc; người lạ được gọi tên thì có thể sắp đáp.
    for (const line of group) for (const name of line.addressed) add(name, SCORE.silent)
    const silent = new Set<string>()
    const from = group[0]!.paragraph
    for (let i = group.at(-1)!.paragraph; i >= Math.max(0, from - NEARBY); i--) {
      if (i < from && breaks[i]) break
      for (const name of present.get(i) ?? []) if (cast.people.has(name) && !cands.has(name)) silent.add(name)
    }
    // Nhiều người im lặng như nhau thì không biết chọn ai, để trống tên còn hơn đoán bừa.
    for (const name of silent) add(name, silent.size === 1 ? SCORE.silent : SCORE.unknown - 0.5)
    return cands
  }

  const arrange = (group: Line[], cands: Map<string, number>): string[] => {
    const names = [...cands.keys()]
    /** Mỗi người từng dùng những cách xưng hô nào trong cuộc trò chuyện này. */
    const speech = new Map<string, Set<string>>()
    for (const line of group) {
      const who = last(line)
      if (!who || who === '*') continue
      const own = speech.get(who) ?? new Set()
      for (const term of line.terms) own.add(term)
      speech.set(who, own)
    }
    const fits = (line: Line, name: string) => {
      const own = speech.get(name)
      if (!own || speech.size < 2) return 0
      let score = 0
      for (const term of line.terms) {
        const others = [...speech].some(([other, terms]) => other !== name && terms.has(term))
        if (own.has(term) !== others) score += own.has(term) ? SCORE.term : -SCORE.term
      }
      return Math.max(-0.6, Math.min(0.6, score))
    }
    const firstLine = new Map(names.map((name) => [name, group.findIndex((line) => last(line) === name)]))
    const sexOf = (name: string) => cast.people.get(name)?.gender ?? ''
    const alone = (i: number, name: string) => {
      const line = group[i]!
      const known = last(line)
      if (known) return known === name ? 0 : -Infinity
      let score = cands.get(name)!
      if (name === '*') return score
      if (line.addressed.has(name)) score += SCORE.addressed
      score += line.mentioned.get(name) ?? 0
      if (line.addressee && sexOf(name) === line.addressee && names.filter((other) => sexOf(other) === line.addressee).length === 1) score += SCORE.addressee
      if (firstLine.get(name)! > i) score += SCORE.notYet
      const beat = beats[line.paragraph - 1]
      if (beat?.who === name) score += beat.pronoun ? SCORE.pronounBeat : SCORE.beat
      if (group[i - 1]?.addressed.has(name) && last(group[i - 1]) !== name) score += SCORE.answersCall
      if (group[i + 1]?.addressed.has(name)) score += SCORE.called
      return score + fits(line, name)
    }
    const introduced = (paragraph: number) => {
      const first = split[paragraph]![0]!
      return !first.said && first.text.trimEnd().endsWith(':')
    }
    const step = (i: number, before: string, previous: string, name: string) => {
      if (name === '*') return 0
      if (name === previous) {
        // Đoạn sau mở đầu bằng lời dẫn ("... thì Yukawa đã lên tiếng:") thì cũng như có một đoạn kể xen giữa.
        const { paragraph } = group[i]!
        const close = paragraph === group[i - 1]!.paragraph + 1 && !introduced(paragraph)
        return (close ? SCORE.again : SCORE.againAfterNarration) + (group[i - 1]!.asks ? SCORE.afterQuestion : 0)
      }
      const share = last(group[i]) ? SCORE.knownShare : 1
      return name === before ? share * (SCORE.takesTurn + (group[i - 1]!.asks ? SCORE.answers : 0)) : 0
    }
    // Quy hoạch động theo hai người nói gần nhất.
    const size = names.length
    let best = new Array<number>(size * size).fill(-Infinity)
    const trail: Int16Array[] = []
    names.forEach((name, k) => (best[k] = alone(0, name))) // Chưa có ai trước đó: để ô 0.
    for (let i = 1; i < group.length; i++) {
      const next = new Array<number>(size * size).fill(-Infinity)
      const from = new Int16Array(size * size).fill(-1)
      const own = names.map((name) => alone(i, name))
      for (let b = 0; b < size; b++) for (let p = 0; p < size; p++) {
        const base = best[b * size + p]!
        if (base === -Infinity) continue
        for (let k = 0; k < size; k++) {
          if (own[k] === -Infinity) continue
          const score = base + own[k]! + step(i, i > 1 ? names[b]! : '', names[p]!, names[k]!)
          if (score > next[p * size + k]!) {
            next[p * size + k] = score
            from[p * size + k] = b
          }
        }
      }
      best = next
      trail.push(from)
    }
    let at = best.indexOf(Math.max(...best))
    const result = [names[at % size]!]
    for (let i = trail.length - 1; i >= 0; i--) {
      const p = Math.floor(at / size)
      at = trail[i]![at]! * size + p
      result.unshift(names[p]!)
    }
    return result
  }
  for (const line of lines) {
    const before = group.at(-1)
    if (before && (line.paragraph - before.paragraph > MAX_GAP || breaks.slice(before.paragraph, line.paragraph).some(Boolean))) settle()
    group.push(line)
  }
  settle()

  const byParagraph = new Map(lines.map((line) => [line.paragraph, line]))
  return split.map((pieces, index) =>
    pieces.map((piece, i) => {
      const line = byParagraph.get(index)
      const speaker = piece.said ? (line?.who[i] ?? '*') : undefined
      // Một đoạn chỉ có một người được ghi tên thì mọi lời thoại của người đó trong đoạn đều chắc.
      const firm = !!speaker && line!.named.size === 1 && line!.named.has(speaker)
      const not = piece.said ? [...line!.addressed, ...[...line!.mentioned].flatMap(([name, score]) => (score === SCORE.fullName ? [name] : []))] : []
      return { text: piece.text, speaker, tone: tones[index]![i]!, ...(firm ? { firm } : {}), ...(not.length ? { not } : {}) }
    }),
  )
}

// ---------- Lập danh sách nhân vật ----------

/** Quét hai lượt: lượt đầu tìm tên riêng, lượt sau đếm lời thoại và đoán nam nữ. */
export class CastBuilder {
  #counts: NameCounts
  #votes: VoteMap = new Map()
  #lines = new Map<string, number>()
  #draft: Cast | undefined

  constructor(stride = 1) {
    this.#counts = new NameCounts(stride)
  }

  readNames(paragraphs: readonly string[]) {
    this.#counts.read(paragraphs)
  }

  readDialogue(paragraphs: readonly string[], small = false) {
    this.#draft ??= { ...chooseNames(this.#counts.finish(), small), people: new Map() }
    for (const segments of castDialogue(paragraphs, this.#draft, this.#votes)) {
      for (const { speaker } of segments) {
        if (speaker && !speaker.startsWith('*')) this.#lines.set(speaker, (this.#lines.get(speaker) ?? 0) + 1)
      }
    }
  }

  finish(): Cast {
    const people = new Map<string, Person>()
    for (const [name, lines] of [...this.#lines].sort((a, b) => b[1] - a[1])) {
      const votes = this.#votes.get(name) ?? { m: 0, f: 0, old: 0, child: 0 }
      const guess = genderFromName(name)
      const m = votes.m + (guess === 'm' ? 1.5 : 0)
      const f = votes.f + (guess === 'f' ? 1.5 : 0)
      const total = m + f
      const gender: Gender = total && Math.max(m, f) / total >= 0.6 ? (m > f ? 'm' : 'f') : ''
      const age: Age = votes.old > total * 0.4 ? 'old' : votes.child > total * 0.4 ? 'child' : ''
      const sure = !!gender && total >= 4 && Math.max(m, f) / total >= 0.8
      people.set(name, { gender, age, lines, ...(sure ? { sure } : {}) })
    }
    const { names, alias } = this.#draft ?? { names: new Set<string>(), alias: new Map<string, string>() }
    return { names, alias, people }
  }
}

/** Danh sách tạm từ vài chương, để nghe được ngay trong lúc quét cả truyện. */
export function quickCast(chapters: readonly string[][]): Cast {
  const builder = new CastBuilder()
  chapters.forEach((paragraphs) => builder.readNames(paragraphs))
  chapters.forEach((paragraphs) => builder.readDialogue(paragraphs, true))
  return builder.finish()
}
