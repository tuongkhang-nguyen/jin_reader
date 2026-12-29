import { expect, it } from 'vitest'
import { joinBroken, speakable, splitSentences } from '../../src/lib/reader/speaker'

it('câu chỉ có dấu thì không đưa cho giọng đọc', () => {
  for (const text of ['“……”', '…', '!?', '***', '「……」', '“—”']) expect(speakable(text)).toBe('')
})

it('bỏ dấu ở đầu câu vì giọng đa ngôn ngữ im rất lâu ở đó', () => {
  expect(speakable('“... Vâng.”')).toBe('“Vâng.”')
  expect(speakable('……Em không biết')).toBe('Em không biết')
  expect(speakable('– Anh về rồi à?')).toBe('Anh về rồi à?')
})

it('ba chấm giữa câu thành chỗ ngắt ngắn, cuối câu giữ nguyên', () => {
  expect(speakable('Em... em xin lỗi……')).toBe('Em, em xin lỗi…')
})

it('câu bình thường và số thập phân không đổi', () => {
  for (const text of ['“Trời sắp mưa rồi.”', 'Cao 1.5 mét, nặng 40-50 cân.']) expect(speakable(text)).toBe(text)
})

it('gộp câu ngập ngừng thành một lượt đọc, không gộp sang câu khác hay người khác', () => {
  const texts = (text: string) => joinBroken(splitSentences(text, 0)).map((item) => item.text)
  expect(texts('“... Vâng.”')).toEqual(['“... Vâng.”'])
  expect(texts('Em... em không... biết. Thôi vậy.')).toEqual(['Em... em không... biết.', 'Thôi vậy.'])
  expect(texts('Anh ấy đi rồi... Trời lại mưa.')).toEqual(['Anh ấy đi rồi...', 'Trời lại mưa.'])
  const [a, b] = splitSentences('Em... em xin lỗi.', 0)
  expect(joinBroken([{ ...a!, speaker: 'Lan' }, { ...b!, speaker: 'Hùng' }])).toHaveLength(2)
  expect(joinBroken([a!, b!])[0]).toMatchObject({ start: 0, end: b!.end })
})

it('câu liền nhau của một người trong cùng đoạn thì đọc một lượt', () => {
  const speech = splitSentences('“Có, nhưng chủ yếu chỉ là dẫn đường thôi. Thực ra vụ án đó cũng đơn giản.”', 0)
    .map((sentence, i) => ({ ...sentence, arc: i ? -1 : 1, speaker: 'Fujinaka', tone: 'plain' as const }))
  expect(joinBroken(speech)).toMatchObject([{ start: 0, end: speech[1]!.end, arc: 0, speaker: 'Fujinaka' }])
  // Đổi cảm xúc, AI muốn ngắt lâu, hoặc sang đoạn mới thì vẫn tách.
  expect(joinBroken([speech[0]!, { ...speech[1]!, tone: 'angry' }])).toHaveLength(2)
  expect(joinBroken([speech[0]!, { ...speech[1]!, pause: 3 }])).toHaveLength(2)
  expect(joinBroken([{ ...speech[0]!, arc: 0 }, { ...speech[1]!, arc: 0 }])).toHaveLength(2)
})
