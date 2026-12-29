import { expect, test, type Page } from '@playwright/test'
import { novel, sentence } from '../fixtures'
import { addBook, openPaged, openSettings, readPage, settle } from './helpers'

const chapterOf = (text: string) => Number(/chương (\d+):/i.exec(text)?.[1])
const slide = (page: Page) => page.waitForTimeout(280)

test('lật hết truyện: không sót đoạn nào, cột không lệch, lui lại đúng trang', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 })
  await addBook(page, novel(4, 14))
  await openPaged(page)
  const seen: string[] = []
  const firsts: string[] = []
  for (let i = 0; i < 80; i++) {
    const view = await readPage(page)
    expect(view.lefts).toEqual([0])
    expect(view.overflow).toBeLessThan(2)
    firsts.push(view.first)
    for (const text of view.paragraphs) if (seen.at(-1) !== text) seen.push(text)
    if (view.paragraphs.includes('Hết truyện')) break
    await page.keyboard.press('ArrowRight')
    await slide(page)
  }
  const expected = [1, 2, 3, 4].flatMap((c) => Array.from({ length: 14 }, (_, p) => sentence(c, p + 1)))
  expect(seen.map((t) => t.trim()).filter((t) => t.startsWith('Đoạn'))).toEqual(expected)
  await expect(page.getByTestId('stats')).toContainText('Truyện 100%')

  // Đã ở cuối: lật tiếp thì đứng yên và hiện thanh công cụ.
  await page.keyboard.press('ArrowRight')
  await slide(page)
  expect((await readPage(page)).paragraphs).toContain('Hết truyện')
  for (const first of firsts.slice(0, -1).reverse()) {
    await page.keyboard.press('ArrowLeft')
    await slide(page)
    expect((await readPage(page)).first).toBe(first)
  }
})

test('giữ chỗ đang đọc khi đổi chữ, xoay màn hình, đổi cách đọc và tải lại', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 })
  await addBook(page)
  await openPaged(page)
  await page.keyboard.press('n')
  await settle(page)
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await slide(page)
  const target = (await readPage(page)).first
  expect(chapterOf(target)).toBe(2)
  const stillThere = async () => expect((await readPage(page)).paragraphs).toContain(target)

  for (let i = 0; i < 8; i++) await page.keyboard.press('+')
  await settle(page)
  await stillThere()
  await page.setViewportSize({ width: 390, height: 780 })
  await settle(page)
  await stillThere()
  await page.setViewportSize({ width: 1280, height: 720 })
  await settle(page)
  await stillThere()
  expect((await readPage(page)).lefts).toHaveLength(2)
  for (let i = 0; i < 8; i++) await page.keyboard.press('-')
  await settle(page)
  await stillThere()
  await page.reload()
  await settle(page)
  await stillThere()

  await openSettings(page, 'Trang')
  await page.getByRole('radio', { name: 'Cuộn dọc' }).check({ force: true })
  await settle(page)
  const visible = await page.evaluate(
    (text) => [...document.querySelectorAll('article p')].some((p) => {
      const rect = p.getBoundingClientRect()
      return p.textContent === text && rect.bottom > 0 && rect.top < 300
    }),
    target,
  )
  expect(visible).toBe(true)
  await page.getByRole('radio', { name: 'Lật trang' }).check({ force: true })
  await settle(page)
  await stillThere()
})

test('chạm mép, cuộn chuột, đầu và cuối chương, lui qua ranh giới chương', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 })
  await addBook(page)
  await openPaged(page)
  const stats = page.getByTestId('stats')
  await page.mouse.click(650, 350)
  await expect(stats).toContainText('Trang 2/')
  await expect(page.getByRole('banner')).toHaveCSS('opacity', '0')
  await page.mouse.click(50, 350)
  await expect(stats).toContainText('Trang 1/')
  await page.mouse.click(350, 350)
  await expect(page.getByRole('banner')).toHaveCSS('opacity', '1')
  await page.mouse.wheel(0, 120)
  await expect(stats).toContainText('Trang 2/')
  await page.keyboard.press('End')
  await expect(stats).toContainText(/Trang (\d+)\/\1 /)
  await page.keyboard.press('Space')
  await expect(stats).toContainText('Trang 1/')
  expect(chapterOf((await readPage(page)).first)).toBeGreaterThan(0)
  await expect(page.getByRole('contentinfo')).toContainText('Chương 2')
  await page.keyboard.press('Shift+Space')
  await expect(page.getByRole('contentinfo')).toContainText('Chương 1')
  await expect(stats).toContainText(/Trang (\d+)\/\1 /)
})

test('vuốt cảm ứng: trang đi theo ngón tay, vuốt ngắn thì trả lại', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await addBook(page)
  await openPaged(page)
  const cdp = await context.newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y = 400) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })
  const swipe = async (from: number, to: number, pause = 0) => {
    await touch('touchStart', from)
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', from + ((to - from) * i) / 8)
      await page.waitForTimeout(12)
    }
    await page.waitForTimeout(pause)
  }
  const shift = () => page.locator('.page-track').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)
  const stats = page.getByTestId('stats')

  const before = await shift()
  await swipe(330, 130)
  expect(Math.abs((await shift()) - before + 200)).toBeLessThan(6)
  await touch('touchEnd')
  await expect(stats).toContainText('Trang 2/')
  await slide(page)

  await swipe(200, 150, 200)
  await touch('touchEnd')
  await slide(page)
  await expect(stats).toContainText('Trang 2/')
  expect((await readPage(page)).lefts).toEqual([0])

  await swipe(80, 300)
  await touch('touchEnd')
  await expect(stats).toContainText('Trang 1/')
  await page.touchscreen.tap(360, 400)
  await expect(stats).toContainText('Trang 2/')
  await context.close()
})

test('ảnh tải chậm không làm nhảy trang', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 })
  await addBook(page)
  await openPaged(page)
  await page.keyboard.press('n')
  await settle(page)
  await expect(page.locator('article[data-chapter="1"] img')).toHaveJSProperty('complete', true)
  await page.keyboard.press('ArrowRight')
  await slide(page)
  const before = await readPage(page)
  // Giả lập ảnh lớn hiện ra ở trang trước.
  await page.locator('article[data-chapter="1"] img').evaluate((img: HTMLImageElement) => {
    img.style.height = '500px'
    img.dispatchEvent(new Event('load'))
  })
  await slide(page)
  expect((await readPage(page)).paragraphs).toContain(before.first)
})
