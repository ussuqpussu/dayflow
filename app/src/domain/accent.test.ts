import { describe, expect, it } from 'vitest'
import { accentFromHex, contrast, toRgb } from './accent'

describe('свой цвет акцента', () => {
  for (const hex of ['#ffff00', '#000080', '#ff0000', '#808080', '#00ff99', '#1a1a1a', '#ffffff']) {
    it(`${hex}: контраст не ниже 4.5:1 в обеих темах`, () => {
      const v = accentFromHex(hex)
      expect(contrast(toRgb(v['p-accent-d']), [28, 28, 30])).toBeGreaterThanOrEqual(4.5)
      expect(contrast(toRgb(v['p-on-d']), toRgb(v['p-accent-d']))).toBeGreaterThanOrEqual(4.5)
      expect(contrast(toRgb(v['p-accent-l']), [242, 242, 247])).toBeGreaterThanOrEqual(4.5)
      expect(contrast(toRgb(v['p-accent-l']), [255, 255, 255])).toBeGreaterThanOrEqual(4.5)
    })
  }
})
