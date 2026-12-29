import { registerSW } from 'virtual:pwa-register'

/** Sự kiện chỉ có trên Chromium nên chưa có trong kiểu chuẩn của TypeScript. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>
}

interface LaunchQueue {
  setConsumer(consumer: (params: { files: FileSystemFileHandle[] }) => void): void
}

const IOS_HINT_KEY = 'jin-reader:ios-hint-closed'

const onIosBrowser = () => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  return ios && !matchMedia('(display-mode: standalone)').matches
}

function hintClosed() {
  try {
    return localStorage.getItem(IOS_HINT_KEY) !== null
  } catch {
    return false
  }
}

let installEvent: InstallPromptEvent | undefined
let applyUpdate: ((reload?: boolean) => Promise<void>) | undefined

export const pwa = $state({
  updateReady: false,
  installable: false,
  iosHint: false,
  /** File epub được mở bằng app từ trình quản lý file, chờ tủ sách thêm vào. */
  files: [] as File[],
})

export function startPwa() {
  // Không tự tải lại khi có bản mới, để không cắt ngang lúc đang đọc.
  applyUpdate = registerSW({ onNeedRefresh: () => (pwa.updateReady = true) })
  pwa.iosHint = onIosBrowser() && !hintClosed()

  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    installEvent = event as InstallPromptEvent
    pwa.installable = true
  })
  addEventListener('appinstalled', () => (pwa.installable = false))

  const queue = (window as { launchQueue?: LaunchQueue }).launchQueue
  queue?.setConsumer(async ({ files }) => {
    if (!files.length) return
    pwa.files = await Promise.all(files.map((handle) => handle.getFile()))
    location.hash = '#/'
  })
}

export async function installApp() {
  // Trình duyệt chỉ cho dùng mỗi sự kiện một lần.
  pwa.installable = false
  await installEvent?.prompt()
}

export const updateApp = () => applyUpdate?.(true)

export function closeIosHint() {
  pwa.iosHint = false
  try {
    localStorage.setItem(IOS_HINT_KEY, '1')
  } catch {
    // Không lưu được thì lần sau hiện lại.
  }
}
