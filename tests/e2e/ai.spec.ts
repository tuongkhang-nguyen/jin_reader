import { expect, test, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import { buildEpub, page as xhtml } from '../fixtures'
import { addBook, openBook } from './helpers'

interface Spoken { text: string; voice: string; pitch: number; rate: number; volume: number; at: number }
type Fake = Window & { spoken: Spoken[]; sentenceMs: number }
const KEY = 'AIzaKhoaGiaDeThu_0123456789abcdefghij'
const LAST = 'Trời đã tối hẳn.'

const book = (chapters: number) =>
  buildEpub({
    title: 'Trên Cầu',
    docs: Array.from({ length: chapters }, (_, i) =>
      xhtml(`<h2>Chương ${i + 1}</h2><p>Trần Bình An nói: “Trời sắp mưa rồi.”</p><p>“Lại đây ngay.”</p><p>${LAST}</p>`)),
  })

const stubVoices = (page: Page, names = ['Giọng Thử']) => page.addInitScript((names) => {
  const w = window as unknown as Fake
  w.spoken = []
  w.sentenceMs = 30
  let timer = 0
  const voices = names.map((name) => ({ name, lang: 'vi-VN', localService: !name.includes('Online'), voiceURI: name, default: false }))
  const fake = {
    speaking: false, pending: false, getVoices: () => voices, addEventListener: () => {},
    cancel: () => clearTimeout(timer),
    speak(u: SpeechSynthesisUtterance) {
      w.spoken.push({ text: u.text, voice: u.voice?.name ?? '', pitch: u.pitch, rate: u.rate, volume: u.volume, at: performance.now() })
      timer = window.setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), w.sentenceMs)
    },
  }
  Object.defineProperty(window, 'speechSynthesis', { value: fake })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { voice = null; constructor(public text: string) {} } })
}, names)

const answer = {
  characters: [{ name: 'Lão Tống', style: 'oldMan' }],
  lines: [
    { i: 2, who: 'Trần Bình An', mood: 'plain', level: 1, pitch: 0, pace: 0, pause: 0 },
    { i: 3, who: 'Lão Tống', mood: 'angry', level: 3, pitch: 2, pace: 1, pause: 3 },
  ],
}
/** Trả lời đúng cho mọi chương trong lô, dù lô có mấy chương. */
const answerAll = (route: Route) => {
  const prompt: string = route.request().postDataJSON().contents[0].parts[0].text
  const lines = [...prompt.matchAll(/^(\d+)\|[^|]*\|“Lại đây ngay/gm)].map(([, i]) => ({ ...answer.lines[1]!, i: Number(i) }))
  return replyWith({ ...answer, lines })(route)
}
const asJson = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

/** Gemini giả: ghi lại mọi lần gọi, trả lời theo `generate`. */
const replyWith = (body: unknown) => (route: Route) => asJson(route, 200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(body) }] } }] })
interface Person { ids: number[]; person: boolean; style: string; main: boolean; read: string }
/** Bảng nhân vật mặc định: mỗi tên một người, không ý kiến gì về giọng. */
const everyone = (prompt: string): Person[] =>
  [...prompt.matchAll(/^(\d+)\. /gm)].map(([, id]) => ({ ids: [Number(id)], person: true, style: '', main: false, read: '' }))
async function fakeGemini(page: Page, generate = answerAll, classify = everyone, overQuota = false) {
  const prompts: string[] = []
  const rosters: string[] = []
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request()
    if (request.headers()['x-goog-api-key'] !== KEY) return asJson(route, 400, { error: { message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] } })
    if (request.url().includes('/models?')) return asJson(route, 200, { models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }] })
    const body = request.postDataJSON()
    const prompt: string = body.contents[0].parts[0].text
    if (body.systemInstruction.parts[0].text.includes('lập bảng nhân vật')) {
      rosters.push(prompt)
      return overQuota ? generate(route) : replyWith({ characters: classify(prompt) })(route)
    }
    prompts.push(prompt)
    return generate(route)
  })
  return { prompts, rosters }
}

