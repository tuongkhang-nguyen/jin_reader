import { expect, test, type Page } from '@playwright/test'
import { buildEpub, page as xhtml } from '../fixtures'
import { readFileSync } from 'node:fs'
import { addBook, openBook } from './helpers'
import { FILES, STORE, urlOf } from '../../src/lib/ai-voice/model'

interface Spoken { text: string; voice: string; pitch: number; rate: number; volume: number }
type Fake = Window & { spoken: Spoken[]; broken: string; brokenOnce: boolean }

const story = [
  'Hôm ấy, thiếu nữ Tô Uyển Nhi gặp Trần Bình An trên cầu.',
  'Trần Bình An nói: “Trời sắp mưa rồi.”',
  '“Vậy thì về thôi.” Tô Uyển Nhi thì thầm.',
  'Trần Bình An gật đầu. Hắn mở ô ra.',
  'Hai người đi dọc bờ sông.',
]
const book = (chapters: number) =>
  buildEpub({
    title: 'Trên Cầu',
    docs: Array.from({ length: chapters }, (_, i) => xhtml(`<h2>Chương ${i + 1}</h2>${story.map((p) => `<p>${p}</p>`).join('')}`)),
  })

async function fakeVoices(page: Page, names: string[]) {
  await page.addInitScript((list) => {
    const w = window as unknown as Fake
    w.spoken = []
    w.broken = ''
    let timer = 0
    const voices = list.map((name) => ({ name, lang: name.includes('English') ? 'en-US' : 'vi-VN', localService: !name.includes('Online'), voiceURI: name, default: false }))
    const fake = {
      speaking: false, pending: false, getVoices: () => voices, addEventListener: () => {},
      cancel: () => { clearTimeout(timer); fake.speaking = false },
      speak(u: SpeechSynthesisUtterance) {
        fake.speaking = true
        const failed = !!w.broken && !!u.voice?.name.includes(w.broken)
        if (failed && w.brokenOnce) w.broken = ''
        if (!failed) w.spoken.push({ text: u.text, voice: u.voice?.name ?? '', pitch: u.pitch, rate: u.rate, volume: u.volume })
        timer = window.setTimeout(() => {
          fake.speaking = false
          if (failed) u.onerror?.({ error: 'network' } as SpeechSynthesisErrorEvent)
          else u.onend?.(new Event('end') as SpeechSynthesisEvent)
        }, 30)
      },
    }
    Object.defineProperty(window, 'speechSynthesis', { value: fake })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { voice = null; constructor(public text: string) {} } })
  }, names)
}

const heard = (page: Page) => page.evaluate(() => (window as unknown as Fake).spoken)
async function listenToEnd(page: Page) {
  await page.evaluate(() => { (window as unknown as Fake).spoken = [] })
  await page.keyboard.press('l')
  await expect(page.getByRole('group', { name: 'Nghe đọc' })).toBeVisible()
  await expect.poll(async () => (await heard(page)).at(-1)?.text).toBe('Hai người đi dọc bờ sông.')
  await expect(page.getByRole('group', { name: 'Nghe đọc' })).toBeHidden()
  return Object.fromEntries((await heard(page)).map((item) => [item.text, item]))
}

