import type { Tone } from './dialogue'
import type { Cast, Gender, Person } from './people'
import type { Sentence } from './speaker'

/** Kiểu giọng người dùng chọn được cho từng nhân vật. */
export const STYLES = {
  man: { label: 'Nam', gender: 'm', ratio: 1, rate: 1 },
  boy: { label: 'Thiếu niên', gender: 'm', ratio: 1.1, rate: 1.05 },
  strong: { label: 'Nam mạnh mẽ', gender: 'm', ratio: 0.94, rate: 1.06 },
  deep: { label: 'Nam trầm', gender: 'm', ratio: 0.84, rate: 0.96 },
  oldMan: { label: 'Ông già', gender: 'm', ratio: 0.8, rate: 0.86 },
  woman: { label: 'Nữ', gender: 'f', ratio: 1, rate: 1 },
  girl: { label: 'Thiếu nữ', gender: 'f', ratio: 1.1, rate: 1.05 },
  gentle: { label: 'Nữ dịu dàng', gender: 'f', ratio: 1.04, rate: 0.92 },
  low: { label: 'Nữ trầm', gender: 'f', ratio: 0.9, rate: 0.97 },
  oldWoman: { label: 'Bà già', gender: 'f', ratio: 0.86, rate: 0.86 },
  child: { label: 'Trẻ con', gender: 'f', ratio: 1.25, rate: 1.06 },
  narrator: { label: 'Giống người kể', gender: '', ratio: 1, rate: 1 },
} as const satisfies Record<string, { label: string; gender: Gender; ratio: number; rate: number }>

export type StyleId = keyof typeof STYLES
export const isStyle = (value: unknown): value is StyleId => typeof value === 'string' && Object.hasOwn(STYLES, value)

/** Kiểu giọng tự chọn; bỏ trống khi chưa rõ nam hay nữ. */
export function autoStyle(name: string, person: Person | undefined): StyleId | undefined {
  if (name === 'Tôi') return 'narrator'
  if (person?.age === 'child') return 'child'
  if (person?.gender === 'm') return person.age === 'old' ? 'oldMan' : 'man'
  if (person?.gender === 'f') return person.age === 'old' ? 'oldWoman' : 'woman'
  return undefined
}

/** Phần tinh chỉnh riêng cho một nhân vật; bỏ trống là để app tự chọn. */
export interface VoiceTweak {
  /** Mã giọng của trình duyệt. Máy khác không có giọng này thì tự chọn lại. */
  voice?: string
  /** Mỗi nấc khoảng 4% cao độ, 5% tốc độ. */
  pitch?: number
  rate?: number
  /** Cách đọc tên, viết bằng âm tiết tiếng Việt. */
  reading?: string
}
export const TWEAK_LIMIT = 5

const MAX_LEADS = 8
/** Giọng chung cho người chưa rõ tên hoặc chưa được xếp giọng. */
const SHARED_SLOT = 3
/** Nhân vật chính là những người nói nhiều nhất, chiếm phần đáng kể lời thoại của truyện. */
export function mainCharacters(cast: Pick<Cast, 'people' | 'leads'> | undefined): string[] {
  if (cast?.leads) return cast.leads
  const people = [...(cast?.people ?? [])]
  const total = people.reduce((sum, [, { lines }]) => sum + lines, 0)
  return people.filter(([, { lines }]) => lines >= Math.max(2, total * 0.03)).slice(0, MAX_LEADS).map(([name]) => name)
}

export interface Role {
  style: StyleId | undefined
  /** Số thứ tự trong nhóm cùng giới, để hai nhân vật chính không trùng giọng. */
  slot: number
  /** Thứ tự trong các nhân vật chính cùng giới; bỏ trống là nhân vật phụ. */
  lead?: number
}

type Styles = Readonly<Record<string, StyleId>>
const genderOf = (style: StyleId | undefined): Gender => (style ? STYLES[style].gender : '')

/** Chỗ ngồi trong dàn giọng: đã nhận là giữ suốt truyện. */
export interface Seat {
  slot: number
  lead?: number
}
/** Theo "giới tính|tên", nên sửa nam thành nữ rồi sửa lại thì vẫn về đúng giọng cũ. */
export type Seats = Readonly<Record<string, Seat>>

const styleIn = (cast: Pick<Cast, 'people'>, chosen: Styles, fromAi: Styles) => (name: string) =>
  chosen[name] ?? fromAi[name] ?? autoStyle(name, cast.people.get(name))

/** Số nhỏ nhất chưa ai dùng. */
function nextFree(used: Set<number>): number {
  let next = 0
  while (used.has(next)) next++
  used.add(next)
  return next
}

/**
 * Xếp giọng cho những người chưa có chỗ; ai có rồi thì giữ nguyên, dù danh sách nhân vật thay đổi.
 * Trả về đúng `seats` cũ khi không có gì mới.
 */
