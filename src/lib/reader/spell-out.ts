/**
 * Viết số, giờ, ngày và đơn vị thành chữ. Giọng AI trên máy chỉ biết đọc chữ:
 * đo thật thì "Chương 35" nghe thành "trường vời vẹt". Giọng của trình duyệt tự đọc được số nên không cần.
 */

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
const SCALES = ['', ' nghìn', ' triệu', ' tỷ']

/** Đọc ba chữ số. `full` là phải đọc cả hàng trăm bằng không, như trong 2012. */
function triple(value: number, full: boolean): string {
  const [hundred, ten, unit] = [Math.floor(value / 100), Math.floor(value / 10) % 10, value % 10]
  const words: string[] = []
  if (hundred || full) words.push(DIGITS[hundred]!, 'trăm')
  if (ten === 1) words.push('mười')
  else if (ten) words.push(DIGITS[ten]!, 'mươi')
  else if (unit && words.length) words.push('linh')
  if (unit === 1 && ten > 1) words.push('mốt')
  else if (unit === 4 && ten > 1) words.push('tư')
  else if (unit === 5 && ten) words.push('lăm')
  else if (unit) words.push(DIGITS[unit]!)
  return words.join(' ')
}

const oneByOne = (digits: string) => [...digits].map((digit) => DIGITS[Number(digit)]).join(' ')

/** Số nguyên viết liền. Số bắt đầu bằng 0 hoặc quá dài là số điện thoại, mã số: đọc từng chữ số. */
export function numberToViet(digits: string): string {
  if ((digits.length > 1 && digits.startsWith('0')) || digits.length > 12) return oneByOne(digits)
  if (!Number(digits)) return DIGITS[0]!
  const groups: number[] = []
  for (let end = digits.length; end > 0; end -= 3) groups.unshift(Number(digits.slice(Math.max(0, end - 3), end)))
  return groups
    .map((value, i) => (value ? triple(value, i > 0) + SCALES[groups.length - 1 - i]! : ''))
    .filter(Boolean)
    .join(' ')
}

const UNITS: Record<string, string> = {
  'km/h': 'ki lô mét trên giờ', km: 'ki lô mét', cm: 'xen ti mét', mm: 'mi li mét', m: 'mét', m2: 'mét vuông', 'm²': 'mét vuông', m3: 'mét khối', 'm³': 'mét khối',
  kg: 'ki lô gam', g: 'gam', mg: 'mi li gam', ml: 'mi li lít', l: 'lít', '%': 'phần trăm', '°c': 'độ xê', '°': 'độ',
}
const UNIT = new RegExp(`(?<=\\d)\\s?(${Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{N}])`, 'giu')

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 }
const AFTER_NUMBERED = /(?<![\p{L}])((?:chương|phần|hồi|quyển|tập|thế kỷ|thế kỉ|thứ|đệ)\s+)([IVXLC]+)(?![\p{L}])/giu
const fromRoman = (text: string) =>
  [...text].reduce((sum, letter, i, all) => sum + (ROMAN[letter]! < (ROMAN[all[i + 1] ?? ''] ?? 0) ? -ROMAN[letter]! : ROMAN[letter]!), 0)

const say = (digits: string) => numberToViet(String(Number(digits)))

export function spellOut(text: string): string {
  if (!/\d|[IVXLC]/.test(text)) return text
  return text
    .replace(AFTER_NUMBERED, (whole, lead: string, roman: string) => (roman === roman.toUpperCase() ? lead + numberToViet(String(fromRoman(roman))) : whole))
    .replace(UNIT, (_, unit: string) => ` ${UNITS[unit.toLowerCase()]}`)
    // 6h30, 18:05, 7h
    .replace(/(?<![\d.,:/])([01]?\d|2[0-4])(?:\s?(?:h|giờ)\s?|:)([0-5]\d)(?![\d:])/giu, (_, hour: string, minute: string) => `${say(hour)} giờ ${Number(minute) ? say(minute) : ''}`.trim())
    .replace(/(?<![\d.,:/])([01]?\d|2[0-4])\s?h(?![\p{L}\p{N}])/giu, (_, hour: string) => `${say(hour)} giờ`)
    // 12/8/2012 hoặc 12-8-2012; còn 12/8 chỉ là ngày khi có chữ báo trước, nếu không thì là phân số.
    .replace(/(?<![\d/-])(\d{1,2})([/-])(\d{1,2})\2(\d{4})(?![\d/-])/g, (_, day: string, _dash, month: string, year: string) => `${say(day)} tháng ${say(month)} năm ${say(year)}`)
    .replace(/((?:ngày|sáng|trưa|chiều|tối|đêm|hôm|mùng)\s+)(\d{1,2})\/(\d{1,2})(?![\d/])/giu, (_, lead: string, day: string, month: string) => `${lead}${say(day)} tháng ${say(month)}`)
    .replace(/(?<![\d/])(\d+)\/(\d+)(?![\d/])/g, (_, top: string, bottom: string) => `${say(top)} phần ${say(bottom)}`)
    // 1.200.000 là một số; 3,5 là số lẻ; 2-3 là "hai đến ba".
    .replace(/(?<![\d.])\d{1,3}(?:\.\d{3})+(?![\d.]*\d)/g, (number) => number.replaceAll('.', ''))
    .replace(/(\d+)\s?[-–—]\s?(\d+)(?!\d|\s?[-–—]\s?\d)/g, (whole, from: string, to: string, at: number, all: string) => (/[\d]\s?[-–—]\s?$/.test(all.slice(0, at)) ? whole : `${from} đến ${to}`))
    .replace(/(\d+),(\d+)/g, (_, whole: string, part: string) => `${numberToViet(whole)} phẩy ${part.length > 2 || part.startsWith('0') ? oneByOne(part) : numberToViet(part)}`)
    .replace(/(\p{L})?(\d+)(\p{L})?/gu, (_, before = '', digits: string, after = '') => `${before && `${before} `}${numberToViet(digits)}${after && ` ${after}`}`)
}
