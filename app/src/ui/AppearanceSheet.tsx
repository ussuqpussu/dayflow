import { Dim } from './Dim'
import type { CSSProperties } from 'react'
import { Icon } from './Icon'
import { useAppearance, type Accent, type ThemeChoice } from './store'

/** Палитры как в трекере подписок: название, цвет акцента и градиент образца. */
const PALETTE: Record<Exclude<Accent, 'custom'>, { label: string; color: string; grad: string }> = {
  peach: { label: 'Персик', color: '#ffb4a2', grad: 'linear-gradient(135deg, #d9486f, #e98b4f)' },
  mint: { label: 'Мята', color: '#7ee0c3', grad: 'linear-gradient(135deg, #0f766e, #19a98c)' },
  dusk: { label: 'Сумерки', color: '#d8b4fe', grad: 'linear-gradient(135deg, #6d28d9, #b429c7)' },
  lime: { label: 'Лайм', color: '#d4f46a', grad: 'linear-gradient(135deg, #3f6212, #6ba31a)' },
  sky: { label: 'Небо', color: '#a8cdff', grad: 'linear-gradient(135deg, #1d4ed8, #3e8ed0)' },
  garnet: { label: 'Гранат', color: '#ff9aa2', grad: 'linear-gradient(135deg, #9f1239, #e11d48)' },
  ocean: { label: 'Океан', color: '#7fd7e8', grad: 'linear-gradient(135deg, #0e7490, #1fa3a3)' },
  sand: { label: 'Песок', color: '#e8c39e', grad: 'linear-gradient(135deg, #8a5a2b, #c98b4b)' },
  graphite: { label: 'Графит', color: '#d8d8dd', grad: 'linear-gradient(135deg, #4b4b52, #7b7b85)' },
  tangerine: { label: 'Мандарин', color: '#ffb86b', grad: 'linear-gradient(135deg, #c2410c, #ea8a1e)' },
  rose: { label: 'Роза', color: '#ffadd2', grad: 'linear-gradient(135deg, #be185d, #ec4899)' },
  indigo: { label: 'Индиго', color: '#b4b8ff', grad: 'linear-gradient(135deg, #3730a3, #6366f1)' },
  gold: { label: 'Золото', color: '#ffe27a', grad: 'linear-gradient(135deg, #a16207, #d4a017)' },
  forest: { label: 'Лес', color: '#9be3a8', grad: 'linear-gradient(135deg, #166534, #22a35a)' },
  berry: { label: 'Ягода', color: '#f0abfc', grad: 'linear-gradient(135deg, #86198f, #c026d3)' },
}
/** Порядок как в подписках. */
const ORDER: Exclude<Accent, 'custom'>[] = ['peach', 'tangerine', 'gold', 'lime', 'mint', 'forest', 'ocean', 'sky', 'indigo', 'dusk', 'berry', 'rose', 'garnet', 'sand', 'graphite']

const THEMES: { v: ThemeChoice; t: string }[] = [
  { v: 'auto', t: 'Авто' },
  { v: 'light', t: 'Светлая' },
  { v: 'dark', t: 'Тёмная' },
]

export const THEME_LABEL: Record<ThemeChoice, string> = { auto: 'Авто', light: 'Светлая', dark: 'Тёмная' }
export const ACCENT_LABEL = (a: Accent) => (a === 'custom' ? 'Свой' : PALETTE[a].label)

/** Оформление в шторке, как в трекере подписок: тема и цвет акцента. */
export function AppearanceSheet({ onClose }: { onClose: () => void }) {
  const [a, update] = useAppearance()
  return (
    <>
      <Dim onClose={onClose} />
      <div className="sheet look" role="dialog" aria-modal="true" aria-labelledby="look-title">
        <div className="grab" />
        <div className="look-head">
          <h2 id="look-title">Оформление</h2>
          <button className="link" onClick={onClose}>Готово</button>
        </div>

        <section className="look-sect" aria-labelledby="look-theme">
          <h3 id="look-theme">Тема</h3>
          <div className="seg" role="radiogroup" aria-labelledby="look-theme">
            {THEMES.map((x) => (
              <button key={x.v} className={a.theme === x.v ? 'on' : ''} role="radio" aria-checked={a.theme === x.v} onClick={() => update({ theme: x.v })}>{x.t}</button>
            ))}
          </div>
          <p>«Авто» переключает тему вслед за настройками устройства.</p>
        </section>

        <section className="look-sect" aria-labelledby="look-accent">
          <h3 id="look-accent">Цвет</h3>
          <div className="palette" role="radiogroup" aria-labelledby="look-accent">
            {ORDER.map((id) => {
              const p = PALETTE[id]
              const on = a.accent === id
              return (
                <button key={id} className="swatch" role="radio" aria-checked={on} onClick={() => update({ accent: id })}
                  style={{ '--sw': p.color, '--sw-grad': p.grad } as CSSProperties}>
                  <span className="chip" aria-hidden="true">{on && <Icon name="check" />}</span>
                  <span className="sw-label">{p.label}</span>
                </button>
              )
            })}
            <label className="swatch" role="radio" aria-checked={a.accent === 'custom'}
              style={{ '--sw': a.custom, '--sw-grad': `linear-gradient(135deg, ${a.custom}, ${a.custom})` } as CSSProperties}>
              <span className={`chip ${a.accent === 'custom' ? '' : 'rainbow'}`} aria-hidden="true">
                {a.accent === 'custom' ? <Icon name="check" /> : <Icon name="plus" />}
              </span>
              <span className="sw-label">Свой</span>
              <input type="color" className="sw-input" value={a.custom} aria-label="Свой цвет"
                onChange={(e) => update({ accent: 'custom', custom: e.target.value.toLowerCase() })}
                onClick={() => a.accent !== 'custom' && update({ accent: 'custom' })} />
            </label>
          </div>
          <p>«Свой» — любой оттенок: приложение само подберёт светлый вариант для тёмной темы и тёмный для светлой, чтобы текст читался.</p>
        </section>
      </div>
    </>
  )
}