/** Giọng AI giả: coi như model đã tải, "đọc" mỗi câu bằng một tiếng ngắn, ghi lại câu nào giọng nào. */
async function fakeAiVoices(page: Page) {
  await page.route(/engine\.worker-.*\.js/, (route) => route.fulfill({
    contentType: 'text/javascript',
    headers: { 'cross-origin-embedder-policy': 'require-corp' },
    body: `self.onmessage = ({ data }) => {
      if (data.type === 'load') postMessage({ type: 'loaded' })
      if (data.type !== 'say') return
      if (data.text.includes('Hỏng')) return postMessage({ type: 'failed', id: data.id, message: 'thử' })
      const samples = new Int16Array(4410)
      setTimeout(() => postMessage({ type: 'audio', id: data.id, samples }), 20)
      new BroadcastChannel('fake-ai').postMessage({ text: data.text, voice: data.voice })
    }`,
  }))
  await page.goto('/')
  await page.evaluate(async ({ store, urls }) => {
    const cache = await caches.open(store)
    for (const url of urls) await cache.put(url, new Response(''))
  }, { store: STORE, urls: FILES.map(([path]) => urlOf(path)) })
  await page.addInitScript(() => {
    const w = window as unknown as Fake
    new BroadcastChannel('fake-ai').onmessage = ({ data }) => w.spoken.push({ ...data, pitch: 1, rate: 1, volume: 1 })
  })
}

const EDGE = ['Microsoft An - Vietnamese (Vietnam)', 'Microsoft Hoài My Online (Natural) - Vietnamese (Vietnam)', 'Microsoft Nam Minh Online (Natural) - Vietnamese (Vietnam)']

test('có giọng nam và nữ thì mỗi nhân vật một giọng, thì thầm thì nói nhỏ', async ({ page }) => {
  await fakeVoices(page, EDGE)
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  const lines = await listenToEnd(page)
  // Quét nhân vật xong giữa chừng không được làm đọc lại hay bỏ câu nào.
  expect((await heard(page)).map((item) => item.text)).toEqual([
    'Chương 1', 'Hôm ấy, thiếu nữ Tô Uyển Nhi gặp Trần Bình An trên cầu.', 'Trần Bình An nói:', '“Trời sắp mưa rồi.”',
    '“Vậy thì về thôi.”', 'Tô Uyển Nhi thì thầm.', 'Trần Bình An gật đầu. Hắn mở ô ra.', 'Hai người đi dọc bờ sông.',
  ])
  expect(lines['Trần Bình An nói:']!.voice).toContain('Hoài My')
  expect(lines['“Trời sắp mưa rồi.”']!.voice).toContain('Nam Minh')
  const whisper = lines['“Vậy thì về thôi.”']!
  expect(whisper.voice).toContain('Hoài My')
  expect(whisper.pitch).not.toBe(1)
  expect(whisper.volume).toBeLessThan(1)
})

test('chỉ có một giọng thì đổi cao độ; tắt đi thì đọc một giọng như cũ', async ({ page }) => {
  await fakeVoices(page, EDGE.slice(0, 1))
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  const lines = await listenToEnd(page)
  const [man, woman] = [lines['“Trời sắp mưa rồi.”']!.pitch, lines['“Vậy thì về thôi.”']!.pitch]
  expect(man).toBeLessThan(0.9)
  expect(woman).toBeGreaterThan(1.4)
  expect(lines['Hai người đi dọc bờ sông.']!.pitch).toBe(1)

  await page.keyboard.press('s')
  await page.getByRole('tab', { name: 'Nghe' }).click()
  await page.getByRole('checkbox', { name: /Đổi giọng theo nhân vật/ }).uncheck()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ArrowLeft')
  await page.locator('main').evaluate((el) => (el.scrollTop = 0))
  const plain = await listenToEnd(page)
  expect(Object.values(plain).every((item) => item.pitch === 1)).toBe(true)
})

