import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { novel } from '../fixtures'
import { addBook, epub, lineText, openBook, openSettings, scrollTo, settle } from './helpers'

test('thêm truyện, đọc, tải lại vẫn đúng chỗ', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await addBook(page)
  await openBook(page)
  await expect(page.locator('article[data-chapter="0"] .chapter-title')).toHaveText('Chương 1: Gió nổi 1')
  await expect(page.locator('article[data-chapter="0"] h2:visible')).toHaveCount(1)
  await expect(page.locator('article[data-chapter="0"] [data-i]')).toHaveCSS('font-style', 'italic')
  await scrollTo(page, 0, 'Đoạn 20 ')
  await settle(page)
  await expect.poll(() => lineText(page)).toContain('Đoạn 20 của chương 1')
  await page.reload()
  await settle(page)
  await expect.poll(() => lineText(page)).toContain('Đoạn 20 của chương 1')
  await page.goBack().catch(() => {})
  await page.goto('/#/')
  await expect(page.getByText(/Đọc tiếp, \d+%/)).toBeVisible()
  expect(errors).toEqual([])
})

test('đổi setting không làm mất chỗ đang đọc và được ghi nhớ', async ({ page }) => {
  await addBook(page)
  await openBook(page)
  await page.keyboard.press('ArrowRight')
  await settle(page)
  await scrollTo(page, 1, 'Đoạn 15 ')
  await settle(page)
  await openSettings(page, 'Chữ')
  const size = page.getByRole('slider', { name: /Cỡ chữ/ })
  await size.focus()
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight')
  await page.getByRole('tab', { name: 'Trang' }).click()
  await page.getByRole('slider', { name: /Độ rộng/ }).fill('45')
  await settle(page)
  await expect.poll(() => lineText(page)).toContain('Đoạn 15 của chương 2')
  await page.getByRole('tab', { name: 'Chữ' }).click()
  for (let i = 0; i < 12; i++) await size.press('ArrowLeft')
  await settle(page)
  await expect.poll(() => lineText(page)).toContain('Đoạn 15 của chương 2')
  await page.getByRole('checkbox', { name: /Dọn định dạng/ }).uncheck()
  await settle(page)
  await expect.poll(() => lineText(page)).toContain('Đoạn 15 của chương 2')
  await page.getByRole('tab', { name: 'Màu' }).click()
  await page.getByRole('radio', { name: 'Đen' }).check({ force: true })
  await page.setViewportSize({ width: 420, height: 800 })
  await settle(page)
  await expect.poll(() => lineText(page)).toContain('Đoạn 15 của chương 2')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'oled')
  await expect(page.locator('main')).toBeVisible()
  await settle(page)
  await expect.poll(() => lineText(page)).toContain('Đoạn 15 của chương 2')
})

test('cuộn liền mạch qua nhiều chương, đủ thứ tự, không giật khi cuộn ngược', async ({ page }) => {
  await addBook(page, novel(12, 8))
  await openBook(page)
  const seen = new Set<string>()
  await page.mouse.move(500, 400)
  for (let i = 0; i < 60; i++) {
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(60)
    for (const c of await page.locator('article:not(:empty)').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.chapter!))) seen.add(c)
    if (await page.locator('.book-end').isVisible().catch(() => false)) if (/100%/.test((await page.getByTestId('stats').textContent())!)) break
  }
  expect(seen.size).toBe(12)
  await expect(page.getByTestId('stats')).toContainText('Truyện 100%')
  expect(await page.locator('article:not(:empty)').count()).toBeLessThan(9)
  const order = await page.locator('article').evaluateAll((els) => els.map((el) => Number((el as HTMLElement).dataset.chapter)))
  expect(order).toEqual([...order].sort((a, b) => a - b))

  // Mỗi lần lăn ngược 300px thì chữ trên màn hình phải dịch đúng 300px.
  await page.keyboard.press('ArrowLeft')
  await settle(page)
  for (let i = 0; i < 12; i++) {
    const moved = await page.evaluate(async () => {
      const main = document.querySelector('main')!
      const mark = [...document.querySelectorAll('article p')].find((p) => p.getBoundingClientRect().top > 100)!
      const before = mark.getBoundingClientRect().top
      main.scrollTop -= 300
      await new Promise((r) => setTimeout(r, 150))
      return mark.isConnected ? mark.getBoundingClientRect().top - before : 300
    })
    expect(Math.abs(moved - 300)).toBeLessThan(3)
  }
})