const openAi = async (page: Page) => {
  await page.keyboard.press('s')
  await page.getByRole('tab', { name: 'Nghe' }).click()
  await page.getByRole('button', { name: /nhận diện bằng AI/i }).click()
}
async function enable(page: Page) {
  await openAi(page)
  const dialog = page.getByRole('dialog', { name: 'Nhận diện bằng AI' })
  await dialog.getByLabel('Khóa API Gemini').fill(KEY)
  await dialog.getByRole('button', { name: 'Bật', exact: true }).click()
  await expect(dialog.getByText('gemini-3.5-flash-lite')).toBeVisible()
  await page.keyboard.press('Escape')
}
const spoken = (page: Page) => page.evaluate(() => (window as unknown as Fake).spoken)
async function listenAll(page: Page) {
  await page.evaluate(() => { (window as unknown as Fake).spoken = [] })
  await page.locator('main').evaluate((el) => (el.scrollTop = 0))
  await page.keyboard.press('l')
  await expect.poll(async () => (await spoken(page)).at(-1)?.text).toBe(LAST)
  await expect(page.getByRole('group', { name: 'Nghe đọc' })).toBeHidden()
  return spoken(page)
}
const scripts = (page: Page) => page.evaluate(() => new Promise<number>((resolve) => {
  const open = indexedDB.open('jin-reader')
  open.onsuccess = () => {
    const count = open.result.transaction('scripts').objectStore('scripts').count()
    count.onsuccess = () => { resolve(count.result); open.result.close() }
  }
}))

