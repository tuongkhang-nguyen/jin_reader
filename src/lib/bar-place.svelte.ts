/** Vị trí thanh nghe đọc do người dùng kéo tới. Lưu trên máy này, vì mỗi màn hình hợp một chỗ khác nhau. */
const KEY = 'jin-reader:bar-place'
/** Kéo chưa quá chừng này pixel thì vẫn là bấm nút. */
const THRESHOLD = 5
const EDGE = 8
const STEP = 16

/** Tỉ lệ 0 đến 1 của khoảng trống còn lại, nên thanh luôn nằm trọn trong màn hình dù đổi cỡ cửa sổ. */
interface Place {
  x: number
  y: number
}

const share = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1

function load(): Place | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Place> | null
    return saved && share(saved.x) && share(saved.y) ? { x: saved.x, y: saved.y } : undefined
  } catch {
    return undefined
  }
}

let place = $state.raw(load())

function save(next: Place | undefined) {
  place = next
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    // Chế độ ẩn danh có thể chặn localStorage; vị trí vẫn dùng được trong phiên này.
  }
}

/** Đưa góc trên bên trái của thanh tới một điểm trên màn hình. */
function placeAt(bar: HTMLElement, left: number, top: number): Place {
  const { clientWidth, clientHeight } = document.documentElement
  const along = (at: number, room: number) => (room > 0 ? Math.min(1, Math.max(0, (at - EDGE) / room)) : 0.5)
  return {
    x: along(left, clientWidth - bar.offsetWidth - 2 * EDGE),
    y: along(top, clientHeight - bar.offsetHeight - 2 * EDGE),
  }
}

export const barPlace = {
  get moved() {
    return !!place
  },
  get style() {
    if (!place) return undefined
    const at = (value: number) => `calc(${EDGE}px + ${value} * (100% - ${2 * EDGE}px))`
    return `left: ${at(place.x)}; top: ${at(place.y)}; bottom: auto; translate: ${-place.x * 100}% ${-place.y * 100}%`
  },
  reset: () => save(undefined),
  nudge(event: KeyboardEvent, bar: HTMLElement) {
    const move = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key]
    if (!move) return
    // Không để phím mũi tên lật trang.
    event.preventDefault()
    event.stopPropagation()
    const { left, top } = bar.getBoundingClientRect()
    save(placeAt(bar, left + move[0]!, top + move[1]!))
  },
}

/** Kéo được từ bất cứ chỗ nào trên thanh, kể cả trên nút; chỉ trừ thanh trượt tốc độ. */
export function draggable(bar: HTMLElement) {
  let start: { id: number; x: number; y: number; left: number; top: number } | undefined
  let dragged = false

  const down = (event: PointerEvent) => {
    dragged = false
    if (start || event.button !== 0 || (event.target as Element).closest('input')) return
    const { left, top } = bar.getBoundingClientRect()
    start = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top }
  }
  const move = (event: PointerEvent) => {
    if (event.pointerId !== start?.id) return
    const [dx, dy] = [event.clientX - start.x, event.clientY - start.y]
    if (!dragged) {
      if (Math.hypot(dx, dy) < THRESHOLD) return
      dragged = true
      bar.setPointerCapture(event.pointerId)
    }
    place = placeAt(bar, start.left + dx, start.top + dy)
  }
  const up = (event: PointerEvent) => {
    if (event.pointerId !== start?.id) return
    start = undefined
    if (dragged) save(place)
  }
  /** Thả tay sau khi kéo thì không tính là bấm nút. */
  const click = (event: MouseEvent) => {
    if (!dragged) return
    dragged = false
    event.preventDefault()
    event.stopPropagation()
  }
  bar.addEventListener('pointerdown', down)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  bar.addEventListener('click', click, true)
  return () => {
    bar.removeEventListener('pointerdown', down)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    bar.removeEventListener('click', click, true)
  }
}
