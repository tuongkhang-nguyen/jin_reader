import { db, getMeta, setMeta, type ReadingDay } from '../db'
import { newId, saveRecord } from '../records'

/** Ngày theo giờ của máy, dạng 2026-12-31. */
export const dayKey = (time: number | Date = Date.now()) => new Date(time).toLocaleDateString('sv')

const TICK = 5_000
const IDLE_AFTER = 120_000
/** Bước nhảy lớn hơn mức này là chuyển chỗ, không phải đọc. */
const MAX_STEP = 6_000

async function deviceId(): Promise<string> {
  return db.transaction('rw', db.meta, async () => {
    const existing = await getMeta<string>('device')
    if (existing) return existing
    const id = newId()
    await setMeta('device', id)
    return id
  })
}

/** Tính thời gian thực sự đọc: màn hình đang mở và có thao tác trong hai phút gần nhất. */
export class ReadingClock {
  #book: { id: string; title: string }
  #busy: () => boolean
  #seconds = 0
  #chars = 0
  #lastActive = Date.now()
  #lastTick = Date.now()
  #timer: ReturnType<typeof setInterval>
  #writing = Promise.resolve()

  constructor(book: { id: string; title: string }, busy: () => boolean) {
    this.#book = book
    this.#busy = busy
    this.#timer = setInterval(() => this.#tick(), TICK)
  }

  touch() {
    this.#lastActive = Date.now()
  }

  moved(chars: number) {
    this.touch()
    if (chars > 0 && chars <= MAX_STEP) this.#chars += chars
  }

  #tick() {
    const now = Date.now()
    const elapsed = Math.min(now - this.#lastTick, TICK * 2)
    this.#lastTick = now
    const active = this.#busy() || now - this.#lastActive < IDLE_AFTER
    if (active && (document.visibilityState === 'visible' || this.#busy())) this.#seconds += elapsed / 1000
    if (this.#seconds >= 20) this.flush()
  }

  flush() {
    const seconds = Math.round(this.#seconds)
    const chars = Math.round(this.#chars)
    if (seconds < 1) return
    this.#seconds = 0
    this.#chars = 0
    const { id: bookId, title } = this.#book
    this.#writing = this.#writing
      .then(async () => {
        const day = dayKey()
        const id = `${await deviceId()}-${day}-${bookId}`
        const row: ReadingDay = (await db.days.get(id)) ?? { id, day, bookId, title, seconds: 0, chars: 0, updatedAt: 0 }
        await saveRecord('day', {
          ...row,
          seconds: row.seconds + seconds,
          chars: row.chars + chars,
          updatedAt: Date.now(),
        })
      })
      .catch(console.error)
  }

  stop() {
    this.#tick()
    clearInterval(this.#timer)
    this.flush()
  }
}
