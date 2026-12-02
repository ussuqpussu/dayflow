/**
 * Свой цвет акцента: из одного HEX рассчитываются варианты для тёмной и светлой темы
 * с контрастом текста не ниже 4.5:1 (WCAG AA), цвет текста на заливке и градиент баннеров.
 */
type RGB = [number, number, number]

const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const toHex = (c: RGB) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
/** Смесь двух цветов, сразу округлённая до целых — так проверяется ровно тот цвет, что попадёт на экран. */
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * Math.min(1, t))) as RGB
const WHITE: RGB = [255, 255, 255]
const BLACK: RGB = [0, 0, 0]

export function luminance(c: RGB): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

export interface AccentVars {
  'p-accent-d': string
  'p-on-d': string
  'p-tint-d': string
  'p-g1-d': string
  'p-g2-d': string
  'p-accent-l': string
  'p-on-l': string
  'p-tint-l': string
  'p-g1-l': string
  'p-g2-l': string
}

const rgba = (c: RGB, a: number) => `rgba(${c.map(Math.round).join(', ')}, ${a})`

export function accentFromHex(hex: string): AccentVars {
  const base = toRgb(hex)
  // Тёмная тема: акцент светлый, чтобы читался на чёрном (#000) и на карточках (#1c1c1e).
  let dark = base
  for (let t = 0; contrast(dark, [28, 28, 30]) < 4.5 && t <= 1.02; t += 0.02) dark = mix(base, WHITE, t)
  // Текст на заливке акцентом: тёмный оттенок того же цвета.
  let onDark = mix(base, BLACK, 0.8)
  for (let t = 0.8; contrast(onDark, dark) < 4.5 && t <= 1.02; t += 0.02) onDark = mix(base, BLACK, t)
  // Светлая тема: акцент тёмный, чтобы читался на #f2f2f7 и белом, а белый текст на нём — тоже.
  let light = base
  for (let t = 0; (contrast(light, [242, 242, 247]) < 4.5 || contrast(light, WHITE) < 4.5) && t <= 1.02; t += 0.02) light = mix(base, BLACK, t)
  return {
    'p-accent-d': toHex(dark),
    'p-on-d': toHex(onDark),
    'p-tint-d': rgba(dark, 0.14),
    'p-g1-d': toHex(mix(base, BLACK, 0.5)),
    'p-g2-d': toHex(mix(base, BLACK, 0.25)),
    'p-accent-l': toHex(light),
    'p-on-l': '#ffffff',
    'p-tint-l': rgba(light, 0.12),
    'p-g1-l': toHex(mix(base, BLACK, 0.6)),
    'p-g2-l': toHex(mix(base, BLACK, 0.4)),
  }
}

export { toRgb }
