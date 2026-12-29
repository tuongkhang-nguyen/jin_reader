/** Giữ màn hình sáng. Trình duyệt tự nhả khi chuyển tab nên phải xin lại lúc quay về. */
export function keepScreenOn(): () => void {
  let lock: WakeLockSentinel | undefined
  let stopped = false
  const request = async () => {
    if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
    try {
      const next = await navigator.wakeLock.request('screen')
      if (stopped) void next.release()
      else lock = next
    } catch {
      // Máy đang tiết kiệm pin có thể từ chối.
    }
  }
  void request()
  document.addEventListener('visibilitychange', request)
  return () => {
    stopped = true
    document.removeEventListener('visibilitychange', request)
    void lock?.release()
  }
}
