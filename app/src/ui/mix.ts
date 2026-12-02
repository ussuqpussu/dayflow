/**
 * Смесь цвета для style={...}. Сборка для Windows 7 работает на Chrome 108, где color-mix нет:
 * там вместо полупрозрачной заливки подставляется нейтральная.
 */
const supported = typeof CSS !== 'undefined' && CSS.supports('color', 'color-mix(in srgb, red 50%, blue)')

export function mix(color: string, pct: number, base = 'transparent'): string {
  if (supported) return `color-mix(in srgb, ${color} ${pct}%, ${base})`
  return base === 'transparent' ? 'var(--fill)' : base
}
