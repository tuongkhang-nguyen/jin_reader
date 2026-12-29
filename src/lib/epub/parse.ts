import DOMPurify from 'dompurify'
import { countChars, isBlock, looksLikeChapterTitle, squash, titleKey } from './text'
import {
  EpubError,
  type EpubFiles,
  type ParsedBook,
  type ParsedChapter,
  type ParsedImage,
  type TocEntry,
} from './types'

interface ManifestItem {
  path: string
  type: string
  properties: string[]
}

interface RawTocEntry {
  title: string
  path: string
  fragment: string
  depth: number
}

/** Một đoạn của tài liệu trong spine; tài liệu chứa nhiều chương sẽ có nhiều đoạn. */
interface Segment {
  nodes: Node[]
  entries: RawTocEntry[]
}

const XHTML_TYPE = /xhtml|html/i
const HTML_EXT = /\.x?html?$/i

const ALLOWED_TAGS = [
  'p', 'div', 'span', 'section', 'article', 'aside', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'em', 'i', 'strong', 'b', 'u', 's', 'sub', 'sup', 'small', 'br', 'hr', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tr', 'td', 'th',
  'figure', 'figcaption', 'img', 'ruby', 'rt', 'rp', 'a',
]
const ALLOWED_ATTR = [
  'href', 'alt', 'colspan', 'rowspan', 'data-src', 'data-id', 'data-goto', 'data-i', 'data-b', 'data-c',
]

const all = (root: Document | Element, name: string): Element[] =>
  Array.from(root.getElementsByTagNameNS('*', name))

const childrenNamed = (root: Element, name: string): Element[] =>
  Array.from(root.children).filter((child) => child.localName === name)

export function resolvePath(base: string, href: string): { path: string; fragment: string } {
  const [rawPath = '', rawFragment = ''] = href.split('#', 2)
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text)
    } catch {
      return text
    }
  }
  const target = decode(rawPath)
  if (!target) return { path: base, fragment: decode(rawFragment) }
  const parts = target.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const part of target.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return { path: parts.join('/'), fragment: decode(rawFragment) }
}

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200))
  const encoding = /encoding=["']([\w-]+)["']/i.exec(head)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(encoding).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

function parseXml(text: string): Document {
  // Nhiều epub chứa "&" trần hoặc &nbsp; trong metadata, XML chuẩn sẽ từ chối cả file.
  const safe = text
    .replace(/^\uFEFF/, '')
    .trimStart()
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi, '&amp;')
  const doc = new DOMParser().parseFromString(safe, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) {
    throw new EpubError('Cấu trúc file epub bị lỗi.')
  }
  return doc
}

const VOID_TAGS = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i

function parseHtml(text: string): Document {
  // <title/> hay <a id="x"/> hợp lệ trong XHTML nhưng nuốt mất nội dung khi đọc như HTML.
  const expanded = text.replace(/<([a-z][\w:-]*)((?:\s[^<>]*?)?)\s*\/>/gi, (match, tag: string, attrs: string) =>
    VOID_TAGS.test(tag) ? match : `<${tag}${attrs}></${tag}>`,
  )
  return new DOMParser().parseFromString(expanded, 'text/html')
}

class Archive {
  #lower = new Map<string, string>()

  constructor(readonly files: EpubFiles) {
    for (const path of Object.keys(files)) this.#lower.set(path.toLowerCase(), path)
  }

  /** Tên file trong manifest đôi khi sai chữ hoa/thường so với file thật. */
  find(path: string): string | undefined {
    return path in this.files ? path : this.#lower.get(path.toLowerCase())
  }

  bytes(path: string): Uint8Array | undefined {
    const real = this.find(path)
    return real === undefined ? undefined : this.files[real]
  }

  text(path: string): string | undefined {
    const bytes = this.bytes(path)
    return bytes && decodeText(bytes)
  }
}

