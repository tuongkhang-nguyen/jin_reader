import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { novel } from '../fixtures'
import { addBook, lineText, openBook, openPaged, readPage, settle } from './helpers'

/** Bôi đen bằng chuột một đoạn văn đang thấy trên màn hình. */
async function selectParagraph(page: Page, starts: string) {
  const box = await page.evaluate((text) => {
    const p = [...document.querySelectorAll('article p')].find((el) => el.textContent!.startsWith(text))!
    const rects = [...p.getClientRects()]
    const last = document.createRange()
    last.selectNodeContents(p)
    const end = [...last.getClientRects()].at(-1)!
    return { x: rects[0]!.left + 1, y: rects[0]!.top + 12, x2: end.right - 1, y2: end.top + end.height / 2 }
  }, starts)
  await page.mouse.move(box.x, box.y)
  await page.mouse.down()
  await page.mouse.move(box.x2, box.y2, { steps: 6 })
  await page.mouse.up()
  return box
}
const painted = (page: Page, name: string) =>
  page.evaluate((key) => [...(CSS.highlights.get(key) ?? [])].map((r) => (r as Range).toString().trim().slice(0, 22)), name)

test('tìm trong truyện: không dấu, nhảy tới đúng chỗ, tô kết quả', async ({ page }) => {
  await addBook(page, novel(40, 10))
  await openBook(page)
  await page.keyboard.press('Control+f')
  const box = page.getByRole('searchbox', { name: 'Tìm trong truyện' })
  await box.fill('doan 7 cua chuong 33')
  await expect(page.getByText('Tìm thấy 1 chỗ')).toBeVisible()
  await page.getByRole('listitem').filter({ hasText: 'Đoạn 7 của chương 33' }).getByRole('button').click()
  await expect.poll(() => lineText(page)).toContain('Đoạn 7 của chương 33')
  await expect.poll(() => painted(page, 'mark-found')).toEqual(['Đoạn 7 của chương 33'])
  await page.keyboard.press('/')
  await box.fill('thieu nien')
  await expect(page.getByText('Tìm thấy 400 chỗ')).toBeVisible()
  await box.fill('không hề có')
  await expect(page.getByText('Không tìm thấy trong truyện này.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(box).toBeHidden()
})

test('tô sáng, ghi chú, sửa màu, xuất file, còn nguyên sau khi tải lại và đổi cỡ chữ', async ({ page }) => {
  await addBook(page)
  await openBook(page)
  await selectParagraph(page, 'Đoạn 2 ')
  await page.getByRole('button', { name: 'Ghi chú', exact: true }).click()
  await page.getByRole('textbox', { name: 'Nội dung ghi chú' }).fill('Câu hay <b>quá</b>')
  await page.getByRole('button', { name: 'Lưu ghi chú' }).click()
  await expect.poll(() => painted(page, 'mark-yellow')).toEqual(['Đoạn 2 của chương 1: g'])
  await expect.poll(() => painted(page, 'mark-note')).toHaveLength(1)
  await page.reload()
  await expect.poll(() => painted(page, 'mark-yellow')).toEqual(['Đoạn 2 của chương 1: g'])
  for (let i = 0; i < 4; i++) await page.keyboard.press('+')

  const spot = await page.evaluate(() => {
    const rect = [...(CSS.highlights.get('mark-yellow') as unknown as Set<Range>)][0]!.getClientRects()[0]!
    return { x: rect.left + 40, y: rect.top + rect.height / 2 }
  })
  await page.mouse.click(spot.x, spot.y)
  await page.getByRole('button', { name: 'Tô màu Lam' }).click()
  await expect.poll(() => painted(page, 'mark-blue')).toHaveLength(1)
  await expect(page.getByRole('button', { name: 'Tô màu Lam' })).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.click(550, 700)

  await page.keyboard.press('t')
  await page.getByRole('tab', { name: 'Ghi chú' }).click()
  await expect(page.getByText('Câu hay <b>quá</b>')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Xuất ra file Markdown' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('Kiếm Lai - ghi chú.md')
  expect(readFileSync(await file.path(), 'utf8')).toContain('> Đoạn 2 của chương 1')
  await page.getByRole('button', { name: 'Xóa ghi chú' }).click()
  await expect(page.getByText('Chưa có ghi chú')).toBeVisible()
  await expect.poll(() => painted(page, 'mark-blue')).toEqual([])
})

test('dấu trang ở cả hai chế độ đọc', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 })
  await addBook(page)
  await openPaged(page)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(300)
  const target = (await readPage(page)).first
  const button = page.getByRole('button', { name: 'Dấu trang', exact: true })
  await page.keyboard.press('b')
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('n')
  await settle(page)
  await page.keyboard.press('t')
  await page.getByRole('tab', { name: 'Dấu trang' }).click()
  await page.getByRole('dialog', { name: 'Mục lục' }).getByRole('listitem').getByRole('button').first().click()
  await expect.poll(async () => (await readPage(page)).first).toBe(target)
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('b')
  await expect(button).toHaveAttribute('aria-pressed', 'false')
})

