import { expect, test, type Page } from '@playwright/test'
import { addBook, openBook } from './helpers'

/** Giọng giả đọc mãi không xong, để thanh nghe đọc luôn hiện. */
const listen = async (page: Page) => {
  await page.addInitScript(() => {
    const voices = [{ name: 'Giọng Thử', lang: 'vi-VN', localService: true, voiceURI: 'thu', default: true }]
    Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, pending: false, getVoices: () => voices, addEventListener: () => {}, cancel: () => {}, speak: (u: SpeechSynthesisUtterance) => u.onstart?.(new Event('start') as SpeechSynthesisEvent) } })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { voice = null; constructor(public text: string) {} } })
  })
  await addBook(page)
  await openBook(page)
  await page.keyboard.press('l')
  const bar = page.getByRole('group', { name: 'Nghe đọc' })
  await expect(bar).toBeVisible()
  return bar
}

test('thanh nghe đọc: kéo tới đâu cũng được, nhớ chỗ, không ra khỏi màn hình, đặt lại được', async ({ page }) => {
  const bar = await listen(page)
  const box = async () => (await bar.boundingBox())!
  const first = await box()
  const reset = bar.getByRole('button', { name: 'Đặt lại vị trí mặc định' })
  await expect(reset).toBeHidden()

  // Kéo từ ngay trên nút tạm dừng: thanh di chuyển, còn nút không bị bấm.
  // Hiệu ứng mở truyện còn phủ lên trang thì chuột chưa chạm được vào thanh; hover() chờ tới lúc chạm được.
  await bar.getByRole('button', { name: 'Tạm dừng' }).hover()
  const pause = (await bar.getByRole('button', { name: 'Tạm dừng' }).boundingBox())!
  const [x, y] = [pause.x + pause.width / 2, pause.y + pause.height / 2]
  const drag = async (dx: number, dy: number) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 6 })
    await page.mouse.up()
  }
  await drag(-200, -300)
  await expect(reset).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Tạm dừng' })).toBeVisible()
  const moved = await box()
  expect(moved.y).toBeLessThan(first.y - 250)
  expect(moved.x).toBeLessThan(first.x - 100)

  // Thu nhỏ cửa sổ rồi mở lại app: vẫn đúng chỗ, vẫn nằm trọn trong màn hình.
  await page.reload()
  await page.setViewportSize({ width: 390, height: 600 })
  await expect(page.locator('article').first()).toBeVisible()
  await page.keyboard.press('l')
  await expect(bar).toBeVisible()
  const small = await box()
  expect(small.x).toBeGreaterThanOrEqual(0)
  expect(small.x + small.width).toBeLessThanOrEqual(390)

  // Phím mũi tên trên tay nắm cũng di chuyển được.
  await bar.getByRole('button', { name: /Di chuyển thanh/ }).press('ArrowDown')
  expect((await box()).y).toBeCloseTo(small.y + 16, 0)

  await page.setViewportSize({ width: 1100, height: 800 })
  await reset.click()
  await expect(reset).toBeHidden()
  const back = await box()
  expect(back.x).toBeCloseTo(first.x, 0)
  expect(back.y).toBeCloseTo(first.y, 0)
  // Nút vẫn bấm được bình thường.
  await bar.getByRole('button', { name: 'Tạm dừng' }).click()
  await expect(bar.getByRole('button', { name: 'Nghe tiếp' })).toBeVisible()
  await bar.screenshot({ path: 'test-results/bar.png' })

  // Thu gọn như cuốn sách: chỗ mặc định của thanh nằm trong lòng sách.
  await page.keyboard.press('c')
  const book = (await page.locator('.book').boundingBox())!
  const inside = await box()
  expect(inside.y + inside.height).toBeLessThan(book.y + book.height)
  expect(inside.x).toBeGreaterThan(book.x)
  expect(inside.x + inside.width).toBeLessThan(book.x + book.width)
  await page.screenshot({ path: 'test-results/compact-listen.png' })
})