function assertNotProtected(archive: Archive) {
  const text = archive.text('META-INF/encryption.xml')
  if (!text) return
  // Font bị xáo trộn vẫn đọc được chữ, chỉ nội dung bị mã hóa mới là DRM.
  const locked = all(parseXml(text), 'CipherReference').some((ref) =>
    HTML_EXT.test(ref.getAttribute('URI') ?? ''),
  )
  if (locked) throw new EpubError('Sách này có khóa bản quyền (DRM) nên không mở được.')
}

function readNavToc(doc: Document, base: string): RawTocEntry[] {
  const navs = Array.from(doc.querySelectorAll('nav'))
  const nav = navs.find((el) => (el.getAttribute('epub:type') ?? '').split(/\s+/).includes('toc')) ?? navs[0]
  const entries: RawTocEntry[] = []
  const walk = (list: Element, depth: number) => {
    for (const item of childrenNamed(list, 'li')) {
      const label = Array.from(item.children).find((el) => el.localName === 'a' || el.localName === 'span')
      const href = label?.getAttribute('href')
      const title = squash(label?.textContent ?? '')
      if (href && title) entries.push({ title, depth, ...resolvePath(base, href) })
      for (const sub of childrenNamed(item, 'ol')) walk(sub, depth + 1)
    }
  }
  const list = nav?.querySelector('ol')
  if (list) walk(list, 0)
  return entries
}

function readNcxToc(doc: Document, base: string): RawTocEntry[] {
  const entries: RawTocEntry[] = []
  const walk = (parent: Element, depth: number) => {
    for (const point of childrenNamed(parent, 'navPoint')) {
      const label = childrenNamed(point, 'navLabel')[0]
      const src = childrenNamed(point, 'content')[0]?.getAttribute('src')
      const title = squash(label?.textContent ?? '')
      if (src && title) entries.push({ title, depth, ...resolvePath(base, src) })
      walk(point, depth + 1)
    }
  }
  const map = all(doc, 'navMap')[0]
  if (map) walk(map, 0)
  return entries
}

interface ClassStyle {
  italic?: boolean
  bold?: boolean
  center?: boolean
}

/** Epub do Calibre tạo ghi chữ nghiêng/đậm bằng class CSS, nên phải đọc CSS để không làm mất. */
function readClassStyles(css: string, styles: Map<string, ClassStyle>) {
  for (const [, selectors = '', body = ''] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const style: ClassStyle = {
      italic: /font-style\s*:\s*(italic|oblique)/i.test(body),
      bold: /font-weight\s*:\s*(bold|[6-9]00)/i.test(body),
      center: /text-align\s*:\s*center/i.test(body),
    }
    if (!style.italic && !style.bold && !style.center) continue
    for (const selector of selectors.split(',')) {
      const name = /^\s*[a-z\d]*\.([\w-]+)\s*$/i.exec(selector)?.[1]
      if (!name) continue
      const previous = styles.get(name)
      styles.set(name, {
        italic: previous?.italic || style.italic,
        bold: previous?.bold || style.bold,
        center: previous?.center || style.center,
      })
    }
  }
}

function markStyles(body: HTMLElement, styles: Map<string, ClassStyle>) {
  for (const el of body.querySelectorAll('[class], [style], [align], center')) {
    const inline = el.getAttribute('style') ?? ''
    const classes = Array.from(el.classList, (name) => styles.get(name))
    if (/font-style\s*:\s*italic/i.test(inline) || classes.some((s) => s?.italic)) el.setAttribute('data-i', '')
    if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(inline) || classes.some((s) => s?.bold)) el.setAttribute('data-b', '')
    if (
      el.localName === 'center' ||
      el.getAttribute('align') === 'center' ||
      /text-align\s*:\s*center/i.test(inline) ||
      classes.some((s) => s?.center)
    ) {
      el.setAttribute('data-c', '')
    }
  }
  for (const center of body.querySelectorAll('center')) {
    const div = body.ownerDocument.createElement('div')
    div.setAttribute('data-c', '')
    div.append(...center.childNodes)
    center.replaceWith(div)
  }
}

