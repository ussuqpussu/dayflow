import { Dim } from './Dim'
import { catColor } from '../domain/colors'
import { useState } from 'react'
import { NO_FILTERS, type Filters } from '../domain/filters'
import { PRIORITIES, type Category } from '../domain/types'

interface Props {
  value: Filters
  cats: Category[]
  onApply: (f: Filters) => void
  onClose: () => void
}

const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

/** Фильтры списка задач: статус, категории, приоритет, просрочка, даты. */
export function FiltersSheet({ value, cats, onApply, onClose }: Props) {
  const [f, setF] = useState<Filters>(value)
  const set = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }))
  return (
    <>
      <Dim onClose={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Фильтры">
        <div className="grab" />
        <div className="shead">
          <button className="link" onClick={() => setF(NO_FILTERS)}>Сбросить</button>
          <b>Фильтры</b>
          <button className="btn" onClick={() => onApply(f)}>Готово</button>
        </div>

        <div className="sect" style={{ marginTop: 0 }}>Статус</div>
        <div className="seg">
          {([['all', 'Все'], ['active', 'В работе'], ['done', 'Выполненные']] as [Filters['status'], string][]).map(([v, t]) => (
            <button key={v} className={f.status === v ? 'on' : ''} onClick={() => set({ status: v })}>{t}</button>
          ))}
        </div>

        <div className="sect">Категории</div>
        <div className="chips">
          {[{ id: 'none', name: 'Без категории', color: 'gray' }, ...cats].map((c) => (
            <button key={c.id} className={`pill ${f.categories.includes(c.id) ? 'on' : ''}`} aria-pressed={f.categories.includes(c.id)} onClick={() => set({ categories: toggle(f.categories, c.id) })}>
              {!f.categories.includes(c.id) && <i style={{ width: 8, height: 8, borderRadius: '50%', background: catColor(c.color) }} />}
              {c.name}
            </button>
          ))}
        </div>

        <div className="sect">Приоритет</div>
        <div className="chips">
          {PRIORITIES.map((p) => (
            <button key={p.value} className={`pill ${f.priorities.includes(p.value) ? 'on' : ''}`} aria-pressed={f.priorities.includes(p.value)} onClick={() => set({ priorities: toggle(f.priorities, p.value) })}>{p.label}</button>
          ))}
        </div>

        <div className="sect">Даты</div>
        <div className="fields">
          <label className="field">С<span className="v"><input className="fin" type="date" value={f.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} /></span></label>
          <label className="field">По<span className="v"><input className="fin" type="date" value={f.to ?? ''} onChange={(e) => set({ to: e.target.value || null })} /></span></label>
        </div>
        {f.from && f.to && f.from > f.to && <div className="err">Дата «с» позже даты «по» — ничего не найдётся</div>}

        <div className="gap" />
        <button className={`pill ${f.overdueOnly ? 'on' : ''}`} style={{ width: '100%', justifyContent: 'center', padding: 12 }} aria-pressed={f.overdueOnly} onClick={() => set({ overdueOnly: !f.overdueOnly })}>
          Только просроченные
        </button>
      </div>
    </>
  )
}
