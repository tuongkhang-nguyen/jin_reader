import type { Snippet } from 'svelte'
import { settings } from './settings.svelte'

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${body}</svg>`

interface Disguise {
  /** Tên file hiện ở đầu trang. */
  name: string
  /** Tên trên tab trình duyệt. */
  tab: string
  menu: string[]
  /** Đi kèm số chương ở thanh dưới, thay cho tên chương. */
  section: string
  status: string
  files?: string[]
  icon: string
}

export const DISGUISES: Record<'code' | 'office', Disguise> = {
  code: {
    name: 'architecture.md',
    tab: 'architecture.md - api-gateway',
    menu: ['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal', 'Help'],
    section: 'main · section',
    status: ' · UTF-8 · LF · Markdown',
    files: [
      'api-gateway', '  .github', '  docs', '    architecture.md', '    deployment.md', '    runbook.md', '  src', '    middleware',
      '    routes', '    services', '    config.ts', '    server.ts', '  tests', '  .env.example', '  .gitignore', '  docker-compose.yml',
      '  Dockerfile', '  package.json', '  README.md', '  tsconfig.json',
    ],
    icon: svg('<rect width="32" height="32" rx="6" fill="#22272e"/><path d="M12 10l-6 6 6 6M20 10l6 6-6 6" fill="none" stroke="#6cb2f0" stroke-width="3"/>'),
  },
  office: {
    name: 'Báo cáo tiến độ',
    tab: 'Báo cáo tiến độ',
    menu: ['Tệp', 'Chỉnh sửa', 'Xem', 'Chèn', 'Định dạng', 'Công cụ', 'Trợ giúp'],
    section: 'Mục',
    status: '',
    icon: svg('<path d="M7 2h13l6 6v22H7z" fill="#fff" stroke="#5b6b82" stroke-width="2"/><path d="M11 13h11M11 18h11M11 23h7" stroke="#5b6b82" stroke-width="2"/>'),
  },
}

/** Màn hình làm việc giả che kín trang đọc. Đang nghe thì trang đọc gửi sang thanh điều khiển để hiện trên màn hình che. */
export const cover = $state<{ open: boolean; listening?: { bar: Snippet; toggle: () => void } }>({ open: false })

export const pageTitle = (real: string) => (settings.disguise ? DISGUISES[settings.disguiseAs].tab : real)

/** Đổi biểu tượng trên tab, vì hình quyển sách lộ ngay dù tên đã đổi. */
export function applyIcon() {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) return
  link.dataset.real ??= link.getAttribute('href') ?? ''
  link.href = settings.disguise ? `data:image/svg+xml,${encodeURIComponent(DISGUISES[settings.disguiseAs].icon)}` : link.dataset.real
}
