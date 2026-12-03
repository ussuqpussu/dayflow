/**
 * Анимации переходов и жесты.
 * - Слои (задача, подразделы, шторки) пишутся в историю браузера: системный «Назад» на Android
 *   и свайп назад на iPhone закрывают верхний слой, а не всё приложение.
 * - Свайп от левого края закрывает экран, свайп вниз закрывает шторку; экран едет за пальцем.
 * - При «Уменьшении движения» в настройках системы всё происходит мгновенно.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** Приложение с экрана «Домой» на iPhone: у него свой системный свайп назад со своей анимацией. */
export const iosStandalone = () => (navigator as Navigator & { standalone?: boolean }).standalone === true

/* ---------- история ---------- */

let seq = 0
/** Наши собственные шаги назад, которые ещё не дошли: новую запись добавляем только после них. */
let pendingBacks = 0
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { if (pendingBacks > 0) pendingBacks-- })
const goBack = () => { pendingBacks++; history.back() }
const layerOf = (s: unknown) => (typeof s === 'object' && s && 'layer' in s ? Number((s as { layer: number }).layer) : 0)

/**
 * Пока active, слой занимает запись в истории. «Назад» (кнопка Android, свайп iOS) вызывает close(true).
 * Закрытие из интерфейса убирает запись само.
 */
export function useHistoryLayer(active: boolean, close: (fromHistory: boolean) => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!active) return
    const id = ++seq
    let pushed = false
    let popped = false
    // Запись добавляется на следующем тике: в режиме разработки React монтирует эффект дважды.
    let t = 0
    const push = () => {
      if (pendingBacks > 0) { t = window.setTimeout(push, 30); return }
      history.pushState({ ...(history.state ?? {}), layer: id }, '')
      pushed = true
    }
    t = window.setTimeout(push)
    const onPop = () => {
      if (pushed && layerOf(history.state) < id && !popped) {
        popped = true
        closeRef.current(true)
      }
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('popstate', onPop)
      if (pushed && !popped && layerOf(history.state) === id) goBack()
    }
  }, [active])
}

/* ---------- откуда открыли ---------- */

let origin: { key: string; at: number } | null = null
/** Запоминает строку, из которой открывают экран: экран «вырастет» из неё и при закрытии вернётся в неё. */
export function rememberOrigin(key: string) {
  origin = { key, at: Date.now() }
}
export function takeOrigin(): string | null {
  const o = origin
  origin = null
  return o && Date.now() - o.at < 800 ? o.key : null
}

function rowRect(key: string | null): DOMRect | null {
  if (!key) return null
  const el = document.querySelector(`main [data-key="${CSS.escape(key)}"]`)
  if (!el) return null
  const r = el.getBoundingClientRect()
  return r.bottom > 0 && r.top < innerHeight && r.height > 0 ? r : null
}

const clipOf = (r: DOMRect) =>
  `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 14px)`
const FULL = 'inset(0px 0px 0px 0px round 0px)'

/** Открытие экрана: из строки списка (если она видна) или выездом справа, как в iOS. */
export function animateIn(el: HTMLElement, key: string | null, shade?: HTMLElement | null) {
  if (reduced() || !el.animate) return
  const r = rowRect(key)
  if (r) {
    el.animate([{ clipPath: clipOf(r) }, { clipPath: FULL }], { duration: 340, easing: EASE })
    shade?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: EASE })
    el.firstElementChild?.animate([{ opacity: 0, transform: `translateY(${Math.round(r.top / 6)}px)` }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE })
  } else {
    el.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 340, easing: EASE })
    shade?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: EASE })
  }
}

/** Закрытие экрана: обратно в строку или выездом вправо. Возвращает промис окончания. */
export function animateOut(el: HTMLElement, key: string | null, shade?: HTMLElement | null): Promise<void> {
  if (reduced() || !el.animate) return Promise.resolve()
  const r = rowRect(key)
  const a = r
    ? el.animate([{ clipPath: FULL }, { clipPath: clipOf(r) }], { duration: 280, easing: EASE, fill: 'forwards' })
    : el.animate([{ transform: getComputedStyle(el).transform === 'none' ? 'none' : getComputedStyle(el).transform }, { transform: 'translateX(100%)' }], { duration: 260, easing: EASE, fill: 'forwards' })
  if (r) el.firstElementChild?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' })
  shade?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: r ? 280 : 260, easing: EASE, fill: 'forwards' })
  return a.finished.then(() => undefined, () => undefined)
}