function prepareImages(body: HTMLElement, base: string, archive: Archive, used: Set<string>) {
  for (const image of body.querySelectorAll('img, image')) {
    const href = image.getAttribute('src') ?? image.getAttribute('xlink:href') ?? image.getAttribute('href') ?? ''
    const path = /^(data|https?):/i.test(href) ? undefined : archive.find(resolvePath(base, href).path)
    const target = image.closest('svg') ?? image
    if (!path) {
      target.remove()
      continue
    }
    used.add(path)
    const img = body.ownerDocument.createElement('img')
    img.setAttribute('data-src', path)
    img.setAttribute('alt', image.getAttribute('alt') ?? '')
    target.replaceWith(img)
  }
}

function prepareLinks(body: HTMLElement, base: string) {
  for (const link of body.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href') ?? ''
    if (/^https?:/i.test(href)) continue
    link.removeAttribute('href')
    const target = resolvePath(base, href)
    if (target.path === base && target.fragment) link.setAttribute('data-goto', target.fragment)
  }
  for (const el of body.querySelectorAll('[id], a[name]')) {
    el.setAttribute('data-id', el.id || (el.getAttribute('name') ?? ''))
  }
}

/** Phần tử chứa trực tiếp các đoạn văn, bỏ qua những lớp <div> bọc ngoài. */
function contentRoot(body: HTMLElement): HTMLElement {
  let root = body
  for (;;) {
    const filled = Array.from(root.childNodes).filter(
      (node) => node.nodeType === 1 || (node.nodeType === 3 && node.textContent?.trim()),
    )
    const only = filled[0]
    if (filled.length !== 1 || !only || !isBlock(only) || !/^(DIV|SECTION|ARTICLE)$/.test(only.tagName)) return root
    root = only
  }
}

function topLevelOf(root: HTMLElement, node: Node): Node | null {
  let current: Node | null = node
  while (current && current.parentNode !== root) current = current.parentNode
  return current
}

function splitDocument(body: HTMLElement, entries: RawTocEntry[]): Segment[] {
  const root = contentRoot(body)
  const nodes = Array.from(root.childNodes)
  const starts = new Map<number, RawTocEntry[]>()
  const addStart = (index: number, entry?: RawTocEntry) => {
    const list = starts.get(index) ?? []
    if (entry) list.push(entry)
    starts.set(index, list)
  }

  if (entries.length) {
    for (const entry of entries) {
      const anchor = entry.fragment
        ? (body.ownerDocument.getElementById(entry.fragment) ??
          Array.from(body.querySelectorAll('a[name]')).find((a) => a.getAttribute('name') === entry.fragment))
        : undefined
      const top = anchor && topLevelOf(root, anchor)
      addStart(top ? nodes.indexOf(top as ChildNode) : 0, entry)
    }
  } else {
    let lastKey = ''
    let lastIndex = -1
    nodes.forEach((node, index) => {
      if (!isBlock(node) || !looksLikeChapterTitle(node.textContent ?? '')) return
      const key = titleKey(node.textContent ?? '')
      // Tên chương hay bị lặp hai dòng liền nhau, không phải là hai chương.
      const near = lastIndex >= 0 && countChars(nodes.slice(lastIndex + 1, index).map((n) => n.textContent).join('')) < 200
      if (near && (key.startsWith(lastKey) || lastKey.startsWith(key))) return
      lastKey = key
      lastIndex = index
      addStart(index)
    })
    if (starts.size < 2) return [{ nodes, entries: [] }]
  }

  const cuts = [...starts.keys()].sort((a, b) => a - b)
  const segments: Segment[] = []
  const first = cuts[0] ?? 0
  if (first > 0) segments.push({ nodes: nodes.slice(0, first), entries: [] })
  cuts.forEach((cut, i) => segments.push({ nodes: nodes.slice(cut, cuts[i + 1]), entries: starts.get(cut) ?? [] }))
  return segments
}

