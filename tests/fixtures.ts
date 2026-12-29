import { strToU8, zipSync, type Zippable } from 'fflate'

const PIXEL = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

const CONTAINER = `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`

const page = (body: string, head = '<title/>') =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head>${head}</head><body>${body}</body></html>`

interface Spec {
  title?: string
  author?: string
  docs: string[]
  nav?: string
  ncx?: string
  css?: string
  extra?: Record<string, string>
}

export function buildEpub({ title = 'Kiếm Lai', author = 'Phong Hỏa', docs, nav, ncx, css, extra = {} }: Spec): Uint8Array {
  const items = docs.map((_, i) => `<item id="d${i}" href="text/ch%20${i}.xhtml" media-type="application/xhtml+xml"/>`)
  if (nav) items.push('<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>')
  if (ncx) items.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>')
  items.push('<item id="cover-img" href="img/cover.png" properties="cover-image" media-type="image/png"/>')
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(CONTAINER),
    'OEBPS/content.opf': strToU8(
      `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:description>Kiếm & hiệp&nbsp;</dc:description></metadata><manifest>${items.join('')}</manifest><spine toc="ncx">${docs.map((_, i) => `<itemref idref="d${i}"/>`).join('')}</spine></package>`,
    ),
    'OEBPS/img/cover.png': PIXEL,
  }
  docs.forEach((doc, i) => (files[`OEBPS/text/ch ${i}.xhtml`] = strToU8(doc)))
  if (nav) files['OEBPS/nav.xhtml'] = strToU8(nav)
  if (ncx) files['OEBPS/toc.ncx'] = strToU8(ncx)
  if (css) files['OEBPS/style.css'] = strToU8(css)
  for (const [path, text] of Object.entries(extra)) files[path] = strToU8(text)
  return zipSync(files, { level: 1, mtime: '2026-01-01T00:00:00' })
}

export const sentence = (chapter: number, paragraph: number) =>
  `Đoạn ${paragraph} của chương ${chapter}: gió thổi qua thị trấn nhỏ, thiếu niên ngồi trước hiên nhà, lặng lẽ nhìn mưa rơi trên con đường đá xanh, trong lòng nhớ lại lời dặn của sư phụ năm xưa.`

/** Epub 3 đúng chuẩn, có vài lỗi định dạng thường gặp ở truyện convert. */
export function novel(chapters: number, paragraphs = 30, title = 'Kiếm Lai'): Uint8Array {
  const docs = Array.from({ length: chapters }, (_, i) => {
    const n = i + 1
    const text = Array.from({ length: paragraphs }, (_, p) => `<p style="color:red">&nbsp;&nbsp;&nbsp;${sentence(n, p + 1)}</p><p>&nbsp;</p>`)
    const image = n === 2 ? '<p><img src="../img/cover.png" alt="Minh họa"/></p>' : ''
    return page(
      `<div class="wrap"><a id="top"/><h2>Chương ${n}: Gió nổi ${n}</h2><p>Chương ${n}: Gió nổi ${n}</p><p>Mở đầu có <span class="calibre3">chữ nghiêng</span>.</p>${image}${text.join('')}<script>alert(1)</script></div>`,
    )
  })
  const nav = page(
    `<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol>${docs.map((_, i) => `<li><a href="text/ch%20${i}.xhtml">Chương ${i + 1}: Gió nổi ${i + 1}</a></li>`).join('')}</ol></nav>`,
  )
  return buildEpub({ title, docs, nav, css: '.calibre3 { font-style: italic; color: blue }' })
}

export { page }
