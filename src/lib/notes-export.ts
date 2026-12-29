import type { Book, Highlight } from './db'

const quote = (text: string) => text.split('\n').map((line) => `> ${line}`).join('\n')

/** Gom đoạn tô sáng và ghi chú của một truyện thành file Markdown, xếp theo thứ tự trong truyện. */
export function notesToMarkdown(book: Pick<Book, 'title' | 'author' | 'toc'>, highlights: readonly Highlight[]): string {
  const lines = [`# ${book.title}`]
  if (book.author) lines.push('', book.author)
  let chapter = -1
  for (const item of [...highlights].sort((a, b) => a.chapter - b.chapter || a.start - b.start)) {
    if (item.chapter !== chapter) {
      chapter = item.chapter
      lines.push('', `## ${book.toc.findLast((entry) => entry.chapter <= chapter)?.title ?? `Phần ${chapter + 1}`}`)
    }
    lines.push('', quote(item.text))
    if (item.note) lines.push('', item.note)
  }
  return `${lines.join('\n')}\n`
}

export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[\\/:*?"<>|]+/g, ' ').trim()
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
