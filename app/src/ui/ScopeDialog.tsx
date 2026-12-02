import { SCOPE_TEXT, type Scope } from './actions'

interface Props {
  title: string
  text: string
  danger?: boolean
  onPick: (s: Scope) => void
  onCancel: () => void
}

/** Выбор области действия для повторяющейся задачи. */
export function ScopeDialog({ title, text, danger, onPick, onCancel }: Props) {
  return (
    <>
      <div className="dim alert-dim" onClick={onCancel} />
      <div className="alert" role="alertdialog" aria-modal="true" aria-label={title}>
        <b>{title}</b>
        <p>{text}</p>
        {(['this', 'following', 'all'] as Scope[]).map((s, i) => (
          <button key={s} className={`btn ${i === 0 ? (danger ? 'danger' : '') : 'ghost'}`} onClick={() => onPick(s)}>
            {SCOPE_TEXT[s]}
          </button>
        ))}
        <button className="btn ghost" style={{ background: 'none', color: 'var(--accent)' }} onClick={onCancel}>Отмена</button>
      </div>
    </>
  )
}