test('chọn giọng cho nhân vật, nghe thử, nhớ sau khi tải lại; giọng online hỏng thì vẫn đọc tiếp', async ({ page }) => {
  await fakeVoices(page, EDGE)
  await addBook(page, book(6), 'Trên Cầu')
  await openBook(page)
  const openCast = async () => {
    await page.keyboard.press('s')
    await page.getByRole('tab', { name: 'Nghe' }).click()
    await page.getByRole('button', { name: 'Chọn giọng cho nhân vật' }).click()
  }
  await openCast()
  const dialog = page.getByRole('dialog', { name: 'Giọng nhân vật' })
  await expect(dialog.getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByText('6 câu thoại')).toHaveCount(2)
  const choice = dialog.getByRole('combobox', { name: 'Giọng của Trần Bình An' })
  await expect(choice.locator('option').first()).toHaveText('Tự động: Nam')
  await choice.selectOption('Bà già')
  await dialog.getByRole('button', { name: 'Nghe thử giọng của Trần Bình An' }).click()
  await expect.poll(async () => (await heard(page)).at(-1)?.voice).toContain('Hoài My')
  await dialog.getByRole('searchbox').fill('uyen')
  await expect(dialog.getByRole('listitem')).toHaveCount(1)

  await page.reload()
  await expect(page.locator('article .chapter-title').first()).toBeVisible()
  await openCast()
  await expect(choice).toHaveValue('oldWoman')
  await choice.selectOption('')
  await page.keyboard.press('Escape')

  await page.evaluate(() => { (window as unknown as Fake).broken = 'Nam Minh' })
  await page.keyboard.press('l')
  await expect.poll(async () => (await heard(page)).some((item) => item.text === '“Trời sắp mưa rồi.”')).toBe(true)
  await expect(page.getByText(/chưa phản hồi|không phản hồi|mất mạng/)).toHaveCount(0)
})

test('giọng online chỉ lỗi thoáng qua thì vẫn được dùng tiếp', async ({ page }) => {
  await fakeVoices(page, EDGE)
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  await page.evaluate(() => Object.assign(window, { broken: 'Nam Minh', brokenOnce: true }))
  const lines = await listenToEnd(page)
  expect(lines['“Trời sắp mưa rồi.”']!.voice).toContain('Nam Minh')
})

async function chooseVoice(page: Page, style?: string) {
  await page.keyboard.press('s')
  await page.getByRole('tab', { name: 'Nghe' }).click()
  await page.getByRole('button', { name: 'Chọn giọng cho nhân vật' }).click()
  const choice = page.getByRole('combobox', { name: 'Giọng của Trần Bình An' })
  if (style) await choice.selectOption(style)
  return choice
}

test('giọng đã chọn đi theo file sao lưu', async ({ page, browser }) => {
  await addBook(page, book(2), 'Trên Cầu')
  await openBook(page)
  await chooseVoice(page, 'Ông già')
  await page.goto('/#/')
  await page.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Tạo bản sao lưu' }).click()
  const buffer = readFileSync(await (await download).path())

  const other = await (await browser.newContext({ locale: 'vi-VN' })).newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  await other.getByTestId('restore-input').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer })
  await expect(other.getByText('Đã khôi phục 1 truyện')).toBeVisible()
  await other.getByRole('button', { name: 'Đóng', exact: true }).click()
  await openBook(other)
  await expect(await chooseVoice(other)).toHaveValue('oldMan')
  await other.context().close()
})

test('chỉnh tốc độ ngay trên thanh nghe, câu đang đọc đổi theo, không tràn màn hình nhỏ', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await fakeVoices(page, EDGE)
  await addBook(page, book(6), 'Trên Cầu')
  await openBook(page)
  await page.keyboard.press('l')
  const bar = page.getByRole('group', { name: 'Nghe đọc' })
  await bar.getByRole('button', { name: 'Tốc độ đọc 1×' }).click()
  for (let i = 0; i < 3; i++) await bar.getByRole('button', { name: 'Đọc nhanh hơn' }).click()
  await expect(bar.getByRole('button', { name: 'Tốc độ đọc 1,3×' })).toBeVisible()
  await page.keyboard.press(']')
  await expect(bar.getByRole('button', { name: 'Tốc độ đọc 1,4×' })).toBeVisible()
  const box = (await bar.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(320)
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/rate.png' })
  await expect.poll(async () => (await heard(page)).at(-1)?.rate).toBeGreaterThan(1.3)
  await page.reload()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jin-reader:settings')!).voiceRate)).toBe(1.4)
})

