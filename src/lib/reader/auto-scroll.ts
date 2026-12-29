/** Tự cuộn đều. `speed` tính bằng pixel mỗi giây và được đọc lại liên tục nên chỉnh là đổi ngay. */
export function autoScroll(scroller: HTMLElement, speed: () => number, onEnd: () => void): () => void {
  let frame = 0
  let last: number | undefined
  let rest = 0
  const tick = (now: number) => {
    // Quay lại sau khi chuyển tab thì không cuộn bù một đoạn dài.
    const elapsed = Math.min(100, now - (last ?? now))
    last = now
    rest += (speed() * elapsed) / 1000
    const pixels = Math.trunc(rest)
    rest -= pixels
    if (pixels) scroller.scrollTop += pixels
    if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) {
      onEnd()
      return
    }
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(frame)
}