export function takeSeats(seats: Seats, cast: Pick<Cast, 'people' | 'leads'>, extra: readonly string[], chosen: Styles, fromAi: Styles): Seats {
  const styleOf = styleIn(cast, chosen, fromAi)
  const used = { slot: new Map<string, Set<number>>(), lead: new Map<string, Set<number>>() }
  const taken = (kind: 'slot' | 'lead', gender: string) => {
    let set = used[kind].get(gender)
    if (!set) used[kind].set(gender, (set = new Set()))
    return set
  }
  for (const [key, { slot, lead }] of Object.entries(seats)) {
    const gender = key.slice(0, key.indexOf('|'))
    taken('slot', gender).add(slot)
    if (lead !== undefined) taken('lead', gender).add(lead)
  }
  const leads = mainCharacters(cast)
  const isLead = new Set(leads)
  const next: Record<string, Seat> = {}
  for (const name of new Set([...leads, ...cast.people.keys(), ...extra, ...Object.keys(chosen)])) {
    const gender = genderOf(styleOf(name))
    const key = `${gender}|${name}`
    const seat = seats[key]
    // Chưa rõ nam nữ thì chưa có giọng riêng, nên không chiếm chỗ của người khác.
    const wantsLead = isLead.has(name) && gender && seat?.lead === undefined
    if (seat && !wantsLead) continue
    next[key] = { slot: seat?.slot ?? nextFree(taken('slot', gender)), ...(wantsLead ? { lead: nextFree(taken('lead', gender)) } : {}) }
  }
  return Object.keys(next).length ? { ...seats, ...next } : seats
}

/** Khi có bảng nhân vật mới của AI: trả lại chỗ của những tên đã gộp, không phải người, hoặc không còn là nhân vật chính. */
export function trimSeats(seats: Seats, cast: Pick<Cast, 'people' | 'leads'>, chosen: Styles, fromAi: Styles): Seats {
  const styleOf = styleIn(cast, chosen, fromAi)
  const leads = new Set(mainCharacters(cast))
  return Object.fromEntries(
    Object.entries(seats).flatMap(([key, { slot, lead }]) => {
      const name = key.slice(key.indexOf('|') + 1)
      if (!cast.people.has(name) || key !== `${genderOf(styleOf(name))}|${name}`) return []
      return [[key, leads.has(name) && lead !== undefined ? { slot, lead } : { slot }]]
    }),
  )
}

/** Người chưa có chỗ (đang quét nhân vật) thì đọc bằng giọng chung của giới đó. */
export function castRoles(seats: Seats, cast: Pick<Cast, 'people'>, extra: readonly string[], chosen: Styles, fromAi: Styles): Map<string, Role> {
  const styleOf = styleIn(cast, chosen, fromAi)
  return new Map(
    [...new Set([...cast.people.keys(), ...extra, ...Object.keys(chosen), ...Object.keys(fromAi)])].map((name) => {
      const style = styleOf(name)
      return [name, { style, ...(seats[`${genderOf(style)}|${name}`] ?? { slot: SHARED_SLOT }) }]
    }),
  )
}

type VoiceInfo = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'voiceURI'> & { gender?: 'm' | 'f' }

const plainName = (voice: VoiceInfo) => voice.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** API của trình duyệt không cho biết giới tính của giọng, nên phải nhận qua tên. */
export function voiceGender(voice: VoiceInfo): Gender {
  if (voice.gender) return voice.gender
  const name = plainName(voice)
  if (/hoai ?my|\blinh\b|female|\bnu\b|zira|aria|jenny|samantha/.test(name)) return 'f'
  if (/nam ?minh|\bmicrosoft an\b|\bmale\b|\bnam\b|david|mark/.test(name)) return 'm'
  return ''
}

export const isNatural = (voice: VoiceInfo) => /natural|neural|\(AI\)$/i.test(voice.name)

/**
 * Chỉ giọng Việt mới được đọc truyện. Giọng đa ngôn ngữ của Edge (Andrew, Ava...) gốc là tiếng nước khác,
 * có câu đọc ra tiếng không phải tiếng Việt, nên không dùng.
 */
export const isVietnamese = (voice: Pick<VoiceInfo, 'lang'>) => /^vi\b/i.test(voice.lang.replace('_', '-'))

export interface VoicePlan<V> {
  voice: V | undefined
  pitch: number
  rate: number
  volume: number
  /** Khoảng lặng trước câu, mili giây. */
  pause: number
}

/**
 * Cao độ của giọng có sẵn trong Windows chạy theo thang riêng: đo thật thì mức 0 và 2
 * chỉ lệch khoảng 0,75 và 1,34 lần. Các giọng khác nhân thẳng theo tỉ lệ.
 */