/* ---------- жесты ---------- */

interface SwipeOpts {
  axis: 'x' | 'y'
  /** Вызывается, когда жест довёл экран до конца: слой уже за краем, закрыть без анимации. */
  onDone: () => void
  enabled?: boolean
  /** Тень под экраном: светлеет по мере свайпа. */
  shade?: RefObject<HTMLElement | null>
}

/**
 * x: свайп от левого края (первые 28 px) закрывает экран.
 * y: свайп вниз закрывает шторку, если она прокручена до верха.
 */
export function useSwipe(ref: RefObject<HTMLElement | null>, { axis, onDone, enabled = true, shade }: SwipeOpts) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    let start: { x: number; y: number; t: number } | null = null
    let dragging = false
    let last = { d: 0, t: 0, v: 0 }
    const size = () => (axis === 'x' ? el.offsetWidth : el.offsetHeight)
    const set = (d: number) => {
      el.style.transform = axis === 'x' ? `translateX(${d}px)` : `translateY(${d}px)`
      const sh = shade?.current
      if (sh) sh.style.opacity = String(1 - Math.min(1, d / size()))
    }
    const reset = () => {
      el.style.transition = ''
      const sh = shade?.current
      if (sh) { sh.style.transition = ''; sh.style.opacity = '' }
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return
      const p = e.touches[0]
      if (axis === 'x') {
        if (p.clientX > 28) return
        // Свой жест вместо системного: иначе на iPhone сработают оба.
        if (iosStandalone() && p.clientX < 14) e.preventDefault()
      } else if (el.scrollTop > 0) return
      start = { x: p.clientX, y: p.clientY, t: e.timeStamp }
      dragging = false
      last = { d: 0, t: e.timeStamp, v: 0 }
    }
    const onMove = (e: TouchEvent) => {
      if (!start) return
      const p = e.touches[0]
      const dx = p.clientX - start.x
      const dy = p.clientY - start.y
      const along = axis === 'x' ? dx : dy
      const across = axis === 'x' ? dy : dx
      if (!dragging) {
        if (Math.abs(along) < 8 && Math.abs(across) < 8) return
        if (Math.abs(across) > Math.abs(along) || along < 0 || (axis === 'y' && el.scrollTop > 0)) { start = null; return }
        dragging = true
        el.style.transition = 'none'
      }
      e.preventDefault()
      const d = Math.max(0, along)
      const dt = e.timeStamp - last.t
      if (dt > 0) last = { d, t: e.timeStamp, v: (d - last.d) / dt }
      set(d)
    }
    const onEnd = () => {
      if (!start || !dragging) { start = null; return }
      start = null
      dragging = false
      const full = size()
      const go = last.d > full * (axis === 'x' ? 0.4 : 0.25) || last.v > 0.5
      const target = go ? full : 0
      const remain = Math.abs(target - last.d)
      const ms = reduced() ? 0 : Math.max(120, Math.min(320, remain / Math.max(Math.abs(last.v), 1.2)))
      el.style.transition = `transform ${ms}ms ${EASE}`
      const sh = shade?.current
      if (sh) sh.style.transition = `opacity ${ms}ms`
      set(target)
      window.setTimeout(() => {
        if (go) doneRef.current()
        else { reset(); el.style.transform = '' }
      }, ms)
    }
    el.addEventListener('touchstart', onStart, { passive: false })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onEnd)
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
      reset()
    }
  }, [ref, axis, enabled])
}

/* ---------- перестановка строк ---------- */

let snap: { at: number; pos: Map<string, number> } | null = null
/** Запоминает положение строк перед изменением списка (выполнение, перенос). */
export function captureRows() {
  if (reduced()) return
  const pos = new Map<string, number>()
  document.querySelectorAll<HTMLElement>('main [data-key]').forEach((el) => pos.set(el.dataset.key!, el.getBoundingClientRect().top))
  snap = { at: Date.now(), pos }
}
/** После обновления: строки плавно переезжают на новые места, новые проявляются. */
export function playRows() {
  const s = snap
  if (!s || Date.now() - s.at > 1500) return
  snap = null
  document.querySelectorAll<HTMLElement>('main [data-key]').forEach((el) => {
    const was = s.pos.get(el.dataset.key!)
    const now = el.getBoundingClientRect().top
    if (was === undefined) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 })
    else if (Math.abs(was - now) > 1) el.animate([{ transform: `translateY(${was - now}px)` }, { transform: 'none' }], { duration: 320, easing: EASE })
  })
}
