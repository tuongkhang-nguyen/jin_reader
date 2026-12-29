export type EpubFiles = Record<string, Uint8Array>

export interface TocEntry {
  title: string
  /** Chỉ số trong danh sách chương. */
  chapter: number
  depth: number
}

export interface ParsedChapter {
  title: string
  /** HTML đã làm sạch, vẫn giữ nguyên cách xuống dòng của file gốc. */
  html: string
  chars: number
}

export interface ParsedImage {
  path: string
  blob: Blob
}

export interface ParsedBook {
  title: string
  author: string
  description: string
  cover: Blob | null
  toc: TocEntry[]
  chapters: ParsedChapter[]
  images: ParsedImage[]
}

/** Lỗi có thông báo dành cho người đọc. */
export class EpubError extends Error {
  override name = 'EpubError'
}
