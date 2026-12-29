import Dexie, { type EntityTable, type Table } from 'dexie'
import type { TocEntry } from './epub/types'
import type { Direction } from './reader/script'
import type { StyleId, VoiceTweak } from './reader/voice-plan'

export interface Book {
  id: string
  title: string
  author: string
  description: string
  cover: Blob | null
  toc: TocEntry[]
  /** Số ký tự của từng chương, dùng để tính tiến độ mà không phải đọc nội dung. */
  chapterChars: number[]
  fileName: string
  addedAt: number
}

export interface Chapter {
  bookId: string
  index: number
  title: string
  html: string
}

export interface BookImage {
  bookId: string
  path: string
  blob: Blob
}

/** File gốc, giữ lại để sao lưu và để xử lý lại khi app cải tiến phần đọc epub. */
export interface SourceFile {
  bookId: string
  blob: Blob
}

export interface Progress {
  bookId: string
  chapter: number
  /** Số ký tự (không tính khoảng trắng) đã qua trong chương. */
  offset: number
  /** Từ 0 đến 1, tính trên cả truyện. */
  ratio: number
  updatedAt: number
}

export interface Bookmark {
  id: string
  bookId: string
  chapter: number
  offset: number
  /** Vài chữ đầu để nhận ra dấu trang trong danh sách. */
  text: string
  createdAt: number
  updatedAt: number
}

export const HIGHLIGHT_COLORS = { yellow: 'Vàng', green: 'Lục', blue: 'Lam', pink: 'Hồng' } as const
export type HighlightColor = keyof typeof HIGHLIGHT_COLORS

export interface Highlight {
  id: string
  bookId: string
  chapter: number
  start: number
  end: number
  text: string
  note: string
  color: HighlightColor
  createdAt: number
  updatedAt: number
}

/** Thời gian đọc của một cuốn, trong một ngày, trên một thiết bị. */
export interface ReadingDay {
  id: string
  /** Dạng 2026-12-31 theo giờ của máy. */
  day: string
  bookId: string
  /** Giữ tên truyện để thống kê còn đọc được sau khi xóa truyện. */
  title: string
  seconds: number
  chars: number
  updatedAt: number
}

/** Truyện có trên máy chủ đồng bộ nhưng chưa tải về máy này. */
export interface CloudBook {
  id: string
  title: string
  author: string
  fileName: string
  size: number
  addedAt: number
}

/** Thay đổi chưa gửi lên máy chủ. Bản ghi không còn trong bảng gốc nghĩa là đã xóa. */
export interface OutboxEntry {
  key: string
  kind: 'book' | 'progress' | 'bookmark' | 'highlight' | 'day' | 'cast' | 'script' | 'aicast'
  id: string
  at: number
}

/** Kiểu giọng người dùng tự chọn cho nhân vật; ai không có ở đây thì app tự chọn. */
export interface CastChoice {
  bookId: string
  styles: Record<string, StyleId>
  /** Giọng, cao độ, tốc độ và cách đọc tên tự chỉnh cho từng người. */
  tweaks?: Record<string, VoiceTweak>
  updatedAt: number
}

/** Người nói và ngữ điệu do AI chọn cho một chương. Giữ lại cả khi xóa truyện, để thêm lại thì khỏi hỏi AI lần nữa. */
export interface ChapterScript {
  bookId: string
  chapter: number
  version: number
  directions: Direction[]
  /** Chương dài mới làm được tới vị trí này; bỏ trống là đã xong. */
  until?: number
  updatedAt?: number
}

class JinDatabase extends Dexie {
  books!: EntityTable<Book, 'id'>
  chapters!: Table<Chapter, [string, number]>
  images!: Table<BookImage, [string, string]>
  files!: EntityTable<SourceFile, 'bookId'>
  progress!: EntityTable<Progress, 'bookId'>
  bookmarks!: EntityTable<Bookmark, 'id'>
  highlights!: EntityTable<Highlight, 'id'>
  days!: EntityTable<ReadingDay, 'id'>
  casts!: EntityTable<CastChoice, 'bookId'>
  scripts!: Table<ChapterScript, [string, number]>
  cloud!: EntityTable<CloudBook, 'id'>
  outbox!: EntityTable<OutboxEntry, 'key'>
  meta!: Table<{ key: string; value: unknown }, string>

  constructor() {
    super('jin-reader')
    this.version(1).stores({
      books: 'id',
      chapters: '[bookId+index]',
      images: '[bookId+path]',
      files: 'bookId',
      progress: 'bookId',
    })
    this.version(2).stores({
      bookmarks: 'id, bookId',
      highlights: 'id, bookId',
      days: 'id, day',
      cloud: 'id',
      outbox: 'key',
      meta: 'key',
    })
    this.version(3).stores({ casts: 'bookId' })
    this.version(4).stores({ scripts: '[bookId+chapter]' })
  }
}

export const db = new JinDatabase()

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined
}

export const setMeta = (key: string, value: unknown) => db.meta.put({ key, value })
