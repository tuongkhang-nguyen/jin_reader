import { SAMPLE_RATE } from './model'

const LOUDNESS = 0.12
const PEAK = 0.97
const FRAME = Math.round(SAMPLE_RATE * 0.02)
const SILENCE = 0.01
const KEEP = Math.round(SAMPLE_RATE * 0.06)
const FADE = Math.round(SAMPLE_RATE * 0.03)

const level = (wave: Float32Array, from: number) => {
  let sum = 0
  for (let i = from; i < from + FRAME; i++) sum += wave[i]! ** 2
  return Math.sqrt(sum / FRAME)
}

/** Bỏ khoảng lặng hai đầu, đưa mọi giọng về cùng độ to, và hạ dần ở cuối để khỏi nghe tiếng "tạch". */
export function polish(wave: Float32Array): Int16Array<ArrayBuffer> {
  let [start, end] = [0, wave.length]
  while (start + FRAME < end && level(wave, start) < SILENCE) start += FRAME
  while (end - FRAME > start && level(wave, end - FRAME) < SILENCE) end -= FRAME
  start = Math.max(0, start - KEEP)
  end = Math.min(wave.length, end + KEEP)
  let [sum, peak] = [0, 0]
  for (let i = start; i < end; i++) {
    sum += wave[i]! ** 2
    peak = Math.max(peak, Math.abs(wave[i]!))
  }
  const gain = peak ? Math.min(LOUDNESS / Math.sqrt(sum / (end - start)), PEAK / peak) : 0
  const samples = new Int16Array(end - start)
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.round(wave[start + i]! * gain * Math.min(1, (samples.length - i) / FADE) * 32767)
  }
  return samples
}

/**
 * Ghi sai tần số lấy mẫu đi `pitch` lần thì giọng cao lên bấy nhiêu mà không cần xử lý âm thanh.
 * Phần nhanh lên theo đó được bù lại bằng `playbackRate` lúc phát.
 */
export function wavOf(samples: Int16Array<ArrayBuffer>, pitch: number): Blob {
  const rate = Math.round(SAMPLE_RATE * pitch)
  const head = new DataView(new ArrayBuffer(44))
  const text = (at: number, value: string) => [...value].forEach((letter, i) => head.setUint8(at + i, letter.charCodeAt(0)))
  text(0, 'RIFF')
  head.setUint32(4, 36 + samples.byteLength, true)
  text(8, 'WAVEfmt ')
  head.setUint32(16, 16, true)
  head.setUint16(20, 1, true)
  head.setUint16(22, 1, true)
  head.setUint32(24, rate, true)
  head.setUint32(28, rate * 2, true)
  head.setUint16(32, 2, true)
  head.setUint16(34, 16, true)
  text(36, 'data')
  head.setUint32(40, samples.byteLength, true)
  return new Blob([head, samples], { type: 'audio/wav' })
}
