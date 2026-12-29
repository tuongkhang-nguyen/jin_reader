import type { ReadingDay } from './db'
import { dayKey } from './reader/clock'

export const DEFAULT_SPEED = 900 // Khoảng 250 chữ tiếng Việt mỗi phút.

/** Số ký tự mỗi phút của chính người đọc, khi đã có ít nhất 10 phút dữ liệu. */
export function readingSpeed(days: readonly ReadingDay[]): number {
  const recent = [...days].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 60)
  const seconds = recent.reduce((sum, row) => sum + row.seconds, 0)
  const chars = recent.reduce((sum, row) => sum + row.chars, 0)
  if (seconds < 600 || !chars) return DEFAULT_SPEED
  return Math.min(3000, Math.max(300, chars / (seconds / 60)))
}

const shiftDay = (day: string, amount: number) => {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  return dayKey(new Date(year, month - 1, date + amount))
}

export interface StatsSummary {
  today: number
  total: number
  /** Số ngày liên tiếp có đọc, tính tới hôm nay hoặc hôm qua. */
  streak: number
  daily: { day: string; minutes: number }[]
  books: { bookId: string; title: string; seconds: number }[]
}

export function summarize(rows: readonly ReadingDay[], span: number, today = dayKey()): StatsSummary {
  const perDay = new Map<string, number>()
  const perBook = new Map<string, { bookId: string; title: string; seconds: number }>()
  const from = shiftDay(today, 1 - span)
  for (const row of rows) {
    perDay.set(row.day, (perDay.get(row.day) ?? 0) + row.seconds)
    if (row.day < from || row.day > today) continue
    const book = perBook.get(row.bookId) ?? { bookId: row.bookId, title: row.title, seconds: 0 }
    book.seconds += row.seconds
    perBook.set(row.bookId, book)
  }
  // Dưới một phút thì chưa tính là một ngày có đọc.
  const read = (day: string) => (perDay.get(day) ?? 0) >= 60
  let streak = 0
  for (let day = read(today) ? today : shiftDay(today, -1); read(day); day = shiftDay(day, -1)) streak++
  const daily = Array.from({ length: span }, (_, index) => {
    const day = shiftDay(from, index)
    return { day, minutes: Math.round((perDay.get(day) ?? 0) / 60) }
  })
  return {
    today: perDay.get(today) ?? 0,
    total: rows.reduce((sum, row) => sum + row.seconds, 0),
    streak,
    daily,
    books: [...perBook.values()].sort((a, b) => b.seconds - a.seconds),
  }
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} phút`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60).toLocaleString('vi')} giờ${rest ? ` ${rest} phút` : ''}`
}
