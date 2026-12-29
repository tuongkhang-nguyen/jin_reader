import { expect, test, type Page } from '@playwright/test'
import { addBook, lineText, openBook, openPaged, openSettings, readPage, scrollTo, settle } from './helpers'

const frame = async (page: Page) => (await page.locator('.book').boundingBox())!
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/compact-${name}.png` })

test('thu gọn khi cuộn dọc: sách nằm giữa, giữ chỗ đang đọc, nhớ lựa chọn', async ({ page }) => {
  await addBook(page)
  await openBook(page)
  await settle(page)
  await scrollTo(page, 0, (await page.locator('article[data-chapter="0"] p').nth(12).textContent())!.slice(0, 20))
  await settle(page)
  const stats = page.getByTestId('stats')
  const before = await stats.textContent()
  await page.keyboard.press('c')
  await settle(page)

  const box = await frame(page)
  expect(box.width).toBe(380)
  expect(box.height).toBe(560)
  expect(box.x + box.width / 2).toBeCloseTo(550, 0)
  expect(box.y + box.height / 2).toBeCloseTo(400, 0)
  // Đổi khung không phải là đọc thêm: phần trăm truyện gần như đứng yên.
  const book = (text: string | null) => Number(/Truyện ([\d,]+)%/.exec(text ?? '')![1]!.replace(',', '.'))
  expect(Math.abs(book(await stats.textContent()) - book(before))).toBeLessThan(0.3)

  // Thanh công cụ nằm trọn trong sách, ẩn đi thì không ló ra ngoài.
  const header = page.locator('header[data-bar]')
  await page.mouse.click(550, 400)
  await settle(page)
  if ((await header.evaluate((el) => getComputedStyle(el).opacity)) === '0') await page.mouse.click(550, 400)
  await settle(page)
  const bar = (await header.boundingBox())!
  expect(bar.x).toBeCloseTo(box.x, 0)
  expect(bar.y).toBeCloseTo(box.y, 0)
  expect(bar.width).toBeCloseTo(box.width, 0)
  await shot(page, 'scroll')

  // Lăn chuột ngoài sách vẫn cuộn được.
  const top = () => page.locator('main').evaluate((el) => el.scrollTop)
  const from = await top()
  await page.mouse.move(40, 400)
  await page.mouse.wheel(0, 300)
  await expect.poll(top).toBeGreaterThan(from + 200)

  await page.reload()
  await expect(page.locator('article .chapter-title').first()).toBeVisible()
  expect((await frame(page)).width).toBeCloseTo(box.width, 0)
  await page.getByRole('button', { name: 'Thu gọn như cuốn sách' }).click()
  await settle(page)
  expect((await page.locator('main').boundingBox())!.width).toBe(1100)
  expect(await lineText(page)).toBeTruthy()
})

test('thu gọn khi lật trang: hai trang như sách mở, chữ không tràn, chỉnh được cỡ', async ({ page }) => {
  await addBook(page)
  await openPaged(page)
  await page.keyboard.press('ArrowRight')
  await settle(page)
  const reading = (await readPage(page)).first
  await page.keyboard.press('c')
  await settle(page)
  await expect(page.locator('.reading.spread')).toBeVisible()
  const box = await frame(page)
  expect(box).toMatchObject({ width: 760, height: 560 })
  expect((await readPage(page)).paragraphs).toContain(reading)
  await shot(page, 'spread')

  // Lật hết vài trang: không mảnh chữ nào tràn khỏi trang, cột không lệch dần.
  for (let i = 0; i < 5; i++) {
    const seen = await readPage(page)
    expect(seen.overflow).toBeLessThanOrEqual(1)
    expect(seen.lefts.length).toBeLessThanOrEqual(2)
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(300)
  }
  // Bấm khoảng trống hai bên cũng lật.
  const at = (await readPage(page)).first
  await page.mouse.click(box.x + box.width + 20, 400)
  await settle(page)
  expect((await readPage(page)).first).not.toBe(at)
  await page.mouse.click(box.x - 20, 400)
  await settle(page)
  expect((await readPage(page)).first).toBe(at)

  // Kéo góc để đổi cỡ: sách vẫn ở giữa, vẫn hai trang, không mất chỗ đang đọc.
  const drag = async (dx: number, dy: number) => {
    const now = await frame(page)
    const [x, y] = [now.x + now.width + 6, now.y + now.height + 6]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 5 })
    await page.mouse.up()
    await settle(page)
    return frame(page)
  }
  const small = await drag(-90, -70)
  expect(small).toMatchObject({ width: 580, height: 420 })
  expect(small.x + small.width / 2).toBeCloseTo(550, 0)
  await expect(page.locator('.reading.spread')).toBeVisible()
  expect((await readPage(page)).paragraphs).toContain(at)
  expect((await readPage(page)).overflow).toBeLessThanOrEqual(1)
  await shot(page, 'small')
  // Kéo quá đà thì dừng ở cỡ lớn nhất vừa cửa sổ, rồi ở cỡ nhỏ nhất.
  expect(await drag(400, 300)).toMatchObject({ width: 1052, height: 752 })
  expect(await drag(-500, -390)).toMatchObject({ width: 560, height: 360 })

  // Phím cộng chỉ đổi cỡ chữ của sách thu gọn.
  const size = () => page.locator('.reading').evaluate((el) => getComputedStyle(el).fontSize)
  expect(await size()).toBe('16px')
  await page.keyboard.press('+')
  expect(await size()).toBe('17px')
  await page.keyboard.press('c')
  expect(await size()).toBe('19px')
  await page.keyboard.press('c')

  await openSettings(page, 'Trang')
  await page.getByLabel('Bề rộng trang sách').fill('380')
  await shot(page, 'settings')
  await page.getByLabel('Hai trang trên màn hình rộng').uncheck()
  await page.getByLabel('Chiều cao sách').fill('560')
  await page.keyboard.press('Escape')
  await settle(page)
  await expect(page.locator('.reading.spread')).toHaveCount(0)
  const single = await frame(page)
  expect(single.width).toBeLessThan(single.height)
  expect((await readPage(page)).overflow).toBeLessThanOrEqual(1)
  await shot(page, 'single')

  // Màu tối và ngụy trang.
  await openSettings(page, 'Màu')
  await page.getByRole('radio', { name: 'Đen' }).check({ force: true })
  await page.keyboard.press('Escape')
  await shot(page, 'oled')
  await page.keyboard.press('g')
  await settle(page)
  await shot(page, 'disguise')
})

test('màn hình nhỏ thì không thu gọn', async ({ page }) => {
  await addBook(page)
  await openBook(page)
  await page.keyboard.press('c')
  await settle(page)
  await page.setViewportSize({ width: 390, height: 800 })
  await settle(page)
  expect((await page.locator('main').boundingBox())!.width).toBe(390)
  await expect(page.getByRole('button', { name: 'Thu gọn như cuốn sách' })).toHaveCount(0)
  // Mở rộng cửa sổ lại thì sách thu gọn như cũ.
  await page.setViewportSize({ width: 1100, height: 800 })
  await settle(page)
  expect((await frame(page)).width).toBe(380)
})
