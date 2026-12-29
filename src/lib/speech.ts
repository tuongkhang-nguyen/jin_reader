import { aiVoiceBusy, cancelAiVoice, isAiVoice, speakAiVoice, type AiUtterance, type AppVoice } from './ai-voice/player.svelte'

/** Một câu cần đọc. Người gọi không cần biết nó được đọc bằng trình duyệt hay bằng giọng AI. */
export interface Utterance extends Omit<AiUtterance, 'voice'> {
  voice: AppVoice | undefined
  /** Giọng của trình duyệt báo khi bắt đầu mỗi từ; giọng AI thì không. */
  onboundary?: (() => void) | null
}

/** Giữ tham chiếu, nếu không Chrome có thể thu hồi và mất sự kiện `end`. */
let current: SpeechSynthesisUtterance | undefined

export function speak(line: Utterance) {
  const { voice } = line
  if (voice && isAiVoice(voice)) return speakAiVoice(line as AiUtterance)
  const utterance = new SpeechSynthesisUtterance(line.text)
  if (voice) utterance.voice = voice as SpeechSynthesisVoice
  const { rate, pitch, volume } = line
  Object.assign(utterance, { lang: voice?.lang ?? 'vi-VN', rate, pitch, volume })
  utterance.onstart = () => line.onstart?.()
  utterance.onboundary = () => line.onboundary?.()
  utterance.onend = () => line.onend?.()
  utterance.onerror = ({ error }) => line.onerror?.({ error })
  current = utterance
  speechSynthesis.speak(current)
}

/** `force`: hủy cả khi không có gì đang đọc. Bình thường thì tránh, vì nó làm giọng online khởi động chậm hơn. */
export function hush(force = false) {
  if (aiVoiceBusy()) cancelAiVoice()
  if (force || speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel()
}
