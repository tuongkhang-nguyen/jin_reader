import { expect, it } from 'vitest'
import { matchName, type Cast, type Gender, type Person } from '../../src/lib/reader/people'
import { addSamples, buildRosterPrompt, makeCandidates, mergeCast, parseRoster, resolveName } from '../../src/lib/reader/roster'
import { mainCharacters, takeSeats, trimSeats } from '../../src/lib/reader/voice-plan'

const person = (gender: Gender, lines: number): Person => ({ gender, age: '', lines })
const cast: Cast = {
  names: new Set(['Kazuma', 'Satou Kazuma', 'Satou', 'Megumi', 'Akihabara', 'Megu']),
  alias: new Map([['Megu', 'Megumi']]),
  people: new Map([['Kazuma', person('', 40)], ['Megumi', person('f', 30)], ['Satou Kazuma', person('m', 9)], ['Akihabara', person('', 5)], ['Tôi', person('', 3)]]),
}
const guess = (style: string) => ({ style, sure: false })
const candidates = () => makeCandidates(cast, ['Yui', 'Kazuma'])
const who = (ids: number[], more = {}) => ({ ids, person: true, style: 'boy', main: true, read: '', ...more })
const reply = { characters: [who([3, 1], { read: 'Xa-tô Ca-du-ma' }), who([2], { style: 'girl' }), who([4], { person: false }), who([5], { style: 'gentle', main: false })] }

it('danh sách gửi AI: đủ người, không có "Tôi", mỗi người vài đoạn trích khớp nguyên từ', () => {
  const list = candidates()
  expect(list.map(({ name }) => name)).toEqual(['Kazuma', 'Megumi', 'Satou Kazuma', 'Akihabara', 'Yui'])
  expect(addSamples(list, ['Kazumasa đi qua.', 'Kazuma đi qua.', 'Kazuma cười. Hắn vẫy tay với Megumi.'])).toBe(false)
  expect(list[0]!.samples).toEqual(['Kazuma đi qua. / Kazuma cười. Hắn vẫy tay với Megumi.'])
  addSamples(list, ['x'.repeat(400) + ' Yui ' + 'y'.repeat(400)])
  expect(list[4]!.samples[0]!.length).toBeLessThanOrEqual(260)
  const prompt = buildRosterPrompt('Truyện Thử', list)
  expect(prompt).toContain('1. Kazuma | 40 câu | chưa rõ nam nữ\n   “Kazuma đi qua.')
  expect(prompt).toContain('2. Megumi | 30 câu | đoán là nữ')
})

it('gộp tên, bỏ địa danh, chọn nhân vật chính theo số câu', () => {
  const roster = parseRoster(reply, candidates())!
  expect(roster).toEqual({
    aliases: { 'Satou Kazuma': 'Kazuma' }, outsiders: ['Akihabara'], leads: ['Kazuma', 'Megumi'],
    opinions: { Kazuma: guess('boy'), Megumi: guess('girl'), Yui: guess('gentle') }, readings: { 'Satou Kazuma': 'Xa-tô Ca-du-ma' },
  })
  const merged = mergeCast(cast, roster)
  expect([...merged.people.keys()]).toEqual(['Kazuma', 'Megumi', 'Tôi'])
  expect(merged.people.get('Kazuma')!.lines).toBe(49)
  expect(merged.alias.get('Satou Kazuma')).toBe('Kazuma')
  expect(merged.alias.get('Megu')).toBe('Megumi')
  expect(mainCharacters(merged)).toEqual(['Kazuma', 'Megumi'])
  expect(['Satou Kazuma', 'Akihabara', 'Yui'].map((name) => resolveName(name, roster))).toEqual(['Kazuma', '*', 'Yui'])
  expect(mergeCast(cast, undefined)).toBe(cast)
})

it('giữ tên mà người dùng đã chỉnh giọng', () => {
  const roster = parseRoster(reply, candidates(), new Set(['Satou Kazuma', 'Akihabara']))!
  expect(roster.aliases).toEqual({ Kazuma: 'Satou Kazuma' })
  expect(roster.outsiders).toEqual([])
})

