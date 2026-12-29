interface SwipeHandlers {
  onDrag: (distance: number) => void
  onRelease: (distance: number, velocity: number) => void
  /** Chạm nhanh. Không dùng `click` vì Chrome bỏ qua click của cú chạm ngay sau khi vuốt. */
  onTap: (x: number, y: number) => void
}

const START_DISTANCE = 10
const LONG_PRESS = 450

/** Vuốt ngang bằng ngón tay hoặc bút. Chuột được bỏ qua vì kéo chuột là để chọn chữ. */
export function listenSwipe(el: HTMLElement, { onDrag, onRelease, onTap }: SwipeHandlers): () => void {
  let pointer: number | undefined
  let startX = 0
  let startY = 0
  let startTime = 0
  let swiping = false
  let lastX = 0
  let lastTime = 0
  let velocity = 0

  // Thao tác đã xử lý ở đây có thể vẫn sinh ra click, không được tính thêm lần nữa.
  let swallowing = false
  const swallow = (event: Event) => {
    if (swallowing) event.stopPropagation()
    swallowing = false
  }

  const down = (event: PointerEvent) => {
    swallowing = false // Lần chạm mới, click của lần trước không còn nữa.
    if (event.pointerType === 'mouse') return
    if (!event.isPrimary) {
      // Ngón thứ hai chạm vào nghĩa là đang phóng to, không phải lật trang.
      finish(0, 0)
      return
    }
    pointer = event.pointerId
    startX = lastX = event.clientX
    startY = event.clientY
    startTime = lastTime = event.timeStamp
    velocity = 0
    swiping = false
  }
  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    const x = event.clientX - startX
    if (!swiping) {
      if (Math.hypot(x, event.clientY - startY) < START_DISTANCE) return
      const vertical = Math.abs(event.clientY - startY) > Math.abs(x)
      const selecting = !getSelection()?.isCollapsed
      if (vertical || selecting) {
        pointer = undefined
        return
      }
      swiping = true
      el.setPointerCapture(event.pointerId)
    }
    const elapsed = event.timeStamp - lastTime
    if (elapsed > 0) velocity = 0.6 * ((event.clientX - lastX) / elapsed) + 0.4 * velocity
    lastX = event.clientX
    lastTime = event.timeStamp
    onDrag(x)
  }
  const finish = (distance: number, speed: number) => {
    if (swiping) {
      onRelease(distance, speed)
      swallowing = true
    }
    pointer = undefined
    swiping = false
  }
  const up = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    const quick = event.timeStamp - startTime < LONG_PRESS
    if (!swiping && quick && !(event.target as Element).closest('a[href], [data-goto]')) {
      pointer = undefined
      swallowing = true
      onTap(event.clientX, event.clientY)
      return
    }
    const paused = event.timeStamp - lastTime > 80
    finish(event.clientX - startX, paused ? 0 : velocity)
  }
  const cancel = (event: PointerEvent) => {
    if (event.pointerId === pointer) finish(0, 0)
  }

  el.addEventListener('click', swallow, { capture: true })
  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', cancel)
  return () => {
    el.removeEventListener('click', swallow, { capture: true })
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', cancel)
  }
}
