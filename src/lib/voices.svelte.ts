import { aiVoices, findAiVoice, isAiVoice, type AppVoice } from './ai-voice/player.svelte'
import { canSpeak } from './reader/speaker'
import { isNatural, isVietnamese } from './reader/voice-plan'
import { settings } from './settings.svelte'

/** Giọng Việt của trình duyệt; danh sách thường nạp chậm một nhịp sau khi mở trang. */
const system = $state({ list: [] as SpeechSynthesisVoice[] })

function refresh() {
  system.list = speechSynthesis.getVoices().filter(isVietnamese).sort(
    (a, b) => Number(isNatural(b)) - Number(isNatural(a)) || a.name.localeCompare(b.name),
  )
}

if (canSpeak()) {
  refresh()
  speechSynthesis.addEventListener?.('voiceschanged', refresh)
}
findAiVoice().catch(console.error)

/** Chỉ gồm giọng Việt. Giọng nước khác đọc truyện sẽ ra tiếng không hiểu được. */
export const allVoices = (): AppVoice[] => [...system.list, ...aiVoices()]
export const hasVietnameseVoice = () => allVoices().length > 0

/** Giọng cần mạng không dùng được khi đang offline. */
export const usableVoices = () => (navigator.onLine === false ? allVoices().filter((voice) => voice.localService) : allVoices())

export const voiceGroups = () =>
  [
    { label: 'Giọng Việt của trình duyệt', list: allVoices().filter((voice) => !isAiVoice(voice)) },
    { label: 'Giọng AI tiếng Việt', list: allVoices().filter(isAiVoice) },
  ].filter(({ list }) => list.length)
/** Mất mạng mà chỉ có giọng online thì vẫn giữ giọng đó để báo lỗi đúng, vì bỏ trống là máy đọc bằng giọng tiếng Anh. */
export const autoNarrator = () => usableVoices().find(isNatural) ?? usableVoices()[0] ?? allVoices()[0]
export const shortName = (voice: AppVoice) => voice.name.replace(/^Microsoft | Online \(Natural\)| - .*$/g, '')

export const chosenVoice = () =>
  allVoices().find((voice) => voice.voiceURI === settings.narrator) ?? autoNarrator()

/** Tiếng Việt tự nhiên có sẵn trong trình duyệt hiện chỉ có dạng gửi chữ lên máy chủ của hãng. */
export const usesOnlineVoice = () =>
  chosenVoice()?.localService === false ||
  (settings.dramatize && usableVoices().some((voice) => !voice.localService))