it('câu trả lời hỏng hoặc thiếu nhiều thì bỏ; số lạ, số lặp, kiểu lạ thì lờ đi', () => {
  for (const bad of [undefined, null, 'x', {}, { characters: 'x' }, { characters: [] }, { characters: [who([1])] }]) {
    expect(parseRoster(bad, candidates())).toBeUndefined()
  }
  const odd = parseRoster({ characters: [who([1, 1, 99, -1, 0]), who([1, 2], { style: 'robot' }), null, who([3, 4, 5], { main: 'có' })] }, candidates(), undefined, () => true)!
  expect(odd.aliases).toEqual({ Yui: 'Satou Kazuma', Akihabara: 'Satou Kazuma' })
  expect(odd.opinions).toEqual({ Kazuma: guess('boy'), 'Satou Kazuma': guess('boy') })
  expect(odd.leads).toEqual(['Kazuma', 'Megumi'])
})

it('tên viết thiếu hoặc kèm kính ngữ về đúng người; trùng hai người thì không đoán', () => {
  const family: Cast = { names: new Set(), alias: new Map([['Kazu', 'Satou Kazuma']]), people: new Map([['Satou Kazuma', person('m', 9)], ['Satou Yui', person('f', 5)]]) }
  expect(['kazuma', 'Yui-san', 'Kazu', 'Satou', 'mẹ Kazuma'].map((name) => matchName(name, family))).toEqual(['Satou Kazuma', 'Satou Yui', 'Satou Kazuma', 'Satou', 'mẹ Kazuma'])
})

it('có bảng nhân vật mới thì trả chỗ của tên đã gộp, người còn lại giữ giọng', () => {
  const before = takeSeats({}, cast, [], {}, { Kazuma: 'man', Akihabara: 'man' })
  const roster = parseRoster(reply, candidates())!
  const merged = mergeCast(cast, roster)
  const styles = Object.fromEntries(Object.entries(roster.opinions).map(([name, { style }]) => [name, style]))
  const after = takeSeats(trimSeats(before, merged, {}, styles), merged, ['Yui'], {}, styles)
  expect(after['m|Kazuma']).toEqual(before['m|Kazuma'])
  expect(after['f|Megumi']).toEqual(before['f|Megumi'])
  expect(Object.keys(after).sort()).toEqual(['f|Megumi', 'f|Yui', 'm|Kazuma', '|Tôi'])
})

it('AI gộp nhầm hai người không liên quan thì tách ra; họ và tên viết liền trong truyện thì vẫn gộp', () => {
  const list = ['Utsumi Kaoru', 'Fujinaka', 'Kaoru', 'Hachiman', 'Hikigaya'].map((name, i) => ({ name, lines: 9 - i, gender: '' as const, samples: [] }))
  const answer = { characters: [who([1, 2, 3], { style: 'low' }), who([4, 5])] }
  const roster = parseRoster(answer, list, undefined, (a, b) => [a, b].sort().join() === 'Hachiman,Hikigaya')!
  expect(roster.aliases).toEqual({ Kaoru: 'Utsumi Kaoru', Hikigaya: 'Hachiman' })
  // Không biết giọng nữ trầm là của Kaoru hay Fujinaka nên không gán cho ai.
  expect(roster.opinions).toEqual({ Hachiman: guess('boy') })
  expect(roster.leads).toEqual(['Utsumi Kaoru', 'Hachiman', 'Fujinaka'])
})

it('AI gộp nhầm hai anh em cùng họ thì vẫn tách', () => {
  const list = ['Satou Kazuma', 'Satou Yui', 'Satou', 'Kazuma'].map((name, i) => ({ name, lines: 9 - i, gender: '' as const, samples: [] }))
  const roster = parseRoster({ characters: [who([1, 2, 3, 4])] }, list)!
  expect(roster.aliases['Satou Yui']).toBeUndefined()
  expect(roster.aliases['Kazuma']).toBe('Satou Kazuma')
})