test('giọng online kẹt không báo lỗi thì tự đọc lại; hỏng hẳn thì chỉ người dùng giọng đó đổi tạm', async ({ page }) => {
  await fakeVoices(page, [...EDGE, 'Microsoft Andrew Multilingual Online (Natural) - English', 'Microsoft Ava Multilingual Online (Natural) - English'])
  await page.addInitScript(() => {
    const real = speechSynthesis.speak
    let stuck = false
    speechSynthesis.speak = function (utterance) {
      // Câu đầu tiên của Nam Minh không bao giờ phát ra tiếng, cũng không báo lỗi.
      if (!stuck && utterance.voice?.name.includes('Nam Minh')) stuck = true
      else real.call(this, utterance)
    }
  })
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  const lines = await listenToEnd(page)
  expect(lines['“Trời sắp mưa rồi.”']!.voice).toContain('Nam Minh')
  expect((await heard(page)).map((item) => item.text)).toHaveLength(8)

  const woman = lines['“Vậy thì về thôi.”']!.voice
  await page.evaluate(() => { (window as unknown as Fake).broken = 'Nam Minh' })
  await page.locator('main').evaluate((el) => (el.scrollTop = 0))
  const after = await listenToEnd(page)
  expect(after['“Trời sắp mưa rồi.”']!.voice).not.toContain('Nam Minh')
  expect(after['“Vậy thì về thôi.”']!.voice).toBe(woman)
})

test('câu chỉ có dấu được bỏ qua, dấu ba chấm đầu câu không đưa cho giọng đọc', async ({ page }) => {
  await fakeVoices(page, [...EDGE, 'Microsoft Ava Multilingual Online (Natural) - English'])
  const lines = ['Lan nhìn anh.', '“……”', '“... Vâng.” Lan đáp.', '***', 'Hai người đi dọc bờ sông.']
  const file = buildEpub({ title: 'Trên Cầu', docs: [xhtml(`<h2>Chương 1</h2>${lines.map((p) => `<p>${p}</p>`).join('')}`)] })
  await addBook(page, file, 'Trên Cầu')
  await openBook(page)
  await listenToEnd(page)
  expect((await heard(page)).map((item) => item.text)).toEqual(['Chương 1', 'Lan nhìn anh.', '“Vâng.”', 'Lan đáp.', 'Hai người đi dọc bờ sông.'])
})

test('giọng kẹt hẳn thì trong vài giây đã đọc bằng giọng khác, các câu sau không phải chờ lại', async ({ page }) => {
  await fakeVoices(page, [...EDGE, 'Microsoft Andrew Multilingual Online (Natural) - English', 'Microsoft Ava Multilingual Online (Natural) - English'])
  await page.addInitScript(() => {
    const real = speechSynthesis.speak
    const w = window as unknown as { tries: number[] }
    w.tries = []
    speechSynthesis.speak = function (utterance) {
      if (utterance.voice?.name.includes('Nam Minh')) w.tries.push(performance.now())
      else {
        if (w.tries.length === 2) w.tries.push(performance.now())
        real.call(this, utterance)
      }
    }
  })
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  await page.keyboard.press('l')
  await expect.poll(async () => (await heard(page)).at(-1)?.text, { timeout: 15_000 }).toBe('Hai người đi dọc bờ sông.')
  const tries = await page.evaluate(() => (window as unknown as { tries: number[] }).tries)
  expect(tries).toHaveLength(3)
  expect(tries[2]! - tries[0]!).toBeLessThan(6500)
})

