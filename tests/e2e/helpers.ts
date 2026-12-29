import { expect, type Page } from '@playwright/test'
import { novel } from '../fixtures'

export const epub = (name: string, data: Uint8Array) => ({ name, mimeType: 'application/epub+zip', buffer: Buffer.from(data) })

export async function addBook(page: Page, data = novel(12), title = 'Kiếm Lai') {
  await page.goto('/')
  await page.locator('input[accept^=".epub"]').setInputFiles(epub('truyen.epub', data))
  await expect(page.getByText(`Đã thêm “${title}”.`)).toBeVisible({ timeout: 30_000 })
}

export const openBook = async (page: Page) => {
  await page.locator('li a[href^="#/read/"]').first().click()
  await expect(page.locator('article .chapter-title').first()).toBeVisible()
}

/** Đoạn văn nằm ở dòng đang đọc. */
export const lineText = (page: Page) =>
  page.evaluate(() => {
    const visible = [...document.querySelectorAll('article p')].filter((el) => el.getClientRects().length)
    const p = visible.filter((el) => el.getBoundingClientRect().top <= 96).at(-1)
    return p?.textContent?.slice(0, 24)
  })

export const settle = (page: Page) => page.waitForTimeout(700)
export const scrollTo = (page: Page, chapter: number, text: string) =>
  page.evaluate(
    ([c, t]) => {
      const p = [...document.querySelectorAll(`article[data-chapter="${c}"] p`)].find((el) => el.textContent!.startsWith(t!))!
      document.querySelector('main')!.scrollTop += p.getBoundingClientRect().top - 90
    },
    [String(chapter), text],
  )

export async function openSettings(page: Page, tab: 'Chữ' | 'Trang' | 'Màu') {
  await page.keyboard.press('s')
  await page.getByRole('tab', { name: tab }).click()
}

export async function openPaged(page: Page) {
  await openBook(page)
  await openSettings(page, 'Trang')
  await page.getByRole('radio', { name: 'Lật trang' }).check({ force: true })
  await page.keyboard.press('Escape')
  await expect(page.locator('.page-track article .chapter-title').first()).toBeVisible()
  await page.waitForTimeout(300)
}

export interface PageView {
  /** Chữ đầu tiên trên trang. */
  first: string
  paragraphs: string[]
  /** Lề trái của từng mảnh chữ so với khung trang. */
  lefts: number[]
  overflow: number
}

/** Những gì người đọc thực sự thấy trên trang đang mở. */
export const readPage = (page: Page): Promise<PageView> =>
  page.evaluate(() => {
    const box = document.querySelector('.reading')!.getBoundingClientRect()
    const seen: string[] = []
    const lefts = new Set<number>()
    let overflow = 0
    for (const p of document.querySelectorAll('.page-track :is(p, h2)')) {
      for (const rect of p.getClientRects()) {
        if (rect.left < box.left - 2 || rect.left > box.right - 2) continue
        if (seen.at(-1) !== p.textContent) seen.push(p.textContent!)
        lefts.add(Math.round((rect.left - box.left) * 10) / 10)
        overflow = Math.max(overflow, rect.bottom - box.bottom)
      }
    }
    return { first: seen[0] ?? '', paragraphs: seen, lefts: [...lefts], overflow }
  })
