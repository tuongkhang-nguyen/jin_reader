import { expect, it } from 'vitest'
import { cast, isSettled, settle, weigh, type Ballot, type Opinion } from '../../src/lib/reader/gender'
import { castDialogue, quickCast } from '../../src/lib/reader/dialogue'
import { applyDirections, buildPrompt } from '../../src/lib/reader/script'
import { genderOfPhrase } from '../../src/lib/reader/people'
import type { StyleId } from '../../src/lib/reader/voice-plan'

const TEXT = 'Chừng như ông ta không hề nghĩ đến việc đó. Kusanagi nhìn cô ấy.'
/** Lần lượt nghe từng ý kiến, trả về kiểu giọng sau mỗi lần. */
function run(opinions: Opinion[], person?: Parameters<typeof settle>[3]) {
  let ballot: Ballot | undefined
  let style: StyleId | undefined
  return opinions.map((opinion) => {
    ballot = cast(ballot, opinion)
    return (style = settle(style, opinion, ballot, person))
  })
}
const guess = (style: StyleId): Opinion => ({ style, sure: false })
const proven = (style: StyleId): Opinion => ({ style, sure: true })

it('nhận nam nữ qua cách gọi', () => {
  expect(['ông ta', 'Chị Lan', 'cô ấy', 'Tanaka tiên sinh', 'Fujinaka', '', 'cảnh sát'].map(genderOfPhrase)).toEqual(['m', 'f', 'f', 'm', '', '', ''])
})

it('bằng chứng phải có thật trong truyện; trái với kiểu giọng thì tin bằng chứng', () => {
  expect(weigh('deep', 'ông ta', TEXT)).toEqual(proven('deep'))
  expect(weigh('low', 'Ông ta', TEXT)).toEqual(proven('man'))
  for (const proof of ['bà ta', '', undefined, 3, 'không hề', TEXT]) expect(weigh('low', proof, TEXT)).toEqual(guess('low'))
  expect(weigh('child', 'ông ta', TEXT)).toEqual(guess('child'))
})

it('đoán nhầm lúc đầu thì chương có bằng chứng sửa lại được, rồi giữ nguyên', () => {
  expect(run([guess('low'), proven('deep'), guess('low'), guess('woman'), proven('man')])).toEqual(['low', 'deep', 'deep', 'deep', 'deep'])
})

it('đoán suông bao nhiêu lần cũng không làm nhân vật đổi giọng qua lại', () => {
  expect(run([guess('man'), guess('woman'), guess('woman'), guess('woman')])).toEqual(['man', 'man', 'man', 'man'])
  // Đã có bằng chứng thì một bằng chứng ngược lại vẫn chưa đủ.
  expect(run([proven('man'), proven('woman'), proven('girl')])).toEqual(['man', 'man', 'girl'])
})

it('truyện cho thấy rõ là nam thì AI đoán suông không thắng được', () => {
  const man = { gender: 'm', age: '', sure: true } as const
  expect(run([guess('low')], man)).toEqual(['man'])
  expect(run([guess('low')], { ...man, age: 'old' })).toEqual(['oldMan'])
  expect(isSettled(undefined, man)).toBe(true)
  expect(isSettled({ m: 1, f: 0 }, undefined)).toBe(false)
})

it('lời dẫn ghi rõ tên thì chắc chắn, AI không đổi được người nói', () => {
  const scene = [
    'Kusanagi và Utsumi Kaoru tới gặp ông Fujinaka. Ông Fujinaka mời Kusanagi ngồi, Utsumi Kaoru đứng cạnh Kusanagi.',
    '“Chuyện gì vậy?”',
    '“Địa điểm.” Fujinaka trả lời ngay tắp lự. “Xác của nạn nhân được tìm thấy trên đường.”',
    'Utsumi Kaoru hỏi: “Ở đâu ạ?”',
    '“Vâng.” Utsumi Kaoru nghe Fujinaka nói.',
  ]
  const people = quickCast([scene])
  expect(people.people.get('Fujinaka')).toMatchObject({ gender: 'm' })
  const said = castDialogue(scene, people).flat().filter((item) => item.speaker)
  expect(said.map(({ speaker, firm }) => [speaker, !!firm]).slice(1, 4)).toEqual([['Fujinaka', true], ['Fujinaka', true], ['Utsumi Kaoru', true]])
  expect([said[0]!.firm, said[4]!.firm]).toEqual([undefined, undefined])

  const sentence = { text: '“Địa điểm.”', start: 0, end: 9, speaker: 'Fujinaka', firm: true }
  expect(buildPrompt('X', [sentence], [], [])).toContain('1|Fujinaka (chắc chắn)|“Địa điểm.”')
  const wrong = { start: 0, end: 9, speaker: 'Utsumi Kaoru', tone: 'cold' as const, level: 2, lift: 0, pace: 0, pause: 0 }
  expect(applyDirections([sentence], [wrong])[0]).toMatchObject({ speaker: 'Fujinaka', tone: 'cold' })
})
