import { useLayoutEffect, useRef } from 'react'
import { EASE, reduced, useHistoryLayer } from './motion'

/**
 * Затемнение под шторкой. Заодно даёт шторке (следующему элементу) поведение:
 * «Назад» на Android и свайп на iPhone закрывают её, её можно стянуть вниз пальцем,
 * а при закрытии она уезжает вниз, а не исчезает.
 */
export function Dim({ onClose }: { onClose: () => void }) {
  const dim = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const swiped = useRef(false)

  useHistoryLayer(true, () => closeRef.current())

  useLayoutEffect(() => {
    const d = dim.current
    const sheet = d?.nextElementSibling as HTMLElement | null
    if (!d || !sheet) return
    const wide = () => matchMedia('(min-width: 900px)').matches
    let start: { y: number; x: number } | null = null
    let dragging = false
    let last = { d: 0, t: 0, v: 0 }
    const onStart = (e: TouchEvent) => {
      if (wide() || e.touches.length !== 1 || sheet.scrollTop > 0) return
      // Не мешаем полям ввода и прокручиваемым спискам внутри.
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
      start = { y: e.touches[0].clientY, x: e.touches[0].clientX }
      dragging = false
      last = { d: 0, t: e.timeStamp, v: 0 }
    }
    const onMove = (e: TouchEvent) => {
      if (!start) return
      const dy = e.touches[0].clientY - start.y
      const dx = e.touches[0].clientX - start.x
      if (!dragging) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return
        if (dy < 0 || Math.abs(dx) > Math.abs(dy) || sheet.scrollTop > 0) { start = null; return }
        dragging = true
        sheet.style.transition = 'none'
        sheet.style.animation = 'none'
      }
      e.preventDefault()
      const y = Math.max(0, dy)
      const dt = e.timeStamp - last.t
      if (dt > 0) last = { d: y, t: e.timeStamp, v: (y - last.d) / dt }
      sheet.style.transform = `translateY(${y}px)`
      d.style.opacity = String(1 - Math.min(1, y / sheet.offsetHeight))
    }
    const onEnd = () => {
      if (!start || !dragging) { start = null; return }
      start = null
      dragging = false
      const go = last.d > sheet.offsetHeight * 0.25 || last.v > 0.5
      const ms = reduced() ? 0 : 240
      sheet.style.transition = `transform ${ms}ms ${EASE}`
      d.style.transition = `opacity ${ms}ms`
      sheet.style.transform = go ? 'translateY(100%)' : ''
      d.style.opacity = go ? '0' : ''
      window.setTimeout(() => {
        sheet.style.transition = ''
        d.style.transition = ''
        if (go) { swiped.current = true; closeRef.current() }
      }, ms)
    }
    sheet.addEventListener('touchstart', onStart, { passive: true })
    sheet.addEventListener('touchmove', onMove, { passive: false })
    sheet.addEventListener('touchend', onEnd)
    sheet.addEventListener('touchcancel', onEnd)
    return () => {
      sheet.removeEventListener('touchstart', onStart)
      sheet.removeEventListener('touchmove', onMove)
      sheet.removeEventListener('touchend', onEnd)
      sheet.removeEventListener('touchcancel', onEnd)
      // Уход со сцены: копия шторки уезжает вниз, затемнение гаснет. Сама шторка уже убрана из дерева.
      if (swiped.current || reduced() || !sheet.animate || !sheet.isConnected) return
      const ghost = sheet.cloneNode(true) as HTMLElement
      const ghostDim = d.cloneNode(true) as HTMLElement
      ghost.removeAttribute('role')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.style.pointerEvents = 'none'
      ghostDim.style.pointerEvents = 'none'
      ghost.classList.add('ghost')
      const top = sheet.scrollTop
      sheet.parentNode?.insertBefore(ghostDim, sheet)
      sheet.parentNode?.insertBefore(ghost, sheet)
      ghost.scrollTop = top
      const out = wide()
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }]
      ghost.animate(out, { duration: 240, easing: EASE, fill: 'forwards' }).finished.finally(() => ghost.remove())
      ghostDim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: 'forwards' }).finished.finally(() => ghostDim.remove())
    }
  }, [])

  return <div className="dim" ref={dim} onClick={() => closeRef.current()} />
}