function pitchFor(ratio: number, voice: VoiceInfo | undefined): number {
  const pitch = voice?.localService && /^microsoft/i.test(voice.name) ? 1 + Math.log(ratio) / Math.log(1.34) : ratio
  return Math.round(Math.min(2, Math.max(0, pitch)) * 100) / 100
}

/** Mức lệch cho từng nhân vật dùng chung một giọng. Bỏ mức 1 khi giọng đó cũng là người kể. */
const SPREAD = [1, 0.9, 1.1, 0.82, 1.17]
const SPREAD_SHARED = { m: [0.91, 0.83, 1.09, 0.76, 1.16], f: [1.1, 0.91, 1.2, 0.84, 1.28] }
/** Chưa rõ nam nữ: chỉ lệch nhẹ để biết là lời thoại. */
const UNSURE = [1.07, 0.93, 1.13, 0.88]
const MAN_BY_WOMAN = [0.72, 0.65, 0.79, 0.6, 0.84]
const WOMAN_BY_MAN = [1.28, 1.19, 1.34, 1.14, 1.24]

const TONE_EFFECT: Record<Tone, { ratio: number; rate: number; volume: number }> = {
  plain: { ratio: 1, rate: 1, volume: 1 },
  excited: { ratio: 1.04, rate: 1.05, volume: 1 },
  shout: { ratio: 1.08, rate: 1.1, volume: 1 },
  whisper: { ratio: 0.96, rate: 0.9, volume: 0.6 },
  cold: { ratio: 0.93, rate: 0.91, volume: 1 },
  sad: { ratio: 0.96, rate: 0.86, volume: 0.85 },
  happy: { ratio: 1.05, rate: 1.04, volume: 1 },
  angry: { ratio: 1.04, rate: 1.07, volume: 1 },
  fear: { ratio: 1.07, rate: 1.06, volume: 0.8 },
  tender: { ratio: 1.02, rate: 0.92, volume: 0.85 },
  mocking: { ratio: 1.05, rate: 0.93, volume: 1 },
  urgent: { ratio: 1.05, rate: 1.14, volume: 1 },
  solemn: { ratio: 0.94, rate: 0.89, volume: 1 },
  tired: { ratio: 0.94, rate: 0.85, volume: 0.75 },
}

/** Người kể chỉ nhấn nhá vừa phải, nếu không sẽ lẫn với lời thoại. */
const NARRATION = 0.6
/** Giọng online tự để sẵn gần một giây lặng giữa hai câu, nên chỉ thêm một chút. */
const PAUSES = [0, 80, 200, 400]
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export type Line = Partial<Pick<Sentence, 'text' | 'speaker' | 'tone' | 'level' | 'lift' | 'pace' | 'pause' | 'arc'>>

