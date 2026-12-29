import { RANGES, settings } from './settings.svelte'

/** Khoảng trống tối thiểu quanh sách, khớp với 3rem trong app.css. */
const ROOM = 48
/** Các mép kéo được: hướng ngang rồi hướng dọc. */
export const EDGES = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const

const fit = (key: 'bookWidth' | 'bookHeight', value: number, room: number) => {
  const { min, max } = RANGES[key]
  return Math.round(Math.max(min, Math.min(max, room, value)))
}

/** Kéo mép để đổi cỡ sách. Sách luôn nằm giữa nên mép đối diện cũng dời theo, cỡ đổi gấp đôi quãng kéo. */
export function resizeBook(event: PointerEvent, [sideX, sideY]: readonly [number, number], pages: 1 | 2) {
  const grip = event.currentTarget as HTMLElement
  const book = document.querySelector('.book')?.getBoundingClientRect()
  if (event.button !== 0 || !book) return
  event.preventDefault()
  grip.setPointerCapture(event.pointerId)
  const { clientWidth, clientHeight } = document.documentElement
  const move = (now: PointerEvent) => {
    if (now.pointerId !== event.pointerId) return
    if (sideX) {
      const width = book.width + 2 * sideX * (now.clientX - event.clientX)
      settings.bookWidth = fit('bookWidth', width / pages, (clientWidth - ROOM) / pages)
    }
    if (sideY) {
      const height = book.height + 2 * sideY * (now.clientY - event.clientY)
      settings.bookHeight = fit('bookHeight', height, clientHeight - ROOM)
    }
  }
  const stop = new AbortController()
  grip.addEventListener('pointermove', move, { signal: stop.signal })
  grip.addEventListener('lostpointercapture', () => stop.abort(), { signal: stop.signal })
}
