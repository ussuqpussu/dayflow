/**
 * Цвета категорий. Готовые цвета — имена CSS-переменных (у каждой свой оттенок для светлой и тёмной темы),
 * свой цвет — HEX «#rrggbb» из палитры.
 */
export const CATEGORY_COLORS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12', 'c13', 'c14', 'c15', 'c16', 'gray'] as const

export const isHex = (s: string): boolean => /^#[0-9a-f]{6}$/i.test(s)

/** Значение для CSS: переменная темы или HEX. */
export function catColor(color: string | undefined | null): string {
  if (!color) return 'var(--gray)'
  return isHex(color) ? color : `var(--${color})`
}

/** Те же цвета в HEX (тёмная тема) — для виджета Scriptable, где CSS-переменных нет. */
export const CATEGORY_HEX: Record<string, string> = {
  c1: '#ffb4a2', c2: '#5e9cff', c3: '#30d158', c4: '#ffd60a', c5: '#bf8cff', c6: '#ff6f91', c7: '#6fd3d6',
  c8: '#ff9f0a', c9: '#64d2ff', c10: '#7d7aff', c11: '#ac8e68', c12: '#a3e635', c13: '#f472b6', c14: '#2dd4bf',
  c15: '#fb7185', c16: '#94a3b8', gray: '#8e8e93',
}

export function catHex(color: string | undefined | null): string {
  if (!color) return CATEGORY_HEX.gray
  return isHex(color) ? color : CATEGORY_HEX[color] ?? CATEGORY_HEX.gray
}