/** Chữ có dấu có hai cách mã hóa. Đưa về một dạng để tìm kiếm khớp và font hiện đúng. */
function composeText(root: HTMLElement) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    const composed = text.normalize('NFC')
    if (composed !== text) node.nodeValue = composed
  }
}

function detectTitle(holder: HTMLElement): string {
  for (const heading of holder.querySelectorAll('h1, h2, h3, h4')) {
    const text = squash(heading.textContent ?? '')
    if (text) return text.slice(0, 200)
  }
  let seen = 0
  for (const el of holder.querySelectorAll('p, div, span')) {
    const text = squash(el.textContent ?? '')
    if (!text) continue
    if (looksLikeChapterTitle(text)) return text
    if (++seen >= 4) break
  }
  return ''
}

function findCover(
  opf: Document,
  manifest: Map<string, ManifestItem>,
  archive: Archive,
): string | undefined {
  const items = [...manifest.values()]
  const isImage = (item?: ManifestItem) => item?.type.startsWith('image/')
  const metaId = all(opf, 'meta').find((el) => el.getAttribute('name') === 'cover')?.getAttribute('content')
  const byMeta = metaId ? manifest.get(metaId) : undefined
  const found =
    items.find((item) => item.properties.includes('cover-image')) ??
    (isImage(byMeta) ? byMeta : undefined) ??
    [...manifest].find(([id, item]) => isImage(item) && /cover|bia/i.test(`${id} ${item.path.split('/').pop()}`))?.[1]
  return found && archive.find(found.path)
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp',
}

const toBlob = (archive: Archive, path: string): Blob =>
  new Blob([archive.files[path] as Uint8Array<ArrayBuffer>], {
    type: MIME[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream',
  })

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve))