test('giọng báo bắt đầu rồi im thì gọi lại sớm, vẫn đúng giọng đó', async ({ page }) => {
  await fakeVoices(page, EDGE)
  await page.addInitScript(() => {
    const real = speechSynthesis.speak
    const w = window as unknown as { asks: number[] }
    w.asks = []
    speechSynthesis.speak = function (utterance) {
      const man = utterance.voice?.name.includes('Nam Minh')
      if (man) w.asks.push(performance.now())
      setTimeout(() => {
        utterance.onstart?.(new Event('start') as SpeechSynthesisEvent)
        if (!man || w.asks.length !== 2) utterance.onboundary?.(new Event('boundary') as SpeechSynthesisEvent)
      }, 5)
      if (!man || w.asks.length !== 2) real.call(this, utterance)
    }
  })
  await addBook(page, book(2), 'Trên Cầu')
  await openBook(page)
  await page.keyboard.press('l')
  await expect.poll(async () => (await heard(page)).filter((item) => item.text === 'Hai người đi dọc bờ sông.').length, { timeout: 15_000 }).toBe(2)
  const asks = await page.evaluate(() => (window as unknown as { asks: number[] }).asks)
  expect(asks).toHaveLength(3)
  expect(asks[2]! - asks[1]!).toBeLessThan(2400)
})

test('giọng hay khựng thì sau vài lần đổi hẳn sang giọng khác, không bắt chờ mãi', async ({ page }) => {
  await fakeVoices(page, [...EDGE, 'Microsoft Andrew Multilingual Online (Natural) - English', 'Microsoft Ava Multilingual Online (Natural) - English'])
  await page.addInitScript(() => {
    const real = speechSynthesis.speak
    const w = window as unknown as { asks: number }
    w.asks = 0
    speechSynthesis.speak = function (utterance) {
      // Nam Minh lần nào cũng im ở lượt đầu, gọi lại mới nói.
      if (utterance.voice?.name.includes('Nam Minh') && ++w.asks % 2) return
      setTimeout(() => utterance.onboundary?.(new Event('boundary') as SpeechSynthesisEvent), 5)
      real.call(this, utterance)
    }
  })
  await addBook(page, book(5), 'Trên Cầu')
  await openBook(page)
  await page.keyboard.press('l')
  await expect.poll(async () => (await heard(page)).filter((item) => item.text === 'Hai người đi dọc bờ sông.').length, { timeout: 25_000 }).toBe(5)
  const men = (await heard(page)).filter((item) => item.text === '“Trời sắp mưa rồi.”').map((item) => item.voice)
  expect(men).toHaveLength(5)
  expect(men.slice(0, 2).every((voice) => voice.includes('Nam Minh'))).toBe(true)
  // Không có giọng nam Việt nào khác thì đọc tạm bằng giọng Việt còn lại, không mượn giọng nước ngoài.
  expect(men.slice(2).every((voice) => voice.includes('Vietnamese') && !voice.includes('Nam Minh'))).toBe(true)
})

test('giọng người kể kẹt hẳn thì giọng Việt khác kể thay, không dừng giữa chừng', async ({ page }) => {
  await fakeVoices(page, [...EDGE, 'Microsoft Ava Multilingual Online (Natural) - English'])
  await page.addInitScript(() => {
    const real = speechSynthesis.speak
    // Hoài My đọc được vài câu rồi im hẳn, không báo lỗi.
    let left = 3
    speechSynthesis.speak = function (utterance) {
      if (!utterance.voice?.name.includes('Hoài My') || left-- > 0) real.call(this, utterance)
    }
  })
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  await page.keyboard.press('l')
  await expect.poll(async () => (await heard(page)).at(-1)?.text, { timeout: 20_000 }).toBe('Hai người đi dọc bờ sông.')
  const list = await heard(page)
  expect(list.at(-1)!.voice).toContain('Nam Minh')
  expect(new Set(list.map(({ text }) => text)).size).toBe(8)
  expect(list.some(({ voice }) => voice.includes('Multilingual'))).toBe(false)
})

