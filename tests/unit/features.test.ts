import { describe, expect, it } from 'vitest'
import type { Highlight, ReadingDay } from '../../src/lib/db'
import { cleanChapter } from '../../src/lib/epub/clean'
import { foldSameLength } from '../../src/lib/epub/text'
import { notesToMarkdown } from '../../src/lib/notes-export'
import { offsetAt, rangeBetween } from '../../src/lib/reader/range'
import { createMatcher, htmlToText } from '../../src/lib/reader/search-core'
import { chapterSentences, splitSentences } from '../../src/lib/reader/speaker'
import { DEFAULT_SPEED, formatDuration, readingSpeed, summarize } from '../../src/lib/stats'

const element = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

describe('tìm trong truyện', () => {
  const html = '<p>Một &amp; hai.</p><p>Thiếu niên <i>đứng</i> dưới mưa. Thiếu niên cười.</p>'
  const text = htmlToText(html)

  it('gõ không dấu tìm ra chữ có dấu, gõ có dấu thì phải đúng dấu', () => {
    expect(createMatcher('thieu nien')(text, 3, 10).map((h) => h.match)).toEqual(['Thiếu niên', 'Thiếu niên'])
    expect(createMatcher('THIẾU niên dung')(text, 3, 10)).toHaveLength(0)
    expect(createMatcher('thiếu niên đứng')(text, 3, 10)).toHaveLength(1)
    expect(createMatcher('thiêu niên')(text, 3, 10)).toHaveLength(0)
  })

  it('vị trí tìm thấy trỏ đúng chữ trên trang, kể cả khi trang đã dọn định dạng', () => {
    const [, second] = createMatcher('thieu nien')(text, 0, 10)
    const root = element(html)
    cleanChapter(root, '')
    expect(rangeBetween(root, second!.start, second!.end)?.toString()).toBe('Thiếu niên')
    expect(second!.before.endsWith('mưa. ')).toBe(true)
    expect(second!.after).toBe(' cười.')
  })

  it('không khớp vắt qua hai đoạn văn và tôn trọng giới hạn', () => {
    expect(createMatcher('hai. thieu')(text, 0, 10)).toHaveLength(0)
    expect(createMatcher('i')(text, 0, 2)).toHaveLength(2)
    expect(createMatcher('  ')(text, 0, 10)).toHaveLength(0)
  })

  it('bỏ dấu mà không đổi độ dài', () => {
    const sample = 'Đường Tăng ỮỰ ß İ 第十章 Ａ'
    expect(foldSameLength(sample)).toHaveLength(sample.length)
    expect(foldSameLength('Đường Tăng')).toBe('duong tang')
  })
})

it('đổi qua lại giữa vị trí ký tự và Range', () => {
  const root = element('<p>  Một <b>hai</b></p>\n<p>ba bốn</p>')
  const range = rangeBetween(root, 3, 8)!
  expect(range.toString().replace(/\s+/g, ' ')).toBe('hai ba')
  expect(offsetAt(root, range.startContainer, range.startOffset)).toBe(3)
  expect(offsetAt(root, range.endContainer, range.endOffset)).toBe(8)
  expect(rangeBetween(root, 5, 5)).toBeUndefined()
  expect(rangeBetween(root, 900, 950)).toBeUndefined()
})

describe('nghe đọc', () => {
  it('cắt câu, giữ đúng vị trí, không để câu quá dài', () => {
    const sentences = splitSentences('Hắn nói: “Đi thôi!” Rồi cười. Giá 3.5 đồng', 10)
    expect(sentences.map((s) => s.text)).toEqual(['Hắn nói: “Đi thôi!”', 'Rồi cười.', 'Giá 3.5 đồng'])
    expect(sentences[0]!.start).toBe(10)
    expect(sentences[1]!.start).toBe(sentences[0]!.end)
    const long = splitSentences('chữ '.repeat(300), 0)
    expect(Math.max(...long.map((s) => s.text.length))).toBeLessThanOrEqual(220)
    expect(long.at(-1)!.end).toBe(900)
  })

  it('đọc tên chương một lần dù trong nội dung bị lặp', () => {
    const row = { bookId: 'a', index: 0, title: 'Chương 1', html: '<h2>Chương 1</h2><p>Chương 1</p><p>Mưa rơi.</p>' }
    expect(chapterSentences(row, true).map((s) => s.text)).toEqual(['Chương 1', 'Mưa rơi.'])
  })
})

describe('thống kê', () => {
  const row = (day: string, seconds: number, bookId = 'a', chars = 0): ReadingDay => ({
    id: `${day}${bookId}`, day, bookId, title: bookId.toUpperCase(), seconds, chars, updatedAt: 0,
  })

  it('chuỗi ngày, tổng, biểu đồ', () => {
    const rows = [row('2026-12-31', 600), row('2027-01-01', 120), row('2027-01-02', 60, 'b'), row('2026-12-29', 999)]
    const stats = summarize(rows, 7, '2027-01-03')
    expect(stats.streak).toBe(3) // Hôm nay chưa đọc thì chuỗi vẫn còn.
    expect(stats.today).toBe(0)
    expect(stats.total).toBe(1779)
    expect(stats.daily).toHaveLength(7)
    expect(stats.daily.at(-1)).toEqual({ day: '2027-01-03', minutes: 0 })
    expect(stats.daily[3]).toEqual({ day: '2026-12-31', minutes: 10 })
    expect(stats.books.map((b) => b.title)).toEqual(['A', 'B'])
    expect(summarize(rows, 7, '2027-01-04').streak).toBe(0)
  })

  it('tốc độ đọc chỉ dùng số liệu thật khi đủ nhiều', () => {
    expect(readingSpeed([row('2027-01-01', 300, 'a', 9000)])).toBe(DEFAULT_SPEED)
    expect(readingSpeed([row('2027-01-01', 1200, 'a', 24000)])).toBe(1200)
    expect(readingSpeed([row('2027-01-01', 600, 'a', 999999)])).toBe(3000)
    expect(formatDuration(3700)).toBe('1 giờ 2 phút')
  })
})

it('xuất ghi chú theo thứ tự trong truyện', () => {
  const make = (chapter: number, start: number, text: string, note = ''): Highlight => ({
    id: text, bookId: 'a', chapter, start, end: start + 1, text, note, color: 'yellow', createdAt: 0, updatedAt: 0,
  })
  const toc = [{ title: 'Chương 1', chapter: 0, depth: 0 }, { title: 'Chương 2', chapter: 1, depth: 0 }]
  const text = notesToMarkdown({ title: 'Kiếm Lai', author: 'X', toc }, [make(1, 0, 'Ba'), make(0, 9, 'Hai', 'Hay'), make(0, 1, 'Một')])
  expect(text).toBe('# Kiếm Lai\n\nX\n\n## Chương 1\n\n> Một\n\n> Hai\n\nHay\n\n## Chương 2\n\n> Ba\n')
})