export async function parseEpub(
  files: EpubFiles,
  fallbackTitle: string,
  onProgress: (ratio: number) => void = () => {},
): Promise<ParsedBook> {
  const archive = new Archive(files)
  assertNotProtected(archive)

  const container = archive.text('META-INF/container.xml')
  const opfPath =
    (container && all(parseXml(container), 'rootfile')[0]?.getAttribute('full-path')) ||
    Object.keys(files).find((path) => path.toLowerCase().endsWith('.opf'))
  const opfText = opfPath && archive.text(opfPath)
  if (!opfPath || !opfText) throw new EpubError('Không tìm thấy nội dung sách trong file epub.')
  const opf = parseXml(opfText)

  const manifest = new Map<string, ManifestItem>()
  for (const item of all(opf, 'item')) {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    if (!id || !href) continue
    manifest.set(id, {
      path: resolvePath(opfPath, href).path,
      type: item.getAttribute('media-type') ?? '',
      properties: (item.getAttribute('properties') ?? '').split(/\s+/),
    })
  }

  const spine: string[] = []
  for (const ref of all(opf, 'itemref')) {
    const item = manifest.get(ref.getAttribute('idref') ?? '')
    if (!item || ref.getAttribute('linear') === 'no' || item.properties.includes('nav')) continue
    if (!XHTML_TYPE.test(item.type) && !HTML_EXT.test(item.path)) continue
    const path = archive.find(item.path)
    if (path) spine.push(path)
  }
  if (!spine.length) throw new EpubError('File epub không có chương nào để đọc.')

  const navItem = [...manifest.values()].find((item) => item.properties.includes('nav'))
  const ncxItem =
    manifest.get(all(opf, 'spine')[0]?.getAttribute('toc') ?? '') ??
    [...manifest.values()].find((item) => item.type === 'application/x-dtbncx+xml')
  let rawToc: RawTocEntry[] = []
  const navText = navItem && archive.text(navItem.path)
  if (navText) rawToc = readNavToc(parseHtml(navText), navItem.path)
  const ncxText = ncxItem && archive.text(ncxItem.path)
  if (!rawToc.length && ncxText) {
    try {
      rawToc = readNcxToc(parseXml(ncxText), ncxItem.path)
    } catch {
      rawToc = [] // Mục lục hỏng thì tự tạo lại từ tiêu đề chương.
    }
  }

  const entriesByPath = new Map<string, RawTocEntry[]>()
  for (const entry of rawToc) {
    const path = archive.find(entry.path)
    if (!path) continue
    const list = entriesByPath.get(path) ?? []
    list.push(entry)
    entriesByPath.set(path, list)
  }
  // Mục lục chỉ trỏ tới vài trang (hay gặp khi convert) thì không dùng được.
  const covered = spine.filter((path) => entriesByPath.has(path)).length
  const tocUsable = covered > 0 && (spine.length <= 3 || covered >= spine.length / 2)

  const styles = new Map<string, ClassStyle>()
  for (const path of Object.keys(files)) {
    if (/\.css$/i.test(path)) readClassStyles(archive.text(path) ?? '', styles)
  }

  // Đặt cấu hình một lần: truyền vào từng lần gọi thì DOMPurify dựng lại danh sách cho mỗi chương.
  DOMPurify.setConfig({ ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false })

  const chapters: ParsedChapter[] = []
  const toc: TocEntry[] = []
  const generatedToc: TocEntry[] = []
  const usedImages = new Set<string>()
  let pending: RawTocEntry[] = []
  let lastPause = performance.now()

  for (const [index, path] of spine.entries()) {
    const doc = parseHtml(archive.text(path) ?? '')
    const inlineCss = Array.from(doc.querySelectorAll('style'), (el) => el.textContent).join('\n')
    const docStyles = inlineCss ? new Map(styles) : styles
    if (inlineCss) readClassStyles(inlineCss, docStyles)
    prepareImages(doc.body, path, archive, usedImages)
    prepareLinks(doc.body, path)
    markStyles(doc.body, docStyles)

    for (const segment of splitDocument(doc.body, tocUsable ? (entriesByPath.get(path) ?? []) : [])) {
      pending.push(...segment.entries)
      const holder = doc.createElement('div')
      holder.append(...segment.nodes)
      composeText(holder)
      const html = DOMPurify.sanitize(holder.innerHTML).trim()
      const chars = countChars(holder.textContent ?? '')
      if (!chars && !html.includes('<img')) continue

      const chapter = chapters.length
      const detected = detectTitle(holder)
      const title = pending.at(-1)?.title.normalize('NFC') ?? detected
      for (const entry of pending) toc.push({ title: entry.title.normalize('NFC'), chapter, depth: entry.depth })
      generatedToc.push({ title: title || (chars ? `Phần ${chapter + 1}` : 'Hình ảnh'), chapter, depth: 0 })
      pending = []
      chapters.push({ title, html, chars })
    }

    onProgress((index + 1) / spine.length)
    if (performance.now() - lastPause > 30) {
      await breathe()
      lastPause = performance.now()
    }
  }
  if (!chapters.length) throw new EpubError('File epub không có nội dung để đọc.')

  const field = (name: string) => squash(all(opf, name)[0]?.textContent ?? '')
  const coverPath = findCover(opf, manifest, archive)
  const images: ParsedImage[] = [...usedImages].map((image) => ({ path: image, blob: toBlob(archive, image) }))
  const description = new DOMParser().parseFromString(field('description'), 'text/html').body.textContent ?? ''

  return {
    title: (field('title') || fallbackTitle).normalize('NFC'),
    author: all(opf, 'creator').map((el) => squash(el.textContent ?? '')).filter(Boolean).join(', ').normalize('NFC'),
    description: squash(description),
    cover: coverPath ? toBlob(archive, coverPath) : null,
    toc: tocUsable && toc.length ? toc : generatedToc,
    chapters,
    images,
  }
}
