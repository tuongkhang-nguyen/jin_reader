import type { ChapterScript } from '../db'
import { TONES, type Tone } from './dialogue'
import type { Direction } from './script'

/** Dạng gọn của kịch bản một chương, dùng cho đồng bộ và sao lưu: nhỏ hơn khoảng 4 lần. */
export interface PackedScript {
  version: number
  /** Tên người nói và tên giọng điệu, các hàng bên dưới trỏ vào đây. */
  words: string[]
  /** Vị trí, độ dài, người nói, giọng điệu, mức, cao độ, tốc độ, khoảng lặng. */
  rows: number[][]
}

export function packScript(version: number, directions: readonly Direction[]): PackedScript {
  const words = new Map<string, number>()
  const at = (word: string) => {
    if (!words.has(word)) words.set(word, words.size)
    return words.get(word)!
  }
  const rows = directions.map((d) => [d.start, d.end - d.start, at(d.speaker), at(d.tone), d.level, d.lift, d.pace, d.pause])
  return { version, words: [...words.keys()], rows }
}

const isTone = (value: unknown): value is Tone => TONES.includes(value as Tone)
const within = (value: number, min: number, max: number) => value >= min && value <= max

/** Trả về undefined nếu dữ liệu không đúng dạng, vì nó đến từ ngoài. */
export function unpackScript(input: Record<string, unknown>): Direction[] | undefined {
  const { words, rows, version } = input
  if (typeof version !== 'number' || !Array.isArray(words) || !Array.isArray(rows)) return
  if (!words.every((word) => typeof word === 'string' && word.length <= 60)) return
  const directions: Direction[] = []
  for (const row of rows as unknown[]) {
    if (!Array.isArray(row) || row.length !== 8 || !row.every(Number.isInteger)) return
    const [start, length, who, mood, level, lift, pace, pause] = row as [number, number, number, number, number, number, number, number]
    const [speaker, tone] = [words[who] as string | undefined, words[mood] as unknown]
    if (start < 0 || length <= 0 || speaker === undefined || !isTone(tone)) return
    if (!within(level, 1, 3) || !within(lift, -2, 2) || !within(pace, -2, 2) || !within(pause, 0, 3)) return
    directions.push({ start, end: start + length, speaker, tone, level, lift, pace, pause })
  }
  return directions
}

/** Chỉ tăng khi kết quả cũ sai tới mức không nên dùng nữa, vì phân tích lại rất tốn lượt. */
export const MIN_VERSION = 6
export const isFinished = (script: ChapterScript | undefined): script is ChapterScript & { until?: undefined } =>
  !!script && script.version >= MIN_VERSION && script.until === undefined
