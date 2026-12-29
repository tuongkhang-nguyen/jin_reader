import { expect, it } from 'vitest'
import { nextReset, pickModel, readQuota } from '../../src/lib/ai.svelte'
import type { Cast, Person } from '../../src/lib/reader/people'
import { halve, nextBatch, splitChapter } from '../../src/lib/reader/batches'
import { packScript, unpackScript } from '../../src/lib/reader/script-pack'
import { targets } from '../../src/lib/scan.svelte'
import { applyDirections, buildPrompt, parseReply } from '../../src/lib/reader/script'
import type { Sentence } from '../../src/lib/reader/speaker'
import { castRoles, mainCharacters, planVoice, STYLES, takeSeats, trimSeats, type Line, type Seats, type StyleId } from '../../src/lib/reader/voice-plan'

const person = (gender: Person['gender'], lines = 1): Person => ({ gender, age: '', lines })
const cast = (people: [string, Person][]): Cast => ({ names: new Set(people.map(([name]) => name)), alias: new Map([['Bình An', 'Trần Bình An']]), people: new Map(people) })
const known = cast([['Trần Bình An', person('m', 9)], ['Tô Uyển Nhi', person('f', 5)], ['A Lục', person('', 2)], ['Lý Tam', person('m', 1)]])
const line = (text: string, start: number, speaker?: string): Sentence => ({ text, start, end: start + 10, speaker })
const part = [line('Hắn nói:', 0), line('“Đi thôi!”', 10, '*'), line('“Chờ ta.”', 20, 'Trần Bình An'), line('Trời tối.', 30)]
const reply = (lines: unknown[], characters: unknown[] = []) => parseReply({ lines, characters }, part, known)
const row = (i: number, who: string, more = {}) => ({ i, who, mood: 'angry', level: 3, pitch: 1, pace: 0, ...more })

it('chia chương dài thành phần vừa sức, không mất câu, không cắt giữa lượt thoại, bỏ qua tên chương', () => {
  const lines = Array.from({ length: 260 }, (_, i): Sentence => ({ ...line('a'.repeat(60), i * 10, i % 2 ? 'A' : undefined), ...(i % 2 ? { quote: i * 10 } : {}) }))
  lines[41] = { ...lines[41]!, quote: 400 }
  lines[40] = { ...lines[40]!, speaker: 'A', quote: 400 }
  const limit = { chars: 9000, asked: 20 }
  const parts = splitChapter({ chapter: 0, sentences: [{ text: 'Chương 1', start: 0, end: 0 }, ...lines] }, limit)
  expect(parts.flatMap(({ sentences }) => sentences)).toEqual(lines)
  expect(parts.map(({ last }) => last)).toEqual(parts.map((_, i) => i === parts.length - 1))
  for (const { sentences } of parts) expect(new Set(sentences.flatMap(({ quote }) => quote ?? [])).size).toBeLessThanOrEqual(20)
  expect(parts.some(({ sentences }) => sentences[0]!.start === 410)).toBe(false)
  expect(splitChapter({ chapter: 0, sentences: [] }, limit)).toEqual([])
})

it('gom nhiều chương ngắn vào một lô; lô hỏng thì chia đôi mà không mất câu', () => {
  const chapter = (chapter: number, count: number) => ({ chapter, sentences: Array.from({ length: count }, (_, i) => line('a'.repeat(100), i * 10, 'A')) })
  const limit = { chars: 5000, asked: 100 }
  expect(nextBatch([chapter(1, 20), chapter(2, 20), chapter(3, 20)], limit).map((piece) => piece.chapter)).toEqual([1, 2])
  // Chương dài hơn một lô thì làm từng phần, chưa phải phần cuối.
  expect(nextBatch([chapter(4, 80)], limit)).toMatchObject([{ chapter: 4, last: false }])
  expect(nextBatch([], limit)).toEqual([])
  const single = nextBatch([chapter(5, 40)], limit)
  const [a, b] = halve(single)!
  expect([a[0]!.last, b[0]!.last]).toEqual([false, true])
  expect([...a[0]!.sentences, ...b[0]!.sentences]).toEqual(single[0]!.sentences)
  expect(halve([{ chapter: 1, last: true, sentences: [line('a', 0)] }])).toBeUndefined()
})

