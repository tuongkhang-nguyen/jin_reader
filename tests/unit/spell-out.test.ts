import { expect, it } from 'vitest'
import { numberToViet, spellOut } from '../../src/lib/reader/spell-out'

it('đọc số nguyên theo tiếng Việt', () => {
  const cases: Record<string, string> = {
    0: 'không', 5: 'năm', 10: 'mười', 11: 'mười một', 15: 'mười lăm', 21: 'hai mươi mốt', 24: 'hai mươi tư', 35: 'ba mươi lăm', 40: 'bốn mươi',
    100: 'một trăm', 105: 'một trăm linh năm', 115: 'một trăm mười lăm', 1000: 'một nghìn', 1005: 'một nghìn không trăm linh năm',
    2012: 'hai nghìn không trăm mười hai', 1200000: 'một triệu hai trăm nghìn', 3000000000: 'ba tỷ',
  }
  for (const [digits, words] of Object.entries(cases)) expect(numberToViet(digits), digits).toBe(words)
  expect(numberToViet('0912')).toBe('không chín một hai')
})

it.each([
  ['Chương 35', 'Chương ba mươi lăm'],
  ['CHƯƠNG XIV', 'CHƯƠNG mười bốn'],
  ['Thế kỷ XX', 'Thế kỷ hai mươi'],
  ['Khoảng 6h30 sáng.', 'Khoảng sáu giờ ba mươi sáng.'],
  ['Lúc 18:05.', 'Lúc mười tám giờ năm.'],
  ['Đúng 7h, họ tới.', 'Đúng bảy giờ, họ tới.'],
  ['ngày 12/8', 'ngày mười hai tháng tám'],
  ['12/8/2012', 'mười hai tháng tám năm hai nghìn không trăm mười hai'],
  ['1/3 số người', 'một phần ba số người'],
  ['1.200 yên', 'một nghìn hai trăm yên'],
  ['cao 1,75 m', 'cao một phẩy bảy mươi lăm mét'],
  ['80%', 'tám mươi phần trăm'],
  ['60km/h', 'sáu mươi ki lô mét trên giờ'],
  ['2-3 người', 'hai đến ba người'],
  ['khổ A4', 'khổ A bốn'],
  ['Có 25.', 'Có hai mươi lăm.'],
  ['Không có số nào, chỉ có Vân và Ly.', 'Không có số nào, chỉ có Vân và Ly.'],
])('%s', (text, expected) => expect(spellOut(text)).toBe(expected))

it('không để sót chữ số nào', () => {
  for (const text of ['090-1234-5678', '2012-08-12', '1.2.3', '24/7', '3x4', '№5', '10h', '1,234,567']) expect(spellOut(text), text).not.toMatch(/\d/)
})