test('bật AI: khóa sai báo rõ, đúng thì phân tích chương một lần rồi đọc theo kịch bản', async ({ page }) => {
  await stubVoices(page)
  const { prompts, rosters } = await fakeGemini(page)
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  await openAi(page)
  const dialog = page.getByRole('dialog', { name: 'Nhận diện bằng AI' })
  await expect(dialog.getByText('Nội dung chương sẽ được gửi tới Google,')).toBeVisible()
  await dialog.getByLabel('Khóa API Gemini').fill('AIzaKhoaSai_0123456789abcdefghij')
  await dialog.getByRole('button', { name: 'Bật', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('từ chối khóa')
  await page.keyboard.press('Escape')
  await enable(page)
  expect(prompts).toHaveLength(0)

  await page.evaluate(() => { (window as unknown as Fake).sentenceMs = 700 })
  const before = await listenAll(page)
  expect(await scripts(page)).toBe(1)
  await page.evaluate(() => { (window as unknown as Fake).sentenceMs = 30 })
  const after = await listenAll(page)
  expect(prompts).toHaveLength(1)
  expect(rosters).toHaveLength(1)
  expect(rosters[0]).toContain('1. Trần Bình An | 1 câu')
  expect(prompts[0]).toContain('Trần Bình An (chắc chắn)|“Trời sắp mưa rồi.”')

  // Không bỏ hay lặp câu nào, dù kịch bản tới giữa chừng.
  expect(before.map((s) => s.text)).toEqual(after.map((s) => s.text))
  const at = (list: Spoken[], text: string) => list.findIndex((s) => s.text === text)
  const index = at(after, '“Lại đây ngay.”')
  expect(after[index]!.rate).not.toBe(after[at(after, '“Trời sắp mưa rồi.”')]!.rate)
  expect(after[index]!.at - after[index - 1]!.at).toBeGreaterThan(400) // Ngắt trước câu quát.
  expect(after.at(-1)!.at - after.at(-2)!.at).toBeLessThan(400)

  await page.keyboard.press('s')
  await page.getByRole('button', { name: 'Chọn giọng cho nhân vật' }).click()
  const cast = page.getByRole('dialog', { name: 'Giọng nhân vật' })
  await expect(cast.getByRole('listitem').filter({ hasText: 'Lão Tống' })).toContainText('AI nhận ra')
  await expect(cast.getByRole('combobox', { name: 'Giọng của Lão Tống' }).locator('option').first()).toHaveText('Tự động: Ông già')
})

test('phân tích trước chương sau; khóa không nằm trong file sao lưu; tắt là xóa khóa', async ({ page }) => {
  await stubVoices(page)
  const { prompts, rosters } = await fakeGemini(page)
  await addBook(page, book(2), 'Trên Cầu')
  await openBook(page)
  await enable(page)
  await page.keyboard.press('l')
  await expect.poll(() => scripts(page)).toBe(2)
  // Cả hai chương nằm chung một lần gọi.
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toContain('=== Sang chương khác ===')
  expect(rosters).toHaveLength(1)

  await page.goto('/#/')
  await page.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Tạo bản sao lưu' }).click()
  const files = unzipSync(readFileSync(await (await download).path()))
  expect(Object.keys(files).length).toBeGreaterThan(0)
  for (const data of Object.values(files)) expect(strFromU8(data, true)).not.toContain(KEY)
  await page.keyboard.press('Escape')

  await openBook(page)
  await openAi(page)
  await page.getByRole('button', { name: 'Tắt và xóa khóa' }).click()
  await expect(page.getByLabel('Khóa API Gemini')).toBeVisible()
  await page.reload()
  await expect(page.locator('article .chapter-title').first()).toBeVisible()
  await openAi(page)
  await expect(page.getByLabel('Khóa API Gemini')).toBeVisible()
})

test('hết lượt trong ngày thì vẫn đọc bằng quy tắc, không gọi thêm', async ({ page }) => {
  await stubVoices(page)
  const { prompts, rosters } = await fakeGemini(page, (route) =>
    asJson(route, 429, { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }), undefined, true)
  await addBook(page, book(3), 'Trên Cầu')
  await openBook(page)
  await enable(page)
  await page.keyboard.press('l')
  await expect(page.getByText(/hết lượt Gemini miễn phí hôm nay.*Đang dùng/)).toBeVisible()
  await expect.poll(async () => (await spoken(page)).filter((s) => s.text === LAST).length).toBe(3)
  expect(prompts.length + rosters.length).toBe(1)
  await openAi(page)
  await expect(page.getByText(/AI chạy lại lúc/)).toBeVisible()
})

test('quy tắc chưa rõ nam nữ thì AI cho biết, nam và nữ thành hai giọng khác nhau', async ({ page }) => {
  await stubVoices(page, ['Microsoft Hoài My Online (Natural)', 'Microsoft Nam Minh Online (Natural)'])
  const line = (i: number, who: string) => ({ i, who, mood: 'plain', level: 2, pitch: 0, pace: 0 })
  const { prompts } = await fakeGemini(page, replyWith({
    characters: [{ name: 'Khương Tử Hạc', style: 'man' }, { name: 'Đoàn Tịch', style: 'woman' }],
    lines: [line(2, 'Khương Tử Hạc'), line(4, 'Đoàn Tịch')],
  }))
  const story = ['Khương Tử Hạc nói: “Đi thôi.”', 'Đoàn Tịch đáp: “Chờ một chút.”', LAST]
  await addBook(page, buildEpub({ title: 'Trên Cầu', docs: [xhtml('<h2>Chương 1</h2>' + story.map((p) => '<p>' + p + '</p>').join(''))] }), 'Trên Cầu')
  await openBook(page)
  const voiceOf = (list: Spoken[], text: string) => list.find((item) => item.text === text)!.voice
  const before = await listenAll(page)
  expect(voiceOf(before, '“Đi thôi.”')).toBe(voiceOf(before, '“Chờ một chút.”'))
  await enable(page)
  await page.evaluate(() => { (window as unknown as Fake).sentenceMs = 700 })
  await listenAll(page)
  expect(prompts[0]).toContain('Khương Tử Hạc: chưa rõ nam nữ')
  const after = await listenAll(page)
  expect(voiceOf(after, '“Đi thôi.”')).toContain('Nam Minh')
  expect(voiceOf(after, '“Chờ một chút.”')).toContain('Hoài My')
})

test('AI lập bảng nhân vật cả truyện: gộp tên, giọng giữ nguyên qua các chương và sau khi tải lại', async ({ page }) => {
  await stubVoices(page, ['Hoài My', 'Nam Minh', 'Hoài My Thêm', 'Nam Minh Thêm', 'Nam Minh Xa'].map((name) => 'Microsoft ' + name + ' Online (Natural)'))
  // Mỗi chương AI nói một kiểu về giới tính; bảng nhân vật phải là tiếng nói cuối cùng.
  let turn = 0
  const line = (i: number, who: string) => ({ i, who, mood: 'plain', level: 2, pitch: 0, pace: 0 })
  const { prompts, rosters } = await fakeGemini(page, (route) => replyWith({
    characters: ['Hachiman', 'Megumi', 'Kyousuke'].map((name) => ({ name, style: turn++ % 2 ? 'man' : 'woman', read: '' })),
    lines: [...(route.request().postDataJSON().contents[0].parts[0].text as string).matchAll(/^(\d+)\|[^|]*\|“Nhanh lên/gm)].map(([, i]) => line(Number(i), 'Kyousuke')),
  })(route), (prompt) => {
    const id = (name: string) => Number(new RegExp('^(\\d+)\\. ' + name + ' \\|', 'm').exec(prompt)?.[1])
    const who = (names: string[], style: string, more = {}) => ({ ids: names.map(id), person: true, style, main: true, read: '', ...more })
    return [who(['Hachiman', 'Hikigaya'], 'man'), who(['Megumi'], 'girl'), who(['Kyousuke'], 'boy')]
  })
  const chapter = (i: number) => {
    const hero = i % 2 ? 'Hikigaya' : 'Hachiman'
    return xhtml(`<h2>Chương ${i}</h2><p>${hero} nói: “Đi thôi ${i}.”</p><p>Megumi đáp: “Chờ em ${i}.”</p><p>Kyousuke nói: “Khoan.”</p><p>“Nhanh lên ${i}.”</p>${i === 1 ? '<p>Hikigaya Hachiman gật đầu.</p>' : ''}<p>${LAST}</p>`)
  }
  await addBook(page, buildEpub({ title: 'Trên Cầu', docs: [1, 2, 3, 4, 5, 6].map(chapter) }), 'Trên Cầu')
  await openBook(page)
  await enable(page)
  await page.evaluate(() => { (window as unknown as Fake).sentenceMs = 250 })
  const run = async () => {
    await page.evaluate(() => { (window as unknown as Fake).spoken = [] })
    await page.locator('main').evaluate((el) => (el.scrollTop = 0))
    await page.keyboard.press('l')
    await expect.poll(async () => (await spoken(page)).some((s) => s.text === '“Nhanh lên 6.”'), { timeout: 25_000 }).toBe(true)
    const list = await spoken(page)
    return (text: string) => new Set(list.filter((s) => s.text.startsWith('“' + text)).map((s) => s.voice))
  }
  // Lần nghe đầu: từ chương 2 trở đi đã có bảng nhân vật nên không ai đổi giọng nữa.
  await run()
  expect(rosters).toHaveLength(1)
  expect(prompts[0]).toContain('còn gọi: ')
  await expect.poll(() => scripts(page)).toBe(6)

  await page.goto('/#/')
  await openBook(page)
  await page.locator('main').evaluate((el) => (el.scrollTop = 0))
  await page.reload()
  await expect(page.locator('article .chapter-title').first()).toBeVisible()
  await page.keyboard.press('t')
  await page.getByRole('button', { name: 'Chương 1', exact: true }).click()
  await page.evaluate(() => { (window as unknown as Fake).sentenceMs = 30 })
  const again = await run()
  const voices = [again('Đi thôi'), again('Chờ em'), again('Nhanh lên')]
  expect(voices.map((set) => set.size)).toEqual([1, 1, 1])
  expect(new Set(voices.flatMap((set) => [...set])).size).toBe(3)
  expect([...voices[1]!][0]).toContain('Hoài My Thêm')
  expect(rosters).toHaveLength(1)
  expect(prompts).toHaveLength(2)

  await page.keyboard.press('Escape')
  await page.keyboard.press('s')
  await page.getByRole('tab', { name: 'Nghe' }).click()
  await page.getByRole('button', { name: 'Chọn giọng cho nhân vật' }).click()
  const dialog = page.getByRole('dialog', { name: 'Giọng nhân vật' })
  await expect(dialog.getByRole('listitem')).toHaveCount(3)
  await expect(dialog.getByText(/^Còn gọi: /)).toHaveCount(1)
  await expect(dialog.getByText('Đã phân loại cho cả truyện.')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/roster.png' })
  await dialog.getByRole('button', { name: 'Phân loại lại' }).click()
  await expect.poll(() => rosters.length).toBe(2)
})

test('AI đoán nhầm nam thành nữ thì chương có "ông ta" sửa lại; ngụy trang vẫn hiện tên người nói', async ({ page }) => {
  await stubVoices(page, ['Hoài My', 'Nam Minh', 'Hoài My Thêm'].map((name) => 'Microsoft ' + name + ' Online (Natural)'))
  const { rosters } = await fakeGemini(page, replyWith({
    characters: [{ name: 'Fujinaka', proof: 'ông ta', style: 'low', read: '' }],
    lines: [{ i: 2, who: 'Fujinaka', mood: 'plain', level: 2, pitch: 0, pace: 0 }],
  }), (prompt) => everyone(prompt).map((item) => ({ ...item, style: 'low', main: true })))
  const chapter = xhtml(`<h2>Chương 1</h2><p>Fujinaka nói: “Có, nhưng chỉ là dẫn đường thôi.”</p><p>Chừng như ông ta không hề nghĩ đến việc đó.</p><p>Kusanagi nhìn Fujinaka. Kusanagi cảm ơn Fujinaka rồi chào Fujinaka.</p><p>${LAST}</p>`)
  await addBook(page, buildEpub({ title: 'Trên Cầu', docs: [chapter] }), 'Trên Cầu')
  await openBook(page)
  await enable(page)
  await listenAll(page)
  await expect.poll(() => scripts(page)).toBe(1)
  expect(rosters).toHaveLength(1)
  const after = await listenAll(page)
  expect(after.find((s) => s.text.startsWith('“Có'))!.voice).toContain('Nam Minh')

  await page.evaluate(() => { (window as unknown as Fake).sentenceMs = 60_000 })
  await page.locator('main').evaluate((el) => (el.scrollTop = 0))
  await page.keyboard.press('g')
  await page.keyboard.press('l')
  const bar = page.getByRole('group', { name: 'Nghe đọc' })
  await expect(bar.getByText('Người kể')).toBeVisible()
  for (let i = 0; i < 2; i++) await bar.getByRole('button', { name: 'Câu sau' }).click()
  await expect(bar.getByText('Fujinaka')).toBeVisible()
  await bar.getByRole('button', { name: 'Tạm dừng' }).click()
  await expect(bar.getByText('Fujinaka')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/speaker.png' })
})

test('bản cũ gộp nhầm hai người: lập lại bảng, tách ra đúng giọng, dù AI lại gộp nhầm', async ({ page }) => {
  await stubVoices(page, ['Hoài My', 'Nam Minh', 'Hoài My Thêm', 'Nam Minh Thêm'].map((name) => 'Microsoft ' + name + ' Online (Natural)'))
  const line = (i: number, who: string) => ({ i, who, mood: 'plain', level: 2, pitch: 0, pace: 0 })
  const { prompts, rosters } = await fakeGemini(page, replyWith({
    characters: [{ name: 'Utsumi Kaoru', proof: 'cô', style: 'low', read: '' }],
    // Nhầm cả câu mà lời dẫn đã ghi rõ là của Fujinaka.
    lines: [4, 5, 6, 7, 8, 9].map((i) => line(i, 'Utsumi Kaoru')),
  }), (prompt) => {
    const id = (name: string) => Number(new RegExp('^(\\d+)\\. ' + name + ' \\|', 'm').exec(prompt)?.[1])
    const together = ['Utsumi Kaoru', 'Fujinaka'].map(id)
    return [{ ids: together, person: true, style: 'low', main: true, read: '' }, ...everyone(prompt).filter(({ ids }) => !together.includes(ids[0]!))]
  })
  const chapter = xhtml(`<h2>Chương 1</h2><p>Cô Utsumi Kaoru tới gặp ông Fujinaka. Ông Fujinaka mời cô Utsumi Kaoru ngồi. Cô Utsumi Kaoru nhìn ông Fujinaka.</p>
    <p>Utsumi Kaoru hỏi: “Chuyện gì vậy?”</p><p>“Địa điểm.” Fujinaka trả lời ngay tắp lự. “Xác được tìm thấy trên đường.”</p><p>“Vậy sao?”</p><p>${LAST}</p>`)
  await addBook(page, buildEpub({ title: 'Trên Cầu', docs: [chapter] }), 'Trên Cầu')
  await openBook(page)
  await enable(page)
  await listenAll(page)
  await expect.poll(() => scripts(page)).toBe(1)
  expect([prompts.length, rosters.length]).toEqual([1, 1])
  // Đưa dữ liệu về dạng của bản cũ: Fujinaka bị gộp vào Kaoru.
  await page.evaluate(() => new Promise<void>((resolve) => {
    const open = indexedDB.open('jin-reader')
    open.onsuccess = () => {
      const tx = open.result.transaction(['meta', 'scripts'], 'readwrite')
      const each = (name: string, change: (row: any) => any) => {
        tx.objectStore(name).openCursor().onsuccess = (event) => {
          const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result
          if (!cursor) return
          cursor.update(change(cursor.value))
          cursor.continue()
        }
      }
      each('scripts', (row) => ({ ...row, version: 4 }))
      each('meta', (row) => row.value?.roster
        ? { ...row, value: { ...row.value, version: 5, styles: { 'Utsumi Kaoru': 'low', Fujinaka: 'low' }, roster: { ...row.value.roster, aliases: { Fujinaka: 'Utsumi Kaoru' } } } }
        : row)
      tx.oncomplete = () => { open.result.close(); resolve() }
    }
  }))
  await page.reload()
  await expect(page.locator('article .chapter-title').first()).toBeVisible()
  await expect.poll(() => [prompts.length, rosters.length]).toEqual([2, 2])
  expect(prompts[1]).toContain('Fujinaka (chắc chắn)|“Địa điểm.”')
  const after = await listenAll(page)
  const voiceOf = (text: string) => after.find((s) => s.text.startsWith(text))!.voice
  expect(voiceOf('“Địa điểm')).toContain('Nam Minh')
  expect(voiceOf('“Xác được')).toContain('Nam Minh')
  expect(voiceOf('“Chuyện gì')).toContain('Hoài My Thêm')
})

test('dùng model mạnh trước, hết lượt trong ngày thì chuyển sang model nhanh', async ({ page }) => {
  await stubVoices(page)
  const used: string[] = []
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request()
    if (request.url().includes('/models?')) {
      const names = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
      return asJson(route, 200, { models: names.map((name) => ({ name: `models/${name}`, supportedGenerationMethods: ['generateContent'] })) })
    }
    const model = /models\/([^:]+):/.exec(request.url())![1]!
    used.push(model)
    const body = request.postDataJSON()
    if (body.systemInstruction.parts[0].text.includes('lập bảng nhân vật')) return replyWith({ characters: everyone(body.contents[0].parts[0].text) })(route)
    if (model === 'gemini-3.8-flash') return asJson(route, 429, { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } })
    return replyWith(answer)(route)
  })
  await page.goto('/')
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  await openAi(page)
  const dialog = page.getByRole('dialog', { name: 'Nhận diện bằng AI' })
  await dialog.getByLabel('Khóa API Gemini').fill(KEY)
  await dialog.getByRole('button', { name: 'Bật', exact: true }).click()
  await expect(dialog.getByText('gemini-3.8-flash')).toBeVisible()
  await page.keyboard.press('Escape')
  await listenAll(page)
  await expect.poll(() => scripts(page)).toBe(1)
  expect(used).toEqual(['gemini-3.8-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'])
})

test('tự quét khi thêm truyện: gom lô, lưu lại, xóa rồi thêm lại không gọi nữa, đi theo sao lưu', async ({ page, browser }) => {
  await stubVoices(page)
  const { prompts, rosters } = await fakeGemini(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Nhận diện bằng AI' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nhận diện bằng AI' })
  await dialog.getByLabel('Khóa API Gemini').fill(KEY)
  await dialog.getByRole('button', { name: 'Bật', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: /Tự quét khi thêm/ })).not.toBeChecked()
  await dialog.getByRole('checkbox', { name: /Tự quét khi thêm/ }).check()
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/ai-dialog.png' })

  await addBook(page, book(5), 'Trên Cầu')
  const done = page.getByRole('button', { name: 'Đã quét AI: Trên Cầu' })
  await expect(done).toBeVisible({ timeout: 15_000 })
  expect([await scripts(page), prompts.length, rosters.length]).toEqual([5, 1, 1])
  await done.click()
  await expect(page.getByRole('dialog', { name: /Quét AI/ })).toContainText('Đã xong 5/5 chương')
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/scan.png' })
  await page.keyboard.press('Escape')

  // Nghe từ đầu tới cuối cũng không gọi thêm.
  await openBook(page)
  await page.keyboard.press('l')
  await expect.poll(async () => (await spoken(page)).filter((s) => s.text === LAST).length).toBe(5)
  await page.goto('/#/')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  await page.getByRole('button', { name: 'Tạo bản sao lưu' }).click()
  const file = await (await download).path()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Xóa Trên Cầu' }).click()
  await page.getByRole('button', { name: 'Xóa truyện' }).click()
  await expect(page.getByRole('button', { name: 'Xóa Trên Cầu' })).toBeHidden()
  await addBook(page, book(5), 'Trên Cầu')
  await expect(done).toBeVisible({ timeout: 15_000 })
  expect([prompts.length, rosters.length]).toEqual([1, 1])

  const other = await (await browser.newContext()).newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  await other.getByTestId('restore-input').setInputFiles({ name: 'sao-luu.zip', mimeType: 'application/zip', buffer: readFileSync(file) })
  await expect(other.getByText(/Đã khôi phục 1 truyện/)).toBeVisible()
  expect(await scripts(other)).toBe(5)
  await other.close()
})