it('một câu trả lời cho cả lượt thoại; câu chắc chắn không cần trả lời', () => {
  const talk: Sentence[] = [{ ...line('“Một.', 0, '*'), quote: 0 }, { ...line('Hai.”', 10, '*'), quote: 0 }, { ...line('“Ba.”', 20, 'Lý Tam'), quote: 20, firm: true }]
  const answered = parseReply({ lines: [{ i: 1, who: 'Trần Bình An', mood: 'angry' }], characters: [] }, talk, known, 1)!
  expect(applyDirections(talk, answered.directions).map(({ speaker, tone }) => [speaker, tone])).toEqual([['Trần Bình An', 'angry'], ['Trần Bình An', 'angry'], ['Lý Tam', undefined]])
  expect(parseReply({ lines: [], characters: [] }, talk, known)).toBeUndefined()
})

it('kịch bản dạng gọn mở ra y nguyên; dữ liệu lạ từ ngoài thì từ chối', () => {
  const { directions } = reply([row(2, 'Lý Tam', { pause: 2 }), row(3, '?nữ'), row(4, '')])!
  const packed = JSON.parse(JSON.stringify(packScript(7, directions)))
  expect(unpackScript(packed)).toEqual(directions)
  for (const bad of [{}, { ...packed, version: 'x' }, { ...packed, rows: [[1]] }, { ...packed, rows: [[0, 5, 99, 1, 2, 0, 0, 0]] }, { ...packed, rows: [[0, 5, 0, 0, 2, 0, 0, 0]] }, { ...packed, words: [1] }]) {
    expect(unpackScript(bad)).toBeUndefined()
  }
})

it('quét cả truyện vừa phải từ chỗ đang đọc; truyện dài chỉ quét một đoạn phía trước', () => {
  expect(targets(5, 3)).toEqual([3, 4, 0, 1, 2])
  expect(targets(3000, 100)).toEqual(Array.from({ length: 20 }, (_, i) => 100 + i))
  expect(targets(3000, 2995)).toEqual([2995, 2996, 2997, 2998, 2999])
})

it('đề bài có tên nhân vật, gợi ý và ngữ cảnh phía trước', () => {
  const prompt = buildPrompt('Kiếm Lai', part, [['Trần Bình An', 'man'], ['A Lục', undefined]], [line('Câu trước.', 90)])
  expect(prompt).toContain('- Trần Bình An: Nam\n- A Lục: chưa rõ nam nữ')
  expect(prompt).toContain('KỂ|Câu trước.')
  expect(prompt).toContain('1|KỂ|Hắn nói:\n2|?|“Đi thôi!”\n3|Trần Bình An|“Chờ ta.”')
})

it('kiểm tra câu trả lời của AI: gộp biệt danh, chặn giá trị lạ, bỏ câu không có', () => {
  const result = reply(
    [row(2, 'bình an'), row(2, 'Lý Tam'), row(3, 'Bình An', { pitch: 99, pace: -7.4, pause: 'x', mood: 'lạ', level: NaN }), row(1, ''), row(77, 'Ma'), 'rác', null, row(4, '?nữ')],
    [{ name: 'trần bình an', style: 'deep', read: '' }, { name: 'Lão Tống', style: 'oldMan' }, { name: 'X', style: 'robot' }, { name: 'A Lục', style: 'narrator' }, { name: 'Tôi', style: 'man' }, { name: 'Alice', style: 'girl', read: 'A-lít' }, { name: 'Bob', style: 'boy', read: '<b>1' }, { name: '?nam', style: 'man' }],
  )!
  expect(result.directions.map((d) => [d.start, d.speaker])).toEqual([[0, ''], [10, 'Trần Bình An'], [20, 'Trần Bình An'], [30, '*f']])
  expect(result.directions[2]).toMatchObject({ lift: 2, pace: -2, pause: 0, tone: 'plain', level: 2 })
  const guess = (style: string) => ({ style, sure: false })
  expect(result.opinions).toEqual({ 'Trần Bình An': guess('deep'), 'Lão Tống': guess('oldMan'), Alice: guess('girl'), Bob: guess('boy') })
  expect(result.readings).toEqual({ Alice: 'A-lít' })
})

it('câu trả lời hỏng hoặc thiếu nhiều câu thoại thì không dùng', () => {
  for (const bad of [undefined, null, 'x', {}, { lines: 'x' }, []]) expect(parseReply(bad, part, known)).toBeUndefined()
  expect(reply([row(1, '')])).toBeUndefined()
  expect(reply([row(2, 'Lý Tam')])).toBeDefined()
})

