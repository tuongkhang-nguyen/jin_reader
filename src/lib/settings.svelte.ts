import { customPalette, isHexColor } from './color'

export const FONTS = {
  literata: { label: 'Literata', stack: "'Literata Variable', Georgia, serif" },
  notoSerif: { label: 'Noto Serif', stack: "'Noto Serif Variable', Georgia, serif" },
  beVietnam: { label: 'Be Vietnam Pro', stack: "'Be Vietnam Pro', system-ui, sans-serif" },
  system: { label: 'Font của máy', stack: 'system-ui, sans-serif' },
} as const

/** `sample` là màu nền và màu chữ của ô mẫu, phải khớp với app.css. */
export const THEMES = {
  light: { label: 'Sáng', sample: ['#f7f8f6', '#1c211f'] },
  paper: { label: 'Giấy', sample: ['#f2e8d3', '#35291c'] },
  leaf: { label: 'Lá', sample: ['#dcebdd', '#1f3126'] },
  gray: { label: 'Xám', sample: ['#3b3f3e', '#eceeed'] },
  dark: { label: 'Tối', sample: ['#161a19', '#e2e6e4'] },
  ember: { label: 'Đêm ấm', sample: ['#1d1611', '#e0c9a8'] },
  oled: { label: 'Đen', sample: ['#000000', '#d6dad8'] },
} as const

export const DISGUISE_LOOKS = { code: 'Lập trình', office: 'Văn phòng' } as const
const MODES = ['scroll', 'paged'] as const

export interface Settings {
  theme: keyof typeof THEMES | 'custom'
  customBg: string
  customInk: string
  font: keyof typeof FONTS
  fontSize: number
  fontWeight: number
  lineHeight: number
  /** Tính theo phần trăm của cỡ chữ. */
  letterSpacing: number
  /** Khoảng cách giữa các đoạn, tính theo em. */
  paragraphGap: number
  /** Độ rộng cột chữ, tính theo số ký tự. */
  columnWidth: number
  /** Lề hai bên, tính theo pixel. */
  margin: number
  /** Độ đậm của màu chữ so với nền, 60 đến 100. */
  contrast: number
  /** Tốc độ tự cuộn, pixel mỗi giây. */
  scrollSpeed: number
  /** Tốc độ giọng đọc, 1 là bình thường. */
  voiceRate: number
  /** Mã giọng đọc của máy; rỗng nghĩa là tự chọn giọng Việt. */
  narrator: string
  /** Đổi giọng theo nhân vật khi nghe đọc. */
  dramatize: boolean
  /** Mức lên xuống giọng: 0 là đọc đều, 2 là rất mạnh. */
  expression: number
  mode: (typeof MODES)[number]
  spread: boolean
  /** Thu cả trang đọc lại như một cuốn sách ở giữa màn hình. */
  compact: boolean
  /** Khi thu gọn: bề rộng một trang và chiều cao cuốn sách, tính theo pixel. */
  bookWidth: number
  bookHeight: number
  /** Cỡ chữ riêng khi thu gọn, vì trang nhỏ cần chữ nhỏ hơn. */
  bookFontSize: number
  animate: boolean
  indent: boolean
  justify: boolean
  clean: boolean
  keepAwake: boolean
  /** Trang đọc trông như tài liệu công việc, kèm phím che nhanh. */
  disguise: boolean
  disguiseAs: keyof typeof DISGUISE_LOOKS
}

export const RANGES = {
  fontSize: { min: 14, max: 34, step: 1 },
  fontWeight: { min: 300, max: 700, step: 50 },
  lineHeight: { min: 1.3, max: 2.4, step: 0.1 },
  letterSpacing: { min: 0, max: 10, step: 1 },
  paragraphGap: { min: 0, max: 2, step: 0.1 },
  columnWidth: { min: 40, max: 110, step: 5 },
  margin: { min: 8, max: 64, step: 4 },
  contrast: { min: 60, max: 100, step: 5 },
  bookWidth: { min: 280, max: 800, step: 10 },
  bookHeight: { min: 360, max: 1200, step: 10 },
  bookFontSize: { min: 12, max: 34, step: 1 },
  scrollSpeed: { min: 10, max: 160, step: 5 },
  voiceRate: { min: 0.5, max: 2.5, step: 0.1 },
  expression: { min: 0, max: 2, step: 0.5 },
} as const

const TOGGLES = ['spread', 'compact', 'animate', 'indent', 'justify', 'clean', 'keepAwake', 'dramatize', 'disguise'] as const

const prefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

