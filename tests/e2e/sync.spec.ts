import { expect, test, type Browser, type Page } from '@playwright/test'
import { addBook, lineText, openBook, scrollTo, settle } from './helpers'

const SECRET = 'mật khẩu thử nghiệm 123'
const SERVER = 'http://localhost:4189'
test.use({ baseURL: SERVER })
// Các test dùng chung một máy chủ nên phải chạy lần lượt.
test.describe.configure({ mode: 'serial' })

const device = async (browser: Browser) => (await browser.newContext({ baseURL: SERVER, locale: 'vi-VN', viewport: { width: 1100, height: 800 } })).newPage()

async function connect(page: Page, password = SECRET) {
  await page.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  await page.getByLabel('Mật khẩu đồng bộ').fill(password)
  await page.getByRole('button', { name: 'Bật', exact: true }).click()
}
async function syncNow(page: Page) {
  await page.getByRole('button', { name: 'Sao lưu và đồng bộ' }).click()
  await page.getByRole('button', { name: 'Đồng bộ ngay' }).click()
  await expect(page.getByText(/Đồng bộ lần cuối/)).toBeVisible()
  await page.getByRole('button', { name: 'Đóng', exact: true }).click()
}

test('hai thiết bị: truyện, vị trí đọc, dấu trang, xung đột, gỡ và xóa hẳn', async ({ browser }) => {
  test.setTimeout(90_000)
  const pc = await device(browser)
  await addBook(pc)
  await connect(pc, 'sai mật khẩu hoàn toàn')
  await expect(pc.getByText('Sai mật khẩu đồng bộ.')).toBeVisible()
  await pc.getByLabel('Mật khẩu đồng bộ').fill(SECRET)
  await pc.getByRole('button', { name: 'Bật', exact: true }).click()
  await expect(pc.getByText('Đã bật đồng bộ.')).toBeVisible({ timeout: 15_000 })
  await pc.getByRole('button', { name: 'Đóng', exact: true }).click()

  await openBook(pc)
  await scrollTo(pc, 0, 'Đoạn 20 ')
  await settle(pc)
  await pc.keyboard.press('b')
  await pc.waitForTimeout(300)
  // Truyện mẫu không có lời thoại, nên ghi thẳng lựa chọn giọng như app vẫn ghi.
  await pc.evaluate(async () => {
    const bookId = location.hash.split('/').at(-1)!
    const at = Date.now()
    const open = indexedDB.open('jin-reader')
    const db = await new Promise<IDBDatabase>((done) => (open.onsuccess = () => done(open.result)))
    const tx = db.transaction(['casts', 'outbox', 'scripts', 'meta'], 'readwrite')
    // Kết quả AI cũng theo sang máy kia.
    tx.objectStore('scripts').put({ bookId, chapter: 2, version: 7, updatedAt: at, directions: [{ start: 3, end: 9, speaker: 'Lý Vân', tone: 'angry', level: 3, lift: -1, pace: 1, pause: 0 }] })
    tx.objectStore('meta').put({ key: `aicast:${bookId}`, value: { version: 7, styles: { 'Lý Vân': 'deep' }, readings: {}, votes: { 'Lý Vân': { m: 3, f: 0 } }, roster: { aliases: {}, outsiders: [], leads: ['Lý Vân'] }, updatedAt: at } })
    tx.objectStore('outbox').put({ key: `script/${bookId}_2`, kind: 'script', id: `${bookId}_2`, at })
    tx.objectStore('outbox').put({ key: `aicast/${bookId}`, kind: 'aicast', id: bookId, at })
    tx.objectStore('casts').put({ bookId, styles: { 'Lý Vân': 'deep' }, updatedAt: at })
    tx.objectStore('outbox').put({ key: `cast/${bookId}`, kind: 'cast', id: bookId, at })
    await new Promise((done) => (tx.oncomplete = done))
    db.close()
  })
  await pc.goto('/#/')
  await syncNow(pc)

  const phone = await device(browser)
  await phone.goto('/')
  await connect(phone)
  await expect(phone.getByText('Đã bật đồng bộ.')).toBeVisible({ timeout: 15_000 })
  await phone.getByRole('button', { name: 'Đóng', exact: true }).click()
  await phone.getByRole('button', { name: 'Tải Kiếm Lai' }).click()
  const fromAi = await phone.evaluate(async () => {
    const open = indexedDB.open('jin-reader')
    const db = await new Promise<IDBDatabase>((done) => (open.onsuccess = () => done(open.result)))
    const all = (store: string) => new Promise<any[]>((done) => {
      const request = db.transaction(store).objectStore(store).getAll()
      request.onsuccess = () => done(request.result)
    })
    const result = { script: (await all('scripts'))[0], cast: (await all('meta')).find(({ key }) => key.startsWith('aicast:'))?.value }
    db.close()
    return result
  })
  expect(fromAi.script).toMatchObject({ chapter: 2, version: 7, directions: [{ start: 3, end: 9, speaker: 'Lý Vân', tone: 'angry', level: 3, lift: -1 }] })
  expect(fromAi.cast.roster.leads).toEqual(['Lý Vân'])
  await openBook(phone)
  await expect.poll(() => lineText(phone)).toContain('Đoạn 20 của chương 1')
  await expect(phone.getByRole('button', { name: 'Dấu trang', exact: true })).toHaveAttribute('aria-pressed', 'true')

  expect(await phone.evaluate(async () => {
    const open = indexedDB.open('jin-reader')
    const db = await new Promise<IDBDatabase>((done) => (open.onsuccess = () => done(open.result)))
    const all = db.transaction('casts').objectStore('casts').getAll()
    const rows = await new Promise<{ styles: unknown }[]>((done) => (all.onsuccess = () => done(all.result)))
    db.close()
    return rows.map((row) => row.styles)
  })).toEqual([{ 'Lý Vân': 'deep' }])

  // Điện thoại đọc tiếp trong lúc máy tính cũng đang mở truyện ở chỗ cũ.
  await openBook(pc)
  await phone.keyboard.press('n')
  await settle(phone)
  await scrollTo(phone, 1, 'Đoạn 9 ')
  await settle(phone)
  await phone.goto('/#/')
  await syncNow(phone)
  await pc.evaluate(() => dispatchEvent(new Event('online')))
  await expect(pc.getByText('trên thiết bị khác')).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => lineText(pc)).toContain('Đoạn 20 của chương 1')
  await pc.getByRole('button', { name: 'Tới đó' }).click()
  await expect.poll(() => lineText(pc)).toContain('Đoạn 9 của chương 2')

  // Gỡ khỏi điện thoại thì vẫn tải lại được.
  await phone.getByRole('button', { name: 'Xóa Kiếm Lai' }).click()
  await phone.getByRole('button', { name: 'Gỡ khỏi máy này' }).click()
  await expect(phone.getByRole('button', { name: 'Tải Kiếm Lai' })).toBeVisible()
  await syncNow(phone)
  await phone.getByRole('button', { name: 'Tải Kiếm Lai' }).click()
  await phone.getByRole('button', { name: 'Xóa Kiếm Lai' }).click()
  await phone.getByRole('button', { name: 'Xóa hẳn' }).click()
  await syncNow(phone)
  await pc.goto('/#/')
  await syncNow(pc)
  await expect(pc.getByText('Thêm truyện để bắt đầu đọc')).toBeVisible()
  await Promise.all([pc.context().close(), phone.context().close()])
})

