import type { Cast } from './people'

/** Viết lại tên nước ngoài bằng âm tiết tiếng Việt, vì giọng Việt đọc "Kazuma" hay "Shouko" thường sai. Chỉ đổi chữ gửi cho giọng đọc, chữ trên trang giữ nguyên. */

const LONG: Record<string, string> = { ā: 'a', ī: 'i', ū: 'u', ē: 'e', ō: 'ou' }
const MORA = /^(ky|gy|sh|sy|ch|cy|ts|ty|ny|hy|by|py|my|ry|jy|[kgsztdnhbpmyrwjfv])?([aiueo])/
const ACUTE: Record<string, string> = { a: 'á', i: 'í', u: 'ú', ê: 'ế', ô: 'ố', ư: 'ứ' }
const VOWEL: Record<string, string> = { a: 'a', i: 'i', u: 'u', e: 'ê', o: 'ô' }
/** Hai nguyên âm liền nhau đọc thành một tiếng. */
const MERGE: Record<string, string> = {
  ai: 'ai', ao: 'ao', au: 'au', oi: 'ôi', ui: 'ui', ei: 'ây', eu: 'êu', iu: 'iu', ou: 'ô', oo: 'ô', uu: 'u', ii: 'i', aa: 'a', ee: 'ê',
}
const SIMPLE = new Set(['a', 'i', 'u', 'ê', 'ô', 'ư'])
const ONSET: Record<string, string> = {
  s: 'x', sh: 's', sy: 's', ch: 'ch', cy: 'ch', ty: 'ch', ts: 'x', f: 'ph', z: 'd', j: 'gi', jy: 'gi', d: 'đ',
}

interface Mora {
  onset: string
  vowel: string
  /** Âm cuối: n, m hoặc âm chặn trước phụ âm đôi. */
  coda: '' | 'n' | 'm' | 'c' | 't' | 'p'
}