/** Giọng lên xuống theo cảm xúc và theo mạch câu: mở đoạn cao, kết đoạn hạ và chậm lại. */
function delivery({ text = '', speaker, tone = 'plain', level = 2, lift = 0, pace = 0, pause = 0, arc = 0 }: Line, expression: number) {
  const effect = TONE_EFFECT[tone]
  const share = expression * (speaker ? 1 : NARRATION)
  const strength = (share * level) / 2
  const asks = /\?["”’»)\]]*$/.test(text) ? 1.03 : 1
  // Cảm xúc chỉ được kéo cao độ trong khoảng hẹp, nếu không cùng một người nghe như hai người.
  const room = 1 + 0.06 * (1 + expression)
  return {
    ratio: clamp(effect.ratio ** strength * (1.04 ** lift * asks) ** share * 1.03 ** (arc * expression), 1 / room, room),
    rate: clamp(effect.rate ** strength * 1.06 ** (pace * share) * (arc === -1 ? 0.97 ** expression : 1), 0.7, 1.35),
    volume: clamp(effect.volume ** strength, 0.35, 1),
    pause: Math.round(PAUSES[pause]! * Math.min(1.5, expression)),
  }
}

const LEAD_PACE = [1, 0.95, 1.05, 0.92, 1.08]
/** Khi số nhân vật chính nhiều hơn số giọng. */
const LEAD_SPREAD = [1, 0.88, 1.13]

/** Các giọng Việt cho nhân vật. Không bao giờ có giọng người kể. */
const castVoices = <V extends VoiceInfo>(voices: readonly V[], gender: Gender, narrator: V | undefined): V[] =>
  voices.filter((item) => item.voiceURI !== narrator?.voiceURI && isNatural(item) && voiceGender(item) === gender)

interface PlanOptions<V> {
  narrator: V | undefined
  voices: readonly V[]
  roles: Map<string, Role>
  rate: number
  /** Mức nhấn nhá: 0 là đọc đều, 1 là vừa, 2 là rất mạnh. */
  expression: number
  tweaks?: Readonly<Record<string, VoiceTweak>>
  /** Giọng đang trục trặc. Chỉ người dùng giọng đó đọc tạm giọng khác, những người còn lại giữ nguyên. */
  isBroken?: (voice: V) => boolean
}

/** Giọng đọc thay khi giọng người kể trục trặc: ưu tiên cùng giới và không cần mạng, vì thường là do mạng. */
function standIn<V extends VoiceInfo>(narrator: V, voices: readonly V[], isBroken: (voice: V) => boolean): V | undefined {
  const score = (voice: V) => (voiceGender(voice) === voiceGender(narrator) ? 4 : 0) + (isNatural(voice) ? 2 : 0) + (voice.localService ? 1 : 0)
  const free = voices.filter((voice) => isVietnamese(voice) && voice.voiceURI !== narrator.voiceURI && !isBroken(voice))
  const best = Math.max(...free.map(score))
  // Nhân vật chính dùng các giọng đầu danh sách, nên lấy từ cuối lên.
  return free.findLast((voice) => score(voice) === best)
}

export function planVoice<V extends VoiceInfo>(line: Line, options: PlanOptions<V>): VoicePlan<V> {
  const plan = pickVoice(line, options)
  const { narrator, voices, isBroken } = options
  if (!narrator || !isBroken?.(narrator) || plan.voice?.voiceURI !== narrator.voiceURI) return plan
  return { ...plan, voice: standIn(narrator, voices, isBroken) ?? narrator }
}

function pickVoice<V extends VoiceInfo>(line: Line, options: PlanOptions<V>): VoicePlan<V> {
  const { narrator, roles, rate, expression, tweaks = {}, isBroken } = options
  const voices = options.voices.filter(isVietnamese)
  const { speaker } = line
  const effect = delivery(line, expression)
  const speed = (own: number) => clamp(rate * own * effect.rate, 0.4, 3)
  if (!speaker) {
    return { voice: narrator, pitch: pitchFor(effect.ratio, narrator), rate: speed(1), volume: effect.volume, pause: effect.pause }
  }
  const role: Role =
    speaker === '*m' ? { style: 'man', slot: SHARED_SLOT }
    : speaker === '*f' ? { style: 'woman', slot: SHARED_SLOT }
    : (roles.get(speaker) ?? { style: undefined, slot: SHARED_SLOT })
  const style = role.style && STYLES[role.style]
  const tweak = tweaks[speaker] ?? {}
  const own = tweak.voice ? voices.find((item) => item.voiceURI === tweak.voice) : undefined
  let voice = narrator
  let ratio = style ? style.ratio : UNSURE[role.slot % UNSURE.length]!

  const others = style?.gender ? castVoices(voices, style.gender, narrator) : []
  let shared = true

  if (own) voice = own
  else if (others.length && role.lead !== undefined) {
    voice = others[role.lead % others.length]
    ratio *= LEAD_SPREAD[Math.floor(role.lead / others.length) % LEAD_SPREAD.length]!
    shared = role.lead >= others.length
  } else if (others.length && style?.gender) {
    // Nhân vật phụ nhường giọng nguyên bản cho nhân vật chính, chỉ dùng bản đã lệch cao độ.
    voice = others[role.slot % others.length]
    const spread = SPREAD_SHARED[style.gender]
    ratio *= spread[Math.floor(role.slot / others.length) % spread.length]!
  } else if (style?.gender) {
    const { gender } = style
    const same = voices.filter((item) => voiceGender(item) === gender)
    const natural = same.filter(isNatural)
    const pool = natural.length ? natural : same
    if (pool.length) {
      voice = pool[role.slot % pool.length]!
      const spread = voice.voiceURI === narrator?.voiceURI ? SPREAD_SHARED[gender] : SPREAD
      ratio *= spread[Math.floor(role.slot / pool.length) % spread.length]!
    } else {
      const narratorGender = narrator && voiceGender(narrator)
      const spread = !narratorGender ? SPREAD_SHARED[gender] : gender === 'm' ? MAN_BY_WOMAN : WOMAN_BY_MAN
      ratio *= spread[role.slot % spread.length]!
    }
  }
  if (isBroken && voice && voice.voiceURI !== narrator?.voiceURI && isBroken(voice)) {
    return pickVoice(line, { ...options, voices: voices.filter((item) => !isBroken(item)), isBroken: undefined })
  }
  ratio *= 1.04 ** (tweak.pitch ?? 0)
  // Nhân vật chính cùng giới còn khác nhau ở nhịp nói, không chỉ ở cao độ.
  const pace = role.lead !== undefined && !own && shared ? LEAD_PACE[role.lead % LEAD_PACE.length]! : 1
  return {
    voice,
    pitch: pitchFor(ratio * effect.ratio, voice),
    rate: speed((style?.rate ?? 1) * pace * 1.05 ** (tweak.rate ?? 0)),
    volume: effect.volume,
    pause: effect.pause,
  }
}
