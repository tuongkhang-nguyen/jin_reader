import type { TocEntry } from '../epub/types'
import { fold } from '../epub/text'

export type SearchableEntry = TocEntry & { key: string }

export const toSearchable = (toc: readonly TocEntry[]): SearchableEntry[] =>
  toc.map((entry) => ({ ...entry, key: fold(entry.title) }))

/** Gõ "120" ưu tiên đúng chương 120, rồi mới tới 1200 hay 3120. */
export function searchToc(entries: SearchableEntry[], query: string): SearchableEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return entries
  const matches = entries.filter((entry) => words.every((word) => entry.key.includes(word)))
  const number = words.find((word) => /^\d+$/.test(word))
  if (!number) return matches
  const exact = new RegExp(`(?<!\\d)0*${Number(number)}(?!\\d)`)
  return [...matches.filter((e) => exact.test(e.key)), ...matches.filter((e) => !exact.test(e.key))]
}
