import { CATEGORY_COLORS, catColor, isHex } from '../domain/colors'
import { Icon } from './Icon'

/** Выбор цвета категории: 17 готовых цветов и «Свой» — любой оттенок из системной палитры. */
export function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const custom = isHex(value)
  return (
    <div className="swatches" role="radiogroup" aria-label="Цвет">
      {CATEGORY_COLORS.map((c) => (
        <button key={c} className={value === c ? 'on' : ''} role="radio" aria-checked={value === c} style={{ background: catColor(c) }} aria-label={`Цвет ${c}`} onClick={() => onChange(c)} />
      ))}
      <label className={`custom-color ${custom ? 'on' : ''}`} style={custom ? { background: value } : undefined} aria-label="Свой цвет" title="Свой цвет">
        {!custom && <Icon name="plus" />}
        <input type="color" value={custom ? value : '#5e9cff'} onChange={(e) => onChange(e.target.value.toLowerCase())} />
      </label>
    </div>
  )
}