export const defaultSettings = (): Settings => ({
  theme: prefersDark() ? 'dark' : 'light',
  customBg: '#e8e0ee',
  customInk: '#2b2333',
  font: 'literata',
  fontSize: 19,
  fontWeight: 400,
  lineHeight: 1.7,
  letterSpacing: 0,
  paragraphGap: 0.8,
  columnWidth: 65,
  margin: 20,
  contrast: 90,
  scrollSpeed: 40,
  voiceRate: 1,
  narrator: '',
  dramatize: true,
  expression: 1,
  mode: 'scroll',
  spread: true,
  compact: false,
  bookWidth: 380,
  bookHeight: 560,
  bookFontSize: 16,
  animate: true,
  indent: false,
  justify: false,
  clean: true,
  keepAwake: true,
  disguise: false,
  disguiseAs: 'code',
})

/** Bỏ qua giá trị lạ, vì dữ liệu có thể đến từ bản app cũ hoặc file sao lưu bị sửa. */
export function parseSettings(input: unknown): Settings {
  const result = defaultSettings()
  if (!input || typeof input !== 'object') return result
  const raw = input as Record<string, unknown>
  if (typeof raw.theme === 'string' && (raw.theme === 'custom' || Object.hasOwn(THEMES, raw.theme))) {
    result.theme = raw.theme as Settings['theme']
  }
  if (typeof raw.narrator === 'string') result.narrator = raw.narrator
  if (isHexColor(raw.customBg)) result.customBg = raw.customBg
  if (isHexColor(raw.customInk)) result.customInk = raw.customInk
  if (typeof raw.font === 'string' && Object.hasOwn(FONTS, raw.font)) result.font = raw.font as Settings['font']
  if (typeof raw.disguiseAs === 'string' && Object.hasOwn(DISGUISE_LOOKS, raw.disguiseAs)) {
    result.disguiseAs = raw.disguiseAs as Settings['disguiseAs']
  }
  result.mode = MODES.find((mode) => mode === raw.mode) ?? result.mode
  for (const key of Object.keys(RANGES) as (keyof typeof RANGES)[]) {
    const value = raw[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      result[key] = Math.min(RANGES[key].max, Math.max(RANGES[key].min, value))
    }
  }
  for (const key of TOGGLES) {
    if (typeof raw[key] === 'boolean') result[key] = raw[key]
  }
  return result
}

const KEY = 'jin-reader:settings'

function load(): Settings {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return defaultSettings()
  }
}

export const settings = $state<Settings>(load())

export const replaceSettings = (next: unknown) => Object.assign(settings, parseSettings(next))

/** Về mặc định nhưng giữ màu nền và chế độ đọc, vì đó là lựa chọn chứ không phải tinh chỉnh. */
export function resetSettings() {
  // Giữ cả ngụy trang: tự tắt nó giữa văn phòng thì hỏng việc.
  const { theme, customBg, customInk, mode, compact, narrator, disguise, disguiseAs } = settings
  Object.assign(settings, defaultSettings(), { theme, customBg, customInk, mode, compact, narrator, disguise, disguiseAs })
}

const DISGUISE_FONTS = {
  code: "'Cascadia Code', Consolas, 'Roboto Mono', monospace",
  office: "Calibri, 'Segoe UI', Arial, sans-serif",
}

/** Đưa setting ra CSS variables, nên đổi cỡ chữ hay màu không phải dựng lại nội dung. */
export function applySettings() {
  const root = document.documentElement
  const theme = settings.disguise ? settings.disguiseAs : settings.theme
  root.dataset.theme = theme
  const vars: Record<string, string> = {
    '--read-font': settings.disguise ? DISGUISE_FONTS[settings.disguiseAs] : FONTS[settings.font].stack,
    '--read-size': `${settings.fontSize}px`,
    '--read-weight': String(settings.fontWeight),
    '--read-leading': String(settings.lineHeight),
    '--read-spacing': `${settings.letterSpacing / 100}em`,
    '--read-gap': `${settings.paragraphGap}em`,
    '--read-width': `${settings.columnWidth}ch`,
    '--read-margin': `${settings.margin}px`,
    '--read-contrast': `${settings.contrast}%`,
    '--read-indent': settings.indent ? '1.6em' : '0',
    '--read-align': settings.justify ? 'justify' : 'start',
  }
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
  const palette = customPalette(settings.customBg, settings.customInk)
  for (const [name, value] of Object.entries(palette)) {
    if (theme === 'custom') root.style.setProperty(name, value)
    else root.style.removeProperty(name)
  }
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim())
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Chế độ ẩn danh có thể chặn localStorage; setting vẫn dùng được trong phiên này.
  }
}
