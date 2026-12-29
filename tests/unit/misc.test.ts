import { expect, it } from 'vitest'
import { fingerprint } from '../../src/lib/importer'
import { findLast, formatMinutes, readingStats } from '../../src/lib/reader/position'
import { searchToc, toSearchable } from '../../src/lib/reader/toc-search'
import { contrastRatio, customPalette } from '../../src/lib/color'
import { defaultSettings, parseSettings, THEMES } from '../../src/lib/settings.svelte'

const toc = toSearchable([1, 12, 120, 1200].map((n, chapter) => ({ title: `Chương ${n}: Đại chiến`, chapter, depth: 0 })))

it('tìm chương không dấu và ưu tiên đúng số', () => {
  expect(searchToc(toc, 'dai chien')).toHaveLength(4)
  expect(searchToc(toc, '12').map((e) => e.chapter)).toEqual([1, 2, 3])
  expect(searchToc(toc, 'chuong 120')[0]!.chapter).toBe(2)
  expect(searchToc(toc, 'xyz')).toHaveLength(0)
})

it('tính tiến độ', () => {
  const stats = readingStats([1000, 1000, 2000], { chapter: 1, offset: 500 }, 900)
  expect(stats).toMatchObject({ chapterRatio: 0.5, bookRatio: 0.375, minutesLeft: 3 })
  expect(readingStats([0], { chapter: 0, offset: 0 }, 900).bookRatio).toBe(0)
  expect(formatMinutes(0)).toBe('sắp hết truyện')
})

it('findLast tìm nhị phân', () => {
  expect(findLast([1, 3, 5], (n) => n <= 4)).toBe(3)
  expect(findLast([1, 3, 5], (n) => n <= 0)).toBeUndefined()
})

it('setting hỏng quay về giá trị an toàn', () => {
  expect(parseSettings({ fontSize: 999, theme: 'constructor', lineHeight: 'x', indent: true })).toEqual({
    ...defaultSettings(),
    fontSize: 34,
    indent: true,
  })
  expect(parseSettings(null)).toEqual(defaultSettings())
})

it('fingerprint ổn định và khác nhau theo nội dung', () => {
  const a = new Uint8Array([1, 2, 3])
  expect(fingerprint(a)).toBe(fingerprint(a.slice()))
  expect(fingerprint(a)).not.toBe(fingerprint(new Uint8Array([1, 2, 4])))
  expect(fingerprint(a)).toMatch(/^[\w-]+$/)
})

it('độ tương phản màu', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21)
  expect(contrastRatio('#777777', '#777777')).toBe(1)
  expect(customPalette('#102030', '#eeeeee')['color-scheme']).toBe('dark')
  expect(customPalette('#fafafa', '#111111')['color-scheme']).toBe('light')
})

it('setting mới: chỉ nhận màu và chế độ hợp lệ', () => {
  const parsed = parseSettings({ theme: 'custom', customBg: 'url(x)', customInk: '#ABCDEF', mode: 'bay' })
  expect(parsed).toMatchObject({ theme: 'custom', customBg: defaultSettings().customBg, customInk: '#ABCDEF', mode: 'scroll' })
})

it('màu ô mẫu khớp với app.css', async () => {
  const css = await import('node:fs').then((fs) => fs.readFileSync('src/app.css', 'utf8'))
  for (const [name, { sample }] of Object.entries(THEMES)) {
    const start = name === 'light' ? css.indexOf(':root {') : css.indexOf(`:root[data-theme='${name}']`)
    const block = css.slice(start, css.indexOf('}', start))
    expect(block).toContain(`--bg: ${sample[0]};`)
    expect(block).toContain(`--ink: ${sample[1]};`)
  }
})
