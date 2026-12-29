import { describe, expect, it } from 'vitest'
import { parseEpub, resolvePath } from '../../src/lib/epub/parse'
import { unzipEpub } from '../../src/lib/epub/unzip'
import { buildEpub, novel, page, sentence } from '../fixtures'

const parse = (epub: Uint8Array) => parseEpub(unzipEpub(epub), 'ten-file')
const long = (n: number) => `<p>${sentence(n, 1)}</p><p>${sentence(n, 2)}</p>`

describe('parseEpub', () => {
  it('đọc metadata, bìa, mục lục và chương của epub 3', async () => {
    const book = await parse(novel(3))
    expect(book.title).toBe('Kiếm Lai')
    expect(book.author).toBe('Phong Hỏa')
    expect(book.cover?.type).toBe('image/png')
    expect(book.chapters).toHaveLength(3)
    expect(book.toc.map((t) => [t.title, t.chapter])).toEqual([
      ['Chương 1: Gió nổi 1', 0],
      ['Chương 2: Gió nổi 2', 1],
      ['Chương 3: Gió nổi 3', 2],
    ])
    expect(book.images.map((i) => i.path)).toEqual(['OEBPS/img/cover.png'])
    expect(book.chapters[1]!.html).toContain('data-src="OEBPS/img/cover.png"')
  })

  it('bỏ script và màu gốc nhưng giữ chữ nghiêng định nghĩa trong CSS', async () => {
    const html = (await parse(novel(1))).chapters[0]!.html
    expect(html).not.toMatch(/script|alert|style=|class=/)
    expect(html).toContain('<span data-i="">chữ nghiêng</span>')
  })

  it('chặn mã độc trong thuộc tính và liên kết', async () => {
    const doc = page(`<p onclick="x()">${sentence(1, 1)}</p><a href="javascript:x()">bấm</a><img src="x" onerror="x()"/><iframe src="http://a.b"></iframe><svg onload="x()"><p>y</p></svg>`)
    const html = (await parse(buildEpub({ docs: [doc] }))).chapters[0]!.html
    expect(html).not.toMatch(/onclick|onerror|onload|javascript|iframe|svg/)
  })

  it('tách nhiều chương trong một file theo mục lục NCX', async () => {
    const point = (title: string, src: string, inner = '') =>
      `<navPoint><navLabel><text>${title}</text></navLabel><content src="${src}"/>${inner}</navPoint>`
    const ncx = `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>${point(
      'Quyển 1',
      'text/ch%200.xhtml',
      point('Chương 1', 'text/ch%200.xhtml#c1') + point('Chương 2', 'text/ch%200.xhtml#c2'),
    )}</navMap></ncx>`
    const doc = page(`<div><h3 id="c1">Chương 1</h3>${long(1)}<div><h3 id="c2">Chương 2</h3></div>${long(2)}</div>`)
    const book = await parse(buildEpub({ docs: [doc], ncx }))
    expect(book.chapters.map((c) => c.title)).toEqual(['Chương 1', 'Chương 2'])
    expect(book.chapters[0]!.html).not.toContain('chương 2:')
    expect(book.toc).toEqual([
      { title: 'Quyển 1', chapter: 0, depth: 0 },
      { title: 'Chương 1', chapter: 0, depth: 1 },
      { title: 'Chương 2', chapter: 1, depth: 1 },
    ])
  })

  it('tự tạo mục lục khi epub không có, kể cả khi tên chương bị lặp', async () => {
    const doc = page(
      [1, 2, 3].map((n) => `<p>Chương ${n}: Tên ${n}</p><p>Chương ${n}: Tên ${n}</p>${long(n)}`).join(''),
    )
    const book = await parse(buildEpub({ docs: [doc] }))
    expect(book.toc.map((t) => t.title)).toEqual(['Chương 1: Tên 1', 'Chương 2: Tên 2', 'Chương 3: Tên 3'])
  })

  it('không tách nhầm khi câu văn nhắc tới số chương', async () => {
    const doc = page(`<h1>Mở đầu</h1>${long(1)}<p>${'Chương 5 của cuốn sách kể rằng '.repeat(8)}</p>${long(2)}`)
    expect((await parse(buildEpub({ docs: [doc] }))).chapters).toHaveLength(1)
  })

  it('báo lỗi dễ hiểu với file hỏng và sách có DRM', async () => {
    expect(() => unzipEpub(new TextEncoder().encode('khong phai zip'))).toThrow('không phải epub')
    expect(() => unzipEpub(novel(2).slice(0, 900))).toThrow('bị hỏng')
    const enc = (uri: string) => ({
      'META-INF/encryption.xml': `<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:CipherReference URI="${uri}"/></encryption>`,
    })
    await expect(parse(buildEpub({ docs: [page(long(1))], extra: enc('OEBPS/text/ch%200.xhtml') }))).rejects.toThrow('DRM')
    await expect(parse(buildEpub({ docs: [page(long(1))], extra: enc('OEBPS/font.otf') }))).resolves.toBeTruthy()
  })
})

it('resolvePath', () => {
  expect(resolvePath('OEBPS/text/a.xhtml', '../img/b%20c.png')).toEqual({ path: 'OEBPS/img/b c.png', fragment: '' })
  expect(resolvePath('OEBPS/a.xhtml', '#x')).toEqual({ path: 'OEBPS/a.xhtml', fragment: 'x' })
})