function split(word: string): Mora[] | undefined {
  let rest = word.toLowerCase().normalize('NFC').replace(/[āīūēō]/g, (c) => LONG[c]!).replace(/oh(?![aiueoy])/g, 'o')
  const result: Mora[] = []
  while (rest) {
    const last = result.at(-1)
    if (/^['’]/.test(rest) && last?.coda === 'n') {
      rest = rest.slice(1)
      continue
    }
    const match = MORA.exec(rest)
    if (match) {
      result.push({ onset: match[1] ?? '', vowel: match[2]!, coda: '' })
      rest = rest.slice(match[0].length)
      continue
    }
    if (!last || last.coda) return
    const nasal = /^n(?![aiueoy])|^m(?=[bpm])/.exec(rest)
    const double = /^(?:(kk|gg)|(pp)|(tt|ss|dd|tc))/.exec(rest)
    if (nasal) last.coda = /^.[bp]/.test(rest) ? 'm' : 'n'
    else if (double) last.coda = double[1] ? 'c' : double[2] ? 'p' : 't'
    else return
    rest = rest.slice(1)
  }
  return result
}

function join(onset: string, vowel: string, coda: string): string {
  let nucleus = vowel
  let end = coda
  if (coda && 'ctp'.includes(coda)) {
    nucleus = ACUTE[vowel] ?? vowel
    if (coda === 'c' && (vowel === 'i' || vowel === 'ê')) end = 'ch'
  }
  const front = /^[iêe]/.test(vowel)
  if (onset === 'k') return (front ? 'k' : 'c') + nucleus + end
  if (onset === 'g') return (front ? 'gh' : 'g') + nucleus + end
  if (onset === 'gi' && vowel.startsWith('i')) return 'g' + nucleus + end
  return onset + nucleus + end
}

/** "Kazuma" thành "Ca-du-ma". Trả về undefined nếu không phải tên Nhật viết bằng chữ Latin. */
export function romajiToViet(word: string): string | undefined {
  const moras = split(word)
  if (!moras?.length) return
  const out: string[] = []
  for (let i = 0; i < moras.length; i++) {
    const { onset, vowel: raw } = moras[i]!
    let { coda } = moras[i]!
    let vowel = VOWEL[raw]!
    const next = moras[i + 1]
    const merged = next && !next.onset && !coda ? MERGE[raw + next.vowel] : undefined
    // Tiếng Việt không có "ain", "aoc": khi đó để nguyên âm sau đứng riêng.
    if (merged && next && (!next.coda || SIMPLE.has(merged))) {
      vowel = merged
      coda = next.coda
      i++
    }
    if (onset === 'ts' && vowel === 'u') vowel = 'ư'
    if (onset === 'w') {
      const glide: Record<string, string> = { a: 'oa', ai: 'oai', ê: 'uê', i: 'uy' }
      out.push(join('', glide[vowel] ?? vowel, coda))
    } else if (onset === 'y' || /^[kgnhbpmr]y$/.test(onset)) {
      const head = onset === 'y' ? '' : onset[0]!
      if (vowel === 'u' && !coda) out.push(join(head, 'iu', ''))
      else {
        // "Miyamoto": âm i đã có sẵn ở tiếng trước.
        if (head || !out.at(-1)?.endsWith('i')) out.push(join(head, 'i', ''))
        out.push(join('', vowel, coda))
      }
    } else out.push(join(ONSET[onset] ?? onset, vowel, coda))
  }
  const text = out.join('-')
  return text[0]!.toUpperCase() + text.slice(1)
}

const SYLLABLE =
  /^(?:b|ch?|d|gh?|gi|h|kh?|l|m|ngh?|nh?|ph?|qu|r|s|th?|tr|v|x)?(?:a[iouy]?|a(?:ch?|m|ng?|nh|p|t)|eo?|e(?:c|m|ng?|p|t)|i[au]?|i(?:ch|m|n|nh|p|t)|ie(?:u|c|m|ng?|p|t)|o[aei]?|o(?:c|m|ng?|p|t)|oa(?:i|y|c|m|ng?|nh|t)|u[aeiouy]?|u(?:c|m|ng?|p|t)|uo(?:i|u|c|m|ng?|t)|uy(?:a|en|et|nh)|uan|uat|ua(?:ng|y)|y|ye(?:u|n|t|m))$/i
/** Từ tiếng Anh tình cờ tách được như tiếng Nhật; để AI hoặc người đọc lo. */
const ENGLISH = new Set('rose kate mike jane name game time date home one more note nine wine fire hero zero rare same mode code june gene pete dave steve rene bone sage page cafe online anime manga'.split(' '))

/** Chắc chắn là tên Nhật, không lẫn với tên Việt không dấu như "Hoa", "Nam", "Mai". */
export const isRomaji = (word: string) =>
  /^\p{Lu}[a-zāīūēō'’]+$/u.test(word) && !SYLLABLE.test(word) && !ENGLISH.has(word.toLowerCase()) && !!split(word)?.length

/** Cách đọc do người dùng gõ hoặc AI trả về: chỉ gồm chữ, cách nhau bằng dấu cách hoặc gạch ngang. */
export const isReading = (value: unknown): value is string =>
  typeof value === 'string' && /^[\p{L}\p{M}]+(?:[ -][\p{L}\p{M}]+)*$/u.test(value) && value.length <= 80

const HONORIFICS: Record<string, string> = {
  san: 'xan', kun: 'cun', chan: 'chan', sama: 'xa-ma', senpai: 'xem-pai', sempai: 'xem-pai', sensei: 'xen-xây', dono: 'đô-nô', tan: 'tan', shi: 'si',
}
const ALONE = /(?<![\p{L}\p{M}])(senpai|sempai|sensei|sama|kun)(?![\p{L}\p{M}])/giu
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

type Readings = Readonly<Record<string, string>>

const START = /^(?:[^aeiouy]?|[bcfgpk][lr]|[dtw]r|[cgkpstw]h|s[klmnpqtw]|kn|ng|nh|ngh|qu|ts|tw|th[r]|s[tcp]r|[kgnhbpmrcjt]y)(?=[aeiouy])/
const END = /[aeiouy](?:[^aeiouy]?|[cgnpst]h|c[kt]|ff|ft|l[dklt]|ll|mp|n[dgknst]|[kpt]s|r[dklmnst]|s[kst]|tt)$/
/** Giọng đã biết đọc sẵn khi viết hoa. */
const KEEP_CAPS = new Set(['ielts', 'toeic', 'toefl', 'aids'])

/** Chữ in hoa ghép được thành tiếng như KONAMO, khác với chữ viết tắt phải đánh vần như UBND hay HTML. */
function pronounceable(word: string) {
  const plain = word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  return /^[a-z]{4,}$/.test(plain) && !KEEP_CAPS.has(plain) && START.test(plain) && END.test(plain) && !/[^aeiouy]{4}/.test(plain)
}

/** Gặp từ lạ viết hoa toàn bộ, giọng đọc đánh vần từng chữ cái. Viết thường lại thì nó đọc liền thành tiếng. */
function calmCaps(text: string, known: ReadonlySet<string>) {
  return text.replace(/(?<![\p{L}\p{M}\p{N}])\p{Lu}[\p{Lu}\p{M}]+(?![\p{L}\p{M}\p{N}])/gu, (word, at: number) => {
    if (known.has(word)) return word
    const lower = word.toLowerCase()
    if (text[at - 1] === '-' && Object.hasOwn(HONORIFICS, lower)) return lower
    const title = word[0]! + lower.slice(1)
    return known.has(title) || pronounceable(word) ? title : word
  })
}

const wholeName = (name: string) => new RegExp(`(?<![\\p{L}\\p{M}])${escape(name)}(?![\\p{L}\\p{M}])`, 'gu')

export function makePronouncer(cast: Pick<Cast, 'names' | 'people'> | undefined, custom: Readings = {}, fromAi: Readings = {}) {
  const words = new Map<string, string>()
  const phrases: [RegExp, string][] = []
  const add = (readings: Readings, own: boolean) => {
    for (const [name, reading] of Object.entries(readings)) {
      const from = name.split(' ')
      const to = reading.split(' ')
      if (from.length === to.length) from.forEach((word, i) => (own || !words.has(word)) && words.set(word, to[i]!))
      else phrases.push([wholeName(name), reading])
    }
  }
  add(custom, true)
  for (const name of cast?.people.keys() ?? []) {
    for (const word of name.split(' ')) if (!words.has(word) && isRomaji(word)) words.set(word, romajiToViet(word)!)
  }
  const known = new Set([...(cast?.names ?? []), ...(cast?.people.keys() ?? [])].flatMap((name) => name.split(' ')))
  const japanese = [...known].filter(isRomaji).length
  /** Truyện Nhật thì phiên âm cả địa danh và nhân vật phụ gặp trong câu. */
  const everywhere = japanese >= 3 && japanese >= known.size * 0.15
  // Tên tiếng Nhật đã có quy tắc chắc chắn nên AI chỉ lo phần còn lại, như "Alice".
  add(Object.fromEntries(Object.entries(fromAi).filter(([name]) => !(name in custom) && !(everywhere && name.split(' ').every(isRomaji)))), false)
  const changed = everywhere || words.size > 0
  const spelled = new Set([...known, ...words.keys()])

  return (text: string): string => {
    let result = calmCaps(text.normalize('NFC'), spelled)
    for (const [pattern, reading] of phrases) result = result.replace(pattern, () => reading)
    if (!changed) return result
    result = result.replace(/([\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)?)(?:-([a-z]+)(?![\p{L}\p{M}-]))?/gu, (whole, word: string, tail?: string) => {
      const reading = words.get(word) ?? (everywhere && isRomaji(word) ? romajiToViet(word) : undefined)
      const suffix = tail && HONORIFICS[tail]
      if (!reading && !(suffix && everywhere)) return whole
      return (reading ?? word) + (tail ? (suffix ? ` ${suffix}` : `-${tail}`) : '')
    })
    return everywhere ? result.replace(ALONE, (word) => HONORIFICS[word.toLowerCase()]!) : result
  }
}