test('mọi giọng cùng mất kết nối vài giây thì tự chờ rồi đọc tiếp đúng câu đang dở', async ({ page }) => {
  await fakeVoices(page, EDGE.slice(1))
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  await page.evaluate(() => { (window as unknown as Fake).broken = 'Online' })
  await page.keyboard.press('l')
  await expect(page.getByText(/App đang thử lại và sẽ tự đọc tiếp/)).toBeVisible()
  await page.waitForTimeout(2500)
  expect(await heard(page)).toHaveLength(0)
  await expect(page.getByRole('button', { name: 'Tạm dừng' })).toBeVisible()
  await page.evaluate(() => { (window as unknown as Fake).broken = '' })
  await expect.poll(async () => (await heard(page)).at(-1)?.text, { timeout: 15_000 }).toBe('Hai người đi dọc bờ sông.')
  const list = await heard(page)
  expect(list[0]!.text).toBe('Chương 1')
  expect(list).toHaveLength(8)
  // Có mạng lại thì ai về giọng nấy, không phải đọc tạm nữa.
  expect(list.at(-1)!.voice).toContain('Hoài My')
  expect(list.find(({ text }) => text === '“Trời sắp mưa rồi.”')!.voice).toContain('Nam Minh')
})

test('mất mạng hẳn thì tạm dừng tại chỗ, bấm nghe tiếp là đọc lại', async ({ page, context }) => {
  await fakeVoices(page, EDGE.slice(1))
  await addBook(page, book(1), 'Trên Cầu')
  await openBook(page)
  await page.evaluate(() => { (window as unknown as Fake).broken = 'Online' })
  await context.setOffline(true)
  await page.keyboard.press('l')
  await expect(page.getByText(/Đang mất mạng/)).toBeVisible()
  await context.setOffline(false)
  await page.evaluate(() => { (window as unknown as Fake).broken = '' })
  await page.getByRole('button', { name: 'Nghe tiếp' }).click()
  await expect.poll(async () => (await heard(page)).at(-1)?.text).toBe('Hai người đi dọc bờ sông.')
})

test('câu trước: đang ở đầu chương thì lùi sang cuối chương trước, bấm liền nhiều lần vẫn đúng', async ({ page }) => {
  await fakeVoices(page, EDGE)
  await addBook(page, book(3), 'Trên Cầu')
  await openBook(page)
  // Giọng đọc mãi không xong, để biết chắc đang ở câu nào.
  await page.evaluate(() => {
    speechSynthesis.speak = (u) => void (window as unknown as Fake).spoken.push({ text: u.text, voice: '', pitch: 1, rate: 1, volume: 1 })
  })
  await page.keyboard.press('n')
  await expect(page.getByTestId('stats')).toContainText('Truyện 33')
  await page.keyboard.press('l')
  const last = async () => (await heard(page)).at(-1)?.text
  await expect.poll(last).toBe('Chương 2')
  const back = page.getByRole('button', { name: 'Câu trước' })
  await back.click()
  await expect.poll(last).toBe('Hai người đi dọc bờ sông.')
  // Trang cũng phải lùi theo.
  await expect(page.locator('article[data-chapter="0"] p').last()).toBeInViewport()
  await back.click()
  await expect.poll(last).toBe('Trần Bình An gật đầu. Hắn mở ô ra.')
  await page.getByRole('button', { name: 'Câu sau' }).click()
  await page.getByRole('button', { name: 'Câu sau' }).click()
  await expect.poll(last).toBe('Chương 2')

  // Bấm ba lần liền, khi chương trước còn chưa tải xong.
  await back.evaluate((el: HTMLElement) => { for (let i = 0; i < 3; i++) el.click() })
  await expect.poll(last).toBe('Tô Uyển Nhi thì thầm.')
  // Đầu truyện thì đứng ở câu đầu, không lỗi.
  await back.evaluate((el: HTMLElement) => { for (let i = 0; i < 12; i++) el.click() })
  await expect.poll(last).toBe('Chương 1')
  await expect(page.getByRole('button', { name: 'Tạm dừng' })).toBeVisible()
})