test('nghe đọc: đọc lần lượt, tự lật, sang chương, tạm dừng, dừng', async ({ page }) => {
  // Giọng giả đọc rất nhanh, để kiểm tra luồng mà không phụ thuộc giọng của máy.
  await page.addInitScript(() => {
    const STOP = 'Đoạn 3 của chương 2'
    const w = window as unknown as { spoken: string[]; hold: boolean }
    w.spoken = []
    w.hold = false
    let timer = 0
    const fake = {
      speaking: false, pending: false,
      getVoices: () => [{ name: 'Giọng thử', lang: 'vi-VN', voiceURI: 'thu', default: true, localService: true }],
      addEventListener() {},
      cancel() { clearTimeout(timer); fake.speaking = false },
      speak(u: SpeechSynthesisUtterance) {
        w.spoken.push(u.text)
        fake.speaking = true
        // Dừng ở đây, nếu không giọng giả đọc hết truyện trước khi test kịp bấm tạm dừng.
        w.hold = !w.spoken.slice(0, -1).some((t) => t.startsWith(STOP)) && u.text.startsWith(STOP)
        if (!w.hold) timer = window.setTimeout(() => { fake.speaking = false; u.onend?.(new Event('end') as SpeechSynthesisEvent) }, 15)
      },
    }
    Object.defineProperty(window, 'speechSynthesis', { value: fake })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { voice = null; constructor(public text: string) {} } })
  })
  await page.setViewportSize({ width: 700, height: 700 })
  await addBook(page, novel(3, 12))
  await openPaged(page)
  await page.keyboard.press('l')
  const bar = page.getByRole('group', { name: 'Nghe đọc' })
  await expect(bar).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.some((t) => t.startsWith('Đoạn 3 của chương 2')))).toBe(true)
  await bar.getByRole('button', { name: 'Tạm dừng' }).click()
  const spoken = await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)
  expect(spoken[0]).toBe('Chương 1: Gió nổi 1')
  const paragraphs = spoken.filter((t) => t.startsWith('Đoạn')).map((t) => t.slice(0, 20))
  expect(new Set(paragraphs).size).toBe(paragraphs.length)
  expect(paragraphs.slice(0, 12)).toEqual(Array.from({ length: 12 }, (_, i) => `Đoạn ${i + 1} của chương 1: gió`.slice(0, 20)))
  // Trang đang mở phải chứa câu vừa đọc.
  const last = spoken.at(-1)!
  // Trang có thể còn đang trượt lúc bấm tạm dừng.
  await expect.poll(async () => (await readPage(page)).paragraphs.some((p) => p.includes(last.slice(0, 20))), { timeout: 2000 }).toBe(true)
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.length)).toBe(spoken.length)
  await bar.getByRole('button', { name: 'Hẹn giờ tắt' }).click()
  await expect(bar.getByRole('button', { name: 'Tự tắt sau 15 phút' })).toBeVisible()
  await bar.getByRole('button', { name: 'Nghe tiếp' }).click()
  await expect(page.getByTestId('stats')).toContainText('Truyện 100%', { timeout: 15_000 })
  await expect(bar).toBeHidden()
  expect(await painted(page, 'mark-speaking')).toEqual([])
})

test('thống kê ghi thời gian đọc thật, không tính lúc để yên', async ({ page }) => {
  await page.clock.install()
  await addBook(page)
  await openBook(page)
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('ArrowRight')
    await page.clock.runFor(30_000)
  }
  await page.clock.runFor(20 * 60_000) // Bỏ máy đó 20 phút.
  await page.goto('/#/stats')
  await expect(page.getByRole('heading', { name: 'Thống kê đọc' })).toBeVisible()
  await expect(page.locator('p.text-5xl')).toHaveText(/^[45] phút$/)
  await expect(page.getByText('1 ngày')).toBeVisible()
  await expect(page.getByRole('img', { name: /: [45] phút/ })).toHaveCount(1)
  await expect(page.getByRole('listitem').filter({ hasText: 'Kiếm Lai' })).toBeVisible()
})