test('máy chủ từ chối yêu cầu sai', async ({ request }) => {
  const auth = { authorization: `Bearer ${encodeURIComponent(SECRET)}` }
  const post = (data: unknown, headers: Record<string, string> = auth) => request.post('/api/sync', { data: data as object, headers })
  expect((await post({ since: 0, changes: [] }, {})).status()).toBe(401)
  expect((await request.get('/api/files/abc')).status()).toBe(401)
  expect((await post({ since: 'x', changes: [] })).status()).toBe(400)
  expect((await post({ since: 0, changes: [{ kind: 'hack', id: 'a', at: 1, data: {} }] })).status()).toBe(400)
  expect((await post({ since: 0, changes: [{ kind: 'day', id: '../x', at: 1, data: {} }] })).status()).toBe(400)
  expect((await post({ since: 0, changes: [{ kind: 'day', id: 'big', at: 1, data: 'x'.repeat(70_000) }] })).status()).toBe(413)
  expect((await request.get('/api/files/khong-co', { headers: auth })).status()).toBe(404)
  // Bản ghi cũ đến muộn không được đè bản mới.
  await post({ since: 0, changes: [{ kind: 'day', id: 'lww', at: 2000, data: 'mới' }] })
  await post({ since: 0, changes: [{ kind: 'day', id: 'lww', at: 1000, data: 'cũ' }] })
  const body = (await (await post({ since: 0, changes: [] })).json()) as { changes: { id: string; data: unknown }[] }
  expect(body.changes.filter((c) => c.id === 'lww')).toEqual([expect.objectContaining({ data: 'mới' })])
  // Trang tĩnh vẫn được phục vụ kèm header bảo mật.
  const home = await request.get('/')
  expect(home.headers()['content-security-policy']).toContain("default-src 'self'")
})

test('nơi không có máy chủ đồng bộ thì báo rõ', async ({ page }) => {
  await page.goto('http://localhost:4179/')
  await connect(page)
  await expect(page.getByText('Địa chỉ này không có máy chủ đồng bộ.')).toBeVisible()
})
