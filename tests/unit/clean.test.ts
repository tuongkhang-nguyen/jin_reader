import { describe, expect, it } from 'vitest'
import { cleanChapter } from '../../src/lib/epub/clean'
import { countChars, fold } from '../../src/lib/epub/text'
import { indexBlocks } from '../../src/lib/reader/position'

function clean(html: string, title = '') {
  const root = document.createElement('div')
  root.innerHTML = html
  const before = countChars(root.textContent ?? '')
  const shown = cleanChapter(root, title)
  // Dọn định dạng không bao giờ được làm mất chữ.
  expect(countChars(root.textContent ?? '')).toBe(before)
  const visible = Array.from(root.querySelectorAll('p, h1, h2, h3')).filter((el) => !el.closest('[hidden]'))
  return { root, shown, lines: visible.map((el) => el.textContent) }
}

describe('cleanChapter', () => {
  it('bỏ dòng trống và khoảng trắng thụt đầu dòng', () => {
    expect(clean('<p>&nbsp;&nbsp; Một</p><p>&nbsp;</p><p><br></p><p><b> </b>\u3000Hai</p>').lines).toEqual(['Một', 'Hai'])
  })

  it('đổi <br><br> thành đoạn văn, giữ nguyên định dạng trong dòng', () => {
    const { root, lines } = clean('<div>Một<br><br><em>Hai</em> hai<br><br>Ba<br></div>')
    expect(lines).toEqual(['Một', 'Hai hai', 'Ba'])
    expect(root.querySelector('em')).toBeTruthy()
  })

  it('giữ xuống dòng của thơ', () => {
    expect(clean('<p>Câu một<br>Câu hai</p>').root.querySelectorAll('br')).toHaveLength(1)
  })

  it('bọc chữ nằm trần ngoài thẻ <p>', () => {
    expect(clean('Chữ trần<p>Trong thẻ</p>đuôi').lines).toEqual(['Chữ trần', 'Trong thẻ', 'đuôi'])
  })

  it('ẩn tên chương bị lặp, kể cả khi bị tách hai dòng', () => {
    expect(clean('<h2>Chương 1</h2><h3>Gió nổi</h3><p>CHƯƠNG 1 - Gió nổi</p><p>Nội dung</p>', 'Chương 1: Gió nổi').lines).toEqual(['Nội dung'])
  })

  it('dùng tên đầy đủ trong nội dung khi mục lục chỉ ghi số chương', () => {
    const { shown, lines } = clean('<h2>Chương 1: Gió nổi</h2><p>Nội dung</p>', 'Chương 1')
    expect(shown).toBe('Chương 1: Gió nổi')
    expect(lines).toEqual(['Nội dung'])
  })

  it('không ẩn nhầm câu văn mở đầu bằng tên chương', () => {
    expect(clean('<p>Hắn đi rồi.</p>', 'Hắn').lines).toEqual(['Hắn đi rồi.'])
  })
})

it('vị trí đoạn văn không đổi khi dọn định dạng', () => {
  const html = '<h2>Chương 1</h2><p>&nbsp;</p><p>&nbsp; Một hai</p><p>Ba <i>bốn</i></p>'
  const raw = document.createElement('div')
  raw.innerHTML = html
  const { root } = clean(html, 'Chương 1')
  const last = (el: HTMLElement) => indexBlocks(el).at(-1)!
  expect(last(root).start).toBe(last(raw).start)
  expect(last(root).length).toBe(5)
})

it('fold bỏ dấu tiếng Việt', () => expect(fold('Đường Tăng')).toBe('duong tang'))