it('ghép theo vị trí câu: đổi người nói, lời thoại đoán nhầm thành lời kể, câu khác giữ nguyên', () => {
  const { directions } = reply([row(2, 'Lý Tam', { pause: 2 }), row(3, '')])!
  const result = applyDirections([{ text: 'Tên chương', start: 0, end: 0 }, ...part], directions)
  expect(result.map((s) => s.speaker)).toEqual([undefined, undefined, 'Lý Tam', undefined, undefined])
  expect(result[2]).toMatchObject({ tone: 'angry', level: 3, lift: 1, pause: 2 })
  expect(result[4]).toBe(part[3])
})

it('chọn model Flash-Lite ổn định mới nhất', () => {
  const model = (name: string, methods = ['generateContent']) => ({ name: `models/${name}`, supportedGenerationMethods: methods })
  expect(pickModel([model('gemini-3.1-flash-lite'), model('gemini-3.5-flash-lite'), model('gemini-4-flash-lite-preview'), model('gemini-3.8-flash'), model('gemini-9-flash-lite', ['embedContent'])])).toBe('gemini-3.5-flash-lite')
  expect(pickModel([model('gemini-4-flash-lite-preview')])).toBe('gemini-4-flash-lite-preview')
  expect(pickModel([model('gemini-3.8-flash'), {}])).toBeUndefined()
  expect(pickModel([model('gemini-3.5-flash-lite'), model('gemini-3.8-flash'), model('gemini-3.6-flash'), model('gemini-3.8-flash-image')], 'flash')).toBe('gemini-3.8-flash')
})

