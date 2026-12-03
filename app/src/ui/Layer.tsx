import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animateIn, animateOut, iosStandalone, takeOrigin, useHistoryLayer, useSwipe } from './motion'

export interface LayerHandle {
  /** Закрыть с анимацией (кнопка «Назад»). */
  close: () => void
}

/**
 * Экран поверх списка: задача или подраздел «Ещё». Список под ним остаётся на месте со своей прокруткой.
 * Открывается из строки или выездом справа, закрывается кнопкой, свайпом от левого края и системным «Назад».
 */
export const Layer = forwardRef<LayerHandle, { onClose: () => void; label: string; children: ReactNode }>(function Layer({ onClose, label, children }, ref) {
  const el = useRef<HTMLDivElement>(null)
  const shade = useRef<HTMLDivElement>(null)
  const [key] = useState(takeOrigin)
  const closing = useRef(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  const finish = () => {
    if (closing.current) return
    closing.current = true
    closeRef.current()
  }
  const animated = () => {
    if (closing.current || !el.current) return
    void animateOut(el.current, key, shade.current).then(finish)
  }

  useImperativeHandle(ref, () => ({ close: animated }))
  // iPhone с экрана «Домой» уже показал свою анимацию свайпа назад, Android — нет.
  useHistoryLayer(true, (fromHistory) => (fromHistory && iosStandalone() ? finish() : animated()))
  useSwipe(el, { axis: 'x', onDone: finish, shade })

  useLayoutEffect(() => {
    if (el.current) animateIn(el.current, key, shade.current)
    el.current?.scrollTo(0, 0)
  }, [key])

  return (
    <>
    <div className="layer-shade" ref={shade} aria-hidden="true" />
    <div className="layer" ref={el} role="region" aria-label={label}>
      <div className="layer-in">{children}</div>
    </div>
    </>
  )
})
