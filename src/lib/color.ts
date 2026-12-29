const channels = (hex: string) =>
  [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]

const luminance = (hex: string) => {
  const [r, g, b] = channels(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)

/** Độ tương phản theo WCAG, từ 1 đến 21. Dưới 4,5 là khó đọc. */
export function contrastRatio(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

export const isDark = (hex: string) => luminance(hex) < 0.18

/** Suy ra cả bộ màu giao diện từ màu nền và màu chữ người đọc chọn. */
export function customPalette(bg: string, ink: string): Record<string, string> {
  const dark = isDark(bg)
  const mix = (percent: number) => `color-mix(in oklab, ${ink} ${percent}%, ${bg})`
  return {
    '--bg': bg,
    '--ink': ink,
    '--panel': mix(5),
    '--soft': mix(70),
    '--line': mix(17),
    '--accent': dark ? '#7fcdb5' : '#1c6b59',
    '--on-accent': dark ? '#0f2620' : '#ffffff',
    '--danger': dark ? '#f5a194' : '#9b2f22',
    'color-scheme': dark ? 'dark' : 'light',
  }
}
