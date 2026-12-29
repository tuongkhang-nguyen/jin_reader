import { expect, it } from 'vitest'
import { polish, wavOf } from '../../src/lib/ai-voice/audio'
import { AI_VOICES, FILES, SAMPLE_RATE } from '../../src/lib/ai-voice/model'

const tone = (seconds: number, volume: number) => Float32Array.from({ length: seconds * SAMPLE_RATE }, (_, i) => volume * Math.sin(i / 20))
const loud = (samples: Int16Array) => Math.sqrt(samples.reduce((sum, value) => sum + (value / 32767) ** 2, 0) / samples.length)

it('cắt khoảng lặng hai đầu, giọng to giọng nhỏ về cùng một mức, không vỡ tiếng', () => {
  const quiet = new Float32Array(SAMPLE_RATE * 3)
  quiet.set(tone(1, 0.05), SAMPLE_RATE)
  const samples = polish(quiet)
  expect(samples.length / SAMPLE_RATE).toBeGreaterThan(1)
  expect(samples.length / SAMPLE_RATE).toBeLessThan(1.2)
  expect(loud(samples)).toBeCloseTo(loud(polish(tone(1, 0.9))), 1)
  expect(Math.abs(samples.at(-1)!)).toBeLessThan(50)
  expect(polish(new Float32Array(SAMPLE_RATE)).every((value) => value === 0)).toBe(true)
})

it('đổi cao độ bằng tần số ghi trong file, âm thanh giữ nguyên', async () => {
  const blob = wavOf(new Int16Array([1, 2, 3]), 0.9)
  const view = new DataView(await new Promise<ArrayBuffer>((done) => {
    const reader = new FileReader()
    reader.onload = () => done(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(blob)
  }))
  expect(view.getUint32(24, true)).toBe(Math.round(SAMPLE_RATE * 0.9))
  expect([view.byteLength, view.getUint32(40, true), view.getInt16(48, true)]).toEqual([50, 6, 3])
})

it('giọng nào cũng có file đi kèm, đủ nam và nữ', () => {
  const paths = new Set(FILES.map(([path]) => path))
  for (const { id } of AI_VOICES) expect(paths.has(`voice_styles/${id}.json`), id).toBe(true)
  expect(AI_VOICES.filter(({ gender }) => gender === 'm')).toHaveLength(5)
  expect(FILES.every(([, size, sha256]) => size > 0 && /^[0-9a-f]{64}$/.test(sha256))).toBe(true)
})