test.describe('có giọng AI', () => {
  // Service worker sẽ trả phần chạy model thật thay cho bản giả.
  test.use({ serviceWorkers: 'block' })

  test('truyện Nhật: tên được phiên âm khi đọc, sửa được cách đọc, nhân vật chính có giọng riêng', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 })
    await fakeVoices(page, [...EDGE, 'Microsoft Andrew Multilingual Online (Natural) - English', 'Microsoft Ava Multilingual Online (Natural) - English'])
    await fakeAiVoices(page)
    const lines = [
      'Kazuma nói: “Đi thôi, Megumi-san.”', 'Megumi đáp: “Chờ em một chút.” Cô đỏ mặt.', 'Kyousuke nói: “Tới Akihabara nhé.”',
      'Kazuma nói: “Được rồi.” Hắn cười.', 'Megumi nói: “Vâng.” Cô gật đầu.', 'Kyousuke nói: “Nhanh lên.”', 'Hai người đi dọc bờ sông.',
    ]
    const data = buildEpub({ title: 'Trên Cầu', docs: [1, 2, 3].map((i) => xhtml(`<h2>Chương ${i}</h2>${lines.map((p) => `<p>${p}</p>`).join('')}`)) })
    await addBook(page, data, 'Trên Cầu')
    await openBook(page)
    const all = async () => {
      await page.evaluate(() => { (window as unknown as Fake).spoken = [] })
      await page.locator('main').evaluate((el) => (el.scrollTop = 0))
      await page.keyboard.press('l')
      await expect.poll(async () => (await heard(page)).filter((s) => s.text === 'Hai người đi dọc bờ sông.').length).toBeGreaterThan(0)
      await page.keyboard.press('Escape')
      return heard(page)
    }
    await chooseVoice(page)
    const dialog = page.getByRole('dialog', { name: 'Giọng nhân vật' })
    await expect(dialog.getByRole('heading', { name: 'Nhân vật chính' })).toBeVisible()
    await page.keyboard.press('Escape')
    const before = await all()
    const texts = before.map((s) => s.text)
    expect(texts).toContain('Ca-du-ma nói:')
    expect(texts).toContain('“Đi thôi, Mê-gu-mi xan.”')
    expect(before.some((s) => s.voice.includes('Multilingual'))).toBe(false)
    await expect(page.locator('article p').first()).toHaveText(lines[0]!) // Chữ trên trang không đổi.
    const voiceOf = (list: Spoken[], text: string) => list.find((s) => s.text === text)!.voice
    expect(new Set(['“Đi thôi, Mê-gu-mi xan.”', '“Chờ em một chút.”', '“Tới A-ki-ha-ba-ra nhé.”'].map((text) => voiceOf(before, text))).size).toBe(3)
    const teller = voiceOf(before, 'Hai người đi dọc bờ sông.')
    expect(before.filter((s) => s.text.startsWith('“')).every((s) => s.voice !== teller)).toBe(true)

    // Đổi người kể sang giọng nam: nhân vật nam phải nhường giọng đó.
    await page.keyboard.press('s')
    await page.getByRole('tab', { name: 'Nghe' }).click()
    const narrator = page.getByRole('combobox', { name: 'Giọng người kể' })
    await expect(narrator.locator('option').first()).toHaveText('Tự động: Hoài My')
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/narrator.png' })
    await narrator.selectOption({ label: 'Nam Minh' })
    await page.getByRole('button', { name: 'Nghe thử giọng người kể' }).click()
    await expect.poll(async () => (await heard(page)).at(-1)?.voice).toContain('Nam Minh')
    await page.keyboard.press('Escape')
    const male = await all()
    expect(voiceOf(male, 'Hai người đi dọc bờ sông.')).toContain('Nam Minh')
    expect(male.filter((s) => s.text.startsWith('“')).some((s) => s.voice.includes('Nam Minh'))).toBe(false)

    await chooseVoice(page)
    await dialog.getByRole('button', { name: 'Tinh chỉnh giọng của Kazuma' }).click()
    const reading = dialog.getByRole('textbox', { name: /Cách đọc tên/ })
    await expect(reading).toHaveAttribute('placeholder', 'Ca-du-ma')
    await reading.fill('K@zu')
    await reading.press('Tab')
    await expect(dialog.getByText('Chỉ dùng chữ, dấu cách và gạch ngang.')).toBeVisible()
    await reading.fill('Ca-giu-ma')
    await reading.press('Tab')
    await dialog.getByRole('slider', { name: /Cao độ/ }).fill('-3')
    await dialog.getByRole('combobox', { name: 'Giọng', exact: true }).selectOption({ label: 'Quang Huy (AI)' })
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/cast.png' })
    await page.reload()
    await expect(page.locator('article .chapter-title').first()).toBeVisible()
    const after = await all()
    const mine = after.find((s) => s.text === '“Đi thôi, Mê-gu-mi xan.”')!
    expect(after.map((s) => s.text)).toContain('Ca-giu-ma nói:')
    expect(mine.voice).toBe('quang_huy')
  })

  test('giọng AI: mỗi nhân vật một giọng Việt, số viết thành chữ, hỏng giữa chừng thì đọc tiếp bằng giọng khác', async ({ page }) => {
    await fakeVoices(page, [...EDGE, 'Microsoft Brian Multilingual Online (Natural) - English'])
    await fakeAiVoices(page)
    const lines = [
      'Nishiguchi nói: “Vậy à.”', 'Yukawa đáp: “Tôi 35 tuổi.” Hắn cười.', 'Kusanagi nói: “Nhanh lên.”',
      'Nishiguchi hỏi: “Đi đâu?” Hắn cười.', 'Yukawa nói: “Ra biển.”', 'Kusanagi nói: “Được.” Hắn cười.', 'Hai người đi dọc bờ sông.',
    ]
    const make = (title: string, change = (line: string) => line) =>
      buildEpub({ title, docs: [1, 2, 3].map((i) => xhtml(`<h2>Chương ${i}</h2>${lines.map((p) => `<p>${change(p)}</p>`).join('')}`)) })
    await addBook(page, make('Trên Cầu'), 'Trên Cầu')
    await openBook(page)
    // Chờ quét xong nhân vật, nếu không cả chương được đọc bằng giọng tạm.
    await page.keyboard.press('s')
    await page.getByRole('tab', { name: 'Nghe' }).click()
    await page.getByRole('button', { name: 'Chọn giọng cho nhân vật' }).click()
    await expect(page.getByRole('combobox', { name: 'Giọng của Yukawa' })).toBeVisible()
    await page.keyboard.press('Escape')
    const heardLines = await listenToEnd(page)
    expect(Object.keys(heardLines)).toContain('“Tôi ba mươi lăm tuổi.”')
    const said = ['Vậy à', 'Nhanh lên', 'ba mươi lăm'].map((text) => Object.entries(heardLines).find(([line]) => line.includes(text))![1].voice)
    expect(new Set(said).size).toBe(3)
    expect(Object.values(heardLines).some(({ voice }) => voice.includes('Multilingual'))).toBe(false)

    await page.goto('/#/')
    await addBook(page, make('Truyện Hỏng', (line) => line.replaceAll('“', '“Hỏng ')), 'Truyện Hỏng')
    await page.getByRole('link', { name: /Truyện Hỏng/ }).first().click()
    await expect(page.locator('article .chapter-title').first()).toBeVisible()
    const rest = await listenToEnd(page)
    expect(Object.keys(rest).some((line) => line.includes('Ra biển'))).toBe(true)
    await expect(page.getByText(/Giọng AI bị lỗi trên máy này/)).toBeVisible()
  })
})
