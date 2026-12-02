/**
 * Обход ошибки iOS в приложениях с экрана «Домой»: иногда «прибитые к низу» элементы (position: fixed; bottom: 0)
 * стоят выше края экрана на высоту строки состояния, а под ними остаётся чёрная полоса.
 * Меряем реальную высоту области для fixed-элементов и, если она короче экрана, опускаем панели на разницу.
 */
export interface ViewportInfo {
  standalone: boolean
  screenH: number
  innerH: number
  fixedH: number
  visualH: number
  safeTop: number
  safeBottom: number
  gap: number
}

let last: ViewportInfo | null = null

function measureInset(side: 'top' | 'bottom'): number {
  const el = document.createElement('div')
  el.style.cssText = `position:fixed;left:0;width:1px;visibility:hidden;pointer-events:none;height:env(safe-area-inset-${side},0px)`
  document.body.appendChild(el)
  const h = el.getBoundingClientRect().height
  el.remove()
  return Math.round(h)
}

export function measureViewport(): ViewportInfo {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:1px;visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  const fixedH = Math.round(probe.getBoundingClientRect().height)
  probe.remove()
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  const portrait = window.innerHeight >= window.innerWidth
  const screenH = Math.round(portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width))
  const raw = standalone ? screenH - fixedH : 0
  // Поправку применяем только к правдоподобному зазору (строка состояния — до ~70 pt).
  const gap = raw > 8 && raw < 90 ? raw : 0
  last = {
    standalone,
    screenH,
    innerH: window.innerHeight,
    fixedH,
    visualH: Math.round(window.visualViewport?.height ?? window.innerHeight),
    safeTop: measureInset('top'),
    safeBottom: measureInset('bottom'),
    gap,
  }
  document.documentElement.style.setProperty('--vp-gap', `${gap}px`)
  // Страница не короче настоящего экрана: ошибка iOS с высотой проявляется на страницах короче экрана.
  document.documentElement.style.setProperty('--app-h', standalone ? `${screenH}px` : '100dvh')
  return last
}

export function lastViewport(): ViewportInfo | null {
  return last
}

/** Клавиатура: её высота (--kb) и видимая высота (--vvh), чтобы шторки стояли над клавиатурой. */
function trackKeyboard(): void {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement.style
  const update = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
    root.setProperty('--kb', `${kb > 80 ? kb : 0}px`)
    root.setProperty('--vvh', `${Math.round(vv.height)}px`)
  }
  update()
  vv.addEventListener('resize', update)
  vv.addEventListener('scroll', update)
}

export function initViewportFix(): void {
  trackKeyboard()
  const run = () => measureViewport()
  run()
  window.addEventListener('resize', run)
  window.addEventListener('orientationchange', () => setTimeout(run, 300))
  // На iOS размеры иногда уточняются после первого кадра и сбиваются после сворачивания приложения.
  setTimeout(run, 500)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      run()
      setTimeout(run, 300)
    }
  })
  window.addEventListener('pageshow', run)
  window.addEventListener('focus', run)
  window.visualViewport?.addEventListener('resize', run)
}