test('mục lục: tìm chương và nhảy tới; truyện 3000 chương', async ({ page }) => {
  test.setTimeout(60_000)
  const data = novel(3000, 6, 'Truyện Dài')
  const started = Date.now()
  await addBook(page, data, 'Truyện Dài')
  console.log(`import 3000 chương: ${Date.now() - started}ms`)
  await openBook(page)
  await page.getByRole('button', { name: 'Mục lục' }).click()
  expect(await page.locator('dialog.toc li').count()).toBeLessThan(60)
  await page.getByRole('searchbox').fill('gio noi 2500')
  const jump = Date.now()
  await page.getByRole('searchbox').press('Enter')
  await expect(page.locator('article[data-chapter="2499"] .chapter-title')).toBeInViewport()
  console.log(`nhảy tới chương 2500: ${Date.now() - jump}ms`)
  await page.getByRole('button', { name: 'Mục lục' }).click()
  await expect(page.locator('dialog.toc [aria-current]')).toHaveText('Chương 2500: Gió nổi 2500')
  await expect(page.locator('dialog.toc [aria-current]')).toBeInViewport()
})

test('sao lưu rồi khôi phục trên trình duyệt khác', async ({ page, browser }) => {
  await addBook(page)
  await openBook(page)
  await scrollTo(page, 0, 'Đoạn 20 ')
  await settle(page)
  await page.keyboard.press('b')
  await expect(page.getByRole('button', { name: 'Dấu trang', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/#/')
  await page.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Tạo bản sao lưu' }).click()
  const backup = readFileSync(await (await download).path())

  const other = await (await browser.newContext()).newPage()
  await other.goto('/')
  await other.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  await other.getByTestId('restore-input').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('hỏng') })
  await expect(other.getByText('Đây không phải file sao lưu')).toBeVisible()
  await other.getByTestId('restore-input').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: backup })
  await expect(other.getByText('Đã khôi phục 1 truyện')).toBeVisible()
  await other.getByRole('button', { name: 'Đóng', exact: true }).click()
  await other.getByText(/Đọc tiếp, \d+%/).click()
  await settle(other)
  await expect.poll(() => lineText(other)).toContain('Đoạn 20 của chương 1')
  await expect(other.getByRole('button', { name: 'Dấu trang', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await other.context().close()
})

test('trùng file, file hỏng, xóa truyện', async ({ page }) => {
  await addBook(page)
  const input = page.locator('input[accept^=".epub"]')
  await input.setInputFiles(epub('truyen.epub', novel(12)))
  await expect(page.getByText('đã có trong tủ sách')).toBeVisible()
  await input.setInputFiles(epub('hong.epub', new Uint8Array([1, 2, 3])))
  await expect(page.getByText('hong.epub: File này không phải epub hợp lệ.')).toBeVisible()
  await page.getByRole('button', { name: 'Xóa Kiếm Lai' }).click()
  await page.getByRole('button', { name: 'Xóa truyện' }).click()
  await expect(page.getByText('Thêm truyện để bắt đầu đọc')).toBeVisible()
})

test('mở và đọc được khi mất mạng', async ({ page, context }) => {
  await addBook(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await openBook(page)
  await expect(page.locator('article .chapter-title').first()).toHaveText('Chương 1: Gió nổi 1')
  // Font phải có sẵn trong bộ nhớ offline, gồm cả chữ có dấu tiếng Việt.
  const fonts = await page.evaluate(async () => {
    const faces = await document.fonts.load("19px 'Literata Variable'", 'Chươngở')
    return faces.map((face) => face.status)
  })
  expect(fonts.length).toBeGreaterThan(1)
  expect(new Set(fonts)).toEqual(new Set(['loaded']))
})

test('font tải xong đúng lúc vừa cuộn thì không bị kéo về chỗ cũ', async ({ page }) => {
  await addBook(page)
  await openBook(page)
  await settle(page)
  await scrollTo(page, 0, 'Đoạn 5 ')
  await settle(page)
  const top = await page.evaluate(() => {
    const main = document.querySelector('main')!
    main.scrollTop += 900
    const next = main.scrollTop
    document.fonts.dispatchEvent(new Event('loadingdone'))
    return next
  })
  await settle(page)
  expect(await page.evaluate(() => document.querySelector('main')!.scrollTop)).toBe(top)
})