test('quét nền hết lượt giữa chừng: giữ phần đã xong, lần mở sau làm nốt; cảnh bị từ chối không làm mất cả lô', async ({ page }) => {
  let mode: 'refuse' | 'quota' | 'ok' = 'refuse'
  const { prompts } = await fakeGemini(page, (route) => {
    const prompt: string = route.request().postDataJSON().contents[0].parts[0].text
    if (mode === 'quota') return asJson(route, 429, { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } })
    if (mode === 'ok') return answerAll(route)
    // Lô có chương 1 thì bị từ chối; tách ra tới phần không có nó thì trả lời, rồi hết lượt.
    if (prompt.includes('Cảnh cấm')) return asJson(route, 200, { promptFeedback: { blockReason: 'SAFETY' } })
    mode = 'quota'
    return answerAll(route)
  })
  const filler = '<p>' + 'Mưa rơi mãi trên mái ngói cũ. '.repeat(190) + '</p>'
  const docs = [1, 2, 3, 4].map((i) => xhtml(`<h2>Chương ${i}</h2><p>${i === 1 ? 'Cảnh cấm.' : 'Trời quang.'}</p><p>Trần Bình An nói: “Trời sắp mưa rồi.”</p><p>“Lại đây ngay.”</p>${filler}`))
  await page.goto('/')
  await page.getByRole('button', { name: 'Nhận diện bằng AI' }).click()
  await page.getByLabel('Khóa API Gemini').fill(KEY)
  await page.getByRole('button', { name: 'Bật', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Tắt và xóa khóa' })).toBeVisible()
  await page.keyboard.press('Escape')
  await addBook(page, buildEpub({ title: 'Trên Cầu', docs }), 'Trên Cầu')
  await page.getByRole('button', { name: 'Quét AI: Trên Cầu' }).click()
  const dialog = page.getByRole('dialog', { name: /Quét AI/ })
  await expect(dialog).toContainText('sẽ được gửi tới Google')
  await dialog.getByRole('button', { name: 'Bắt đầu quét' }).click()
  await expect(dialog).toContainText('Đã hết phần lượt dành cho quét nền', { timeout: 15_000 })
  await expect(dialog).toContainText('Đã xong 2/4 chương')
  const asked = prompts.length

  // Sang ngày mới: hạn mức có lại.
  mode = 'ok'
  await page.evaluate(() => new Promise<void>((resolve) => {
    const open = indexedDB.open('jin-reader')
    open.onsuccess = () => {
      const tx = open.result.transaction('meta', 'readwrite')
      for (const key of ['aiPausedUntil', 'aiStrongPausedUntil', 'aiUsage']) tx.objectStore('meta').delete(key)
      tx.oncomplete = () => { open.result.close(); resolve() }
    }
  }))
  await page.reload()
  await expect(page.getByRole('button', { name: 'Đã quét AI: Trên Cầu' })).toBeVisible({ timeout: 15_000 })
  expect(prompts.length).toBeLessThanOrEqual(asked + 2)
  expect(prompts.slice(asked).join()).not.toContain('Cảnh cấm')
})