it('phân biệt hết lượt trong phút với hết lượt trong ngày; hạn mức ngày tính lại nửa đêm giờ Thái Bình Dương', () => {
  const quota = (quotaId: string, retryDelay?: string) => ({ error: { details: [{ violations: [{ quotaId }] }, { retryDelay }] } })
  expect(readQuota(quota('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '12.5s'))).toEqual({ daily: false, wait: 12_500 })
  expect(readQuota(quota('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '30s')).daily).toBe(true)
  expect(readQuota({})).toEqual({ daily: false, wait: 20_000 })
  expect(new Date(nextReset(Date.UTC(2026, 11, 27, 5, 0, 7, 0))).toISOString()).toBe('2026-12-27T08:00:00.000Z')
  expect(new Date(nextReset(Date.UTC(2026, 6, 1, 8, 0, 0, 0))).toISOString()).toBe('2026-07-02T07:00:00.000Z')
})

type Styles = Record<string, StyleId>
const seated = (people: Pick<Cast, 'people' | 'leads'>, chosen: Styles = {}, fromAi: Styles = {}, seats: Seats = {}) => {
  const extra = Object.keys(fromAi)
  const next = takeSeats(seats, people, extra, chosen, fromAi)
  return { seats: next, roles: castRoles(next, people, extra, chosen, fromAi) }
}

it('đã nhận giọng là giữ: AI đổi ý, thêm người hay danh sách đảo thứ tự đều không làm người khác đổi giọng', () => {
  const before = seated(known)
  const fromAi: Styles = { 'A Lục': 'man', 'Lão Tống': 'oldMan', 'Trần Bình An': 'deep' }
  const shuffled = { ...known, people: new Map([...known.people].reverse()) }
  const after = seated(shuffled, {}, fromAi, before.seats)
  for (const name of ['Tô Uyển Nhi', 'Lý Tam']) expect(after.roles.get(name)).toEqual(before.roles.get(name))
  expect(after.roles.get('Trần Bình An')).toEqual({ style: 'deep', slot: 0, lead: 0 })
  expect(after.roles.get('A Lục')).toMatchObject({ style: 'man', lead: 1 })
  // Không có gì mới thì trả về đúng danh sách cũ, để app khỏi ghi lại.
  expect(takeSeats(after.seats, shuffled, Object.keys(fromAi), {}, fromAi)).toBe(after.seats)
  // Chọn nữ rồi chọn lại nam thì về đúng giọng cũ.
  const female = seated(known, { 'Trần Bình An': 'woman' }, fromAi, after.seats)
  expect(female.roles.get('Trần Bình An')!.style).toBe('woman')
  expect(seated(known, {}, fromAi, female.seats).roles.get('Trần Bình An')).toEqual({ style: 'deep', slot: 0, lead: 0 })
})

it('chưa quét xong nhân vật thì dùng giọng chung của từng giới', () => {
  const roles = castRoles({}, known, [], {}, {})
  expect(roles.get('Trần Bình An')).toEqual({ style: 'man', slot: 3 })
})

const voice = { name: 'Nam Minh Online (Natural)', lang: 'vi-VN', localService: false, voiceURI: 'x' }
const plan = (item: Line, expression = 1) => planVoice(item, { narrator: voice, voices: [voice], roles: new Map(), rate: 1, expression })

it('giọng lên xuống: mở đoạn cao, kết đoạn hạ, câu hỏi vút lên, cảm xúc mạnh thì lệch nhiều', () => {
  expect(plan({ text: 'Một câu.' })).toMatchObject({ pitch: 1, rate: 1, volume: 1, pause: 0 })
  expect(plan({ arc: 1 }).pitch).toBeGreaterThan(1)
  expect(plan({ arc: -1 }).pitch).toBeLessThan(1)
  expect(plan({ arc: -1 }).rate).toBeLessThan(1)
  expect(plan({ text: 'Ai đó?”' }).pitch).toBeGreaterThan(1)
  const angry = (level: number, speaker?: string) => plan({ tone: 'urgent', level, speaker }).rate
  expect(angry(3, 'A')).toBeGreaterThan(angry(1, 'A'))
  expect(angry(2, 'A')).toBeGreaterThan(angry(2))
  expect(plan({ pause: 3 }).pause).toBe(400)
})

it('tắt nhấn nhá thì đọc đều; mức mạnh nhất vẫn trong giới hạn', () => {
  const wild: Line = { text: 'Hả?', tone: 'shout', level: 3, lift: 2, pace: 2, pause: 3, arc: 1 }
  expect(plan(wild, 0)).toMatchObject({ pitch: 1, rate: 1, volume: 1, pause: 0 })
  for (const item of [wild, { ...wild, lift: -2, pace: -2, tone: 'tired', arc: -1 } as Line]) {
    const { pitch, rate, volume } = plan(item, 2)
    expect(pitch).toBeGreaterThanOrEqual(0.8)
    expect(pitch).toBeLessThanOrEqual(1.25)
    expect(rate).toBeGreaterThanOrEqual(0.7)
    expect(rate).toBeLessThanOrEqual(1.35)
    expect(volume).toBeGreaterThan(0.3)
  }
})

it('nhân vật chính là người nói nhiều; người nói một câu thì không', () => {
  expect(mainCharacters(known)).toEqual(['Trần Bình An', 'Tô Uyển Nhi', 'A Lục'])
  expect(mainCharacters(undefined)).toEqual([])
})

it('giọng riêng: nhân vật chính mỗi người một giọng, không trùng người kể; người dùng chỉnh thì theo người dùng', () => {
  const make = (name: string, lang = 'vi-VN') => ({ name, lang, localService: false, voiceURI: name })
  const narrator = make('Microsoft Hoài My Online (Natural)')
  const voices = [narrator, make('Microsoft Nam Minh Online (Natural)'), ...([['Vy', 'f'], ['Đạt', 'm'], ['Kim', 'f'], ['Huy', 'm']] as const).map(([name, gender]) => ({ ...make('Giọng ' + name + ' (AI)'), gender }))]
  const people = cast([['A', person('m', 9)], ['B', person('f', 8)], ['C', person('m', 7)], ['D', person('f', 6)], ['E', person('m', 1)]])
  const { roles } = seated(people)
  const of = (speaker: string, options = {}) => planVoice({ speaker }, { narrator, voices, roles, rate: 1, expression: 1, ...options })
  expect(['A', 'B', 'C', 'D', 'E'].map((name) => of(name).voice!.name.split(' ')[1])).toEqual(['Nam', 'Vy', 'Đạt', 'Kim', 'Huy'])
  expect(of('E').pitch).not.toBe(1) // Nhân vật phụ dùng giọng đã lệch cao độ, nhường giọng nguyên bản cho nhân vật chính.
  // Người kể là giọng nào thì không nhân vật nào dùng giọng đó.
  for (const teller of voices) {
    for (const name of ['A', 'B', 'C', 'D', 'E', '*m', '*f']) expect(of(name, { narrator: teller }).voice, name + teller.name).not.toBe(teller)
  }
  const tweaks = { A: { voice: voices[5]!.voiceURI, pitch: 3, rate: -2 }, B: { voice: 'không có trên máy này' } }
  expect(of('A', { tweaks }).voice!.name).toContain('Huy')
  expect(of('A', { tweaks }).pitch).toBeGreaterThan(1.1)
  expect(of('A', { tweaks }).rate).toBeLessThan(0.95)
  expect(of('B', { tweaks }).voice!.name).toContain('Vy')
  // Một giọng hỏng thì chỉ người dùng giọng đó phải đọc tạm giọng khác.
  const isBroken = (item: { name: string }) => item.name.includes('Nam Minh')
  expect(of('A', { isBroken }).voice!.name).not.toContain('Nam Minh')
  for (const name of ['B', 'C', 'D']) expect(of(name, { isBroken })).toEqual(of(name))
})

it('giọng người kể hỏng thì giọng Việt cùng giới, không cần mạng kể thay; giọng các nhân vật không đổi', () => {
  const online = (name: string) => ({ name: `Microsoft ${name} Online (Natural)`, lang: 'vi-VN', localService: false, voiceURI: name })
  const local = (name: string, gender: 'm' | 'f') => ({ name: `${name} (AI)`, lang: 'vi-VN', localService: true, voiceURI: name, gender })
  const narrator = online('Hoài My')
  const voices = [narrator, online('Nam Minh'), local('Đạt', 'm'), local('Vy', 'f'), local('Kim', 'f')]
  const { roles } = seated(cast([['A', person('m', 9)], ['B', person('f', 8)], ['C', person('m', 7)]]))
  const voiceOf = (speaker?: string, broken: string[] = [], list = voices) =>
    planVoice({ speaker }, { narrator, voices: list, roles, rate: 1, expression: 1, isBroken: (voice) => broken.includes(voice.voiceURI) }).voice!.voiceURI
  expect(voiceOf()).toBe('Hoài My')
  expect(voiceOf(undefined, ['Hoài My'])).toBe('Kim')
  for (const name of ['A', 'B', 'C']) expect(voiceOf(name, ['Hoài My'])).toBe(voiceOf(name))
  expect(voiceOf(undefined, ['Hoài My'], voices.slice(0, 2))).toBe('Nam Minh')
  expect(voiceOf(undefined, ['Hoài My', 'Nam Minh'], voices.slice(0, 2))).toBe('Hoài My') // Không còn ai thì vẫn là người kể, chờ có mạng.
})

it('không bao giờ dùng giọng gốc nước khác, kể cả khi từng được chọn, vì có câu đọc không ra tiếng Việt', () => {
  const make = (name: string, lang: string) => ({ name: `Microsoft ${name} Online (Natural)`, lang, localService: false, voiceURI: name })
  const narrator = make('HoaiMy', 'vi-VN')
  const voices = [narrator, make('NamMinh', 'vi-VN'), ...['Andrew', 'Ava', 'Brian', 'Hyunsu', 'Florian'].map((name) => make(name + 'Multilingual', 'en-US'))]
  const people = cast([['Yukawa', person('m', 9)], ['Nishiguchi', person('m', 8)], ['Narumi', person('f', 7)], ['Isobe', person('m', 6)]])
  const { roles } = seated(people)
  for (const speaker of ['Yukawa', 'Nishiguchi', 'Narumi', 'Isobe', '*', '*m', '*f']) {
    const plan = planVoice({ speaker }, { narrator, voices, roles, rate: 1, expression: 1, tweaks: { Nishiguchi: { voice: 'BrianMultilingual' } } })
    expect(plan.voice!.lang, speaker).toBe('vi-VN')
  }
  // Chung một giọng nam thì vẫn phải nghe ra hai người.
  const pitch = (speaker: string) => planVoice({ speaker }, { narrator, voices, roles, rate: 1, expression: 1 }).pitch
  expect(Math.abs(pitch('Yukawa') - pitch('Nishiguchi'))).toBeGreaterThan(0.08)
})

it('nhân vật chính được AI cho biết nam nữ sau vẫn có giọng riêng, giọng người khác không đổi', () => {
  const people = cast([['A', person('m', 9)], ['X', person('', 8)], ['C', person('m', 7)], ...Array.from({ length: 20 }, (_, i): [string, Person] => ['phụ' + i, person('m', 1)])])
  const before = seated(people)
  expect(['A', 'C'].map((name) => before.roles.get(name)!.lead)).toEqual([0, 1])
  const { roles } = seated(people, {}, { X: 'boy' }, before.seats)
  expect(['A', 'C', 'X'].map((name) => roles.get(name)!.lead)).toEqual([0, 1, 2])
  expect(roles.get('phụ3')!.lead).toBeUndefined()
})

it('cảm xúc mạnh đến đâu thì cao độ cũng chỉ lệch ít, để vẫn nghe ra cùng một người', () => {
  for (const tone of ['shout', 'cold'] as const) for (const lift of [-2, 2]) {
    const { pitch } = plan({ speaker: 'A', tone, lift, level: 3 })
    expect(Math.abs(pitch - plan({ speaker: 'A' }).pitch)).toBeLessThan(0.14)
  }
})
