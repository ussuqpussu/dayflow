// DayFlow — виджет для приложения Scriptable (iPhone).
// Показывает задачи из DayFlow на экране «Домой» и экране блокировки.
// Данные берутся с сервера DayFlow по личному токену; без сети — последние сохранённые.
// Скрипт с уже вписанным токеном выдаёт само приложение: «Ещё → Виджеты iPhone».

const API = '__API__'
const TOKEN = '__TOKEN__'
// По нажатию на виджет iOS не даёт открыть приложение с экрана «Домой»: ссылка ушла бы в Safari,
// где хранилище отдельное и задач нет. Поэтому нажатие открывает Scriptable, а скрипт показывает полный список задач.

const C = {
  bg: new Color('#1c1c1e'),
  tile: new Color('#2c2c2e'),
  text: Color.white(),
  muted: new Color('#8e8e93'),
  accent: new Color('#a8cdff'),
  late: new Color('#ff6961'),
  done: new Color('#30d158'),
}
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

const fm = FileManager.local()
const cachePath = fm.joinPath(fm.cacheDirectory(), 'dayflow-widget.json')

async function load() {
  try {
    const req = new Request(`${API}/api/widget?token=${encodeURIComponent(TOKEN)}`)
    req.timeoutInterval = 10
    const data = await req.loadJSON()
    if (data && data.v === 1) {
      fm.writeString(cachePath, JSON.stringify(data))
      return { data, offline: false }
    }
    return { data: readCache(), offline: true, error: data && data.error }
  } catch (e) {
    return { data: readCache(), offline: true }
  }
}

function readCache() {
  try {
    return fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : null
  } catch (e) {
    return null
  }
}

const pad = (n) => String(n).padStart(2, '0')
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function whenLabel(t, today) {
  if (t.date === today) return t.time || 'сегодня'
  const d = new Date(`${t.date}T00:00:00`)
  const diff = Math.round((d - new Date(`${today}T00:00:00`)) / 86400000)
  if (diff === 1) return `завтра${t.time ? ' ' + t.time : ''}`
  if (diff === -1) return 'вчера'
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

function isLate(t, today, now) {
  if (t.date < today) return true
  return t.date === today && t.time && t.time < `${pad(now.getHours())}:${pad(now.getMinutes())}`
}

function header(w, text, right) {
  const row = w.addStack()
  row.centerAlignContent()
  const h = row.addText(text.toUpperCase())
  h.font = Font.semiboldSystemFont(11)
  h.textColor = C.accent
  row.addSpacer()
  if (right) {
    const r = row.addText(right)
    r.font = Font.systemFont(10)
    r.textColor = C.muted
  }
}

function taskRow(w, t, today, now, size) {
  const row = w.addStack()
  row.centerAlignContent()
  row.spacing = 7
  const bar = row.addStack()
  bar.size = new Size(4, size + 6)
  bar.cornerRadius = 2
  bar.backgroundColor = isLate(t, today, now) ? C.late : new Color(t.color || '#8e8e93')
  const title = row.addText(t.title)
  title.font = Font.semiboldSystemFont(size)
  title.textColor = isLate(t, today, now) ? C.late : C.text
  title.lineLimit = 1
  row.addSpacer()
  const when = row.addText(whenLabel(t, today))
  when.font = Font.mediumRoundedSystemFont(size - 1)
  when.textColor = C.muted
}

function emptyText(w, text) {
  const e = w.addText(text)
  e.font = Font.systemFont(13)
  e.textColor = C.muted
}

async function build() {
  const { data, offline, error } = await load()
  const now = new Date()
  const today = localDate(now)
  const family = config.widgetFamily || 'medium'
  const w = new ListWidget()
  w.backgroundColor = C.bg
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)

  if (!data) {
    emptyText(w, error === 'not found' ? 'Откройте DayFlow, чтобы виджет получил задачи' : 'Нет связи с DayFlow')
    return w
  }
  // Если сводка вчерашняя, «сегодня» считаем по часам телефона.
  const tasks = (data.tasks || []).filter((t) => t.date >= addDays(today, -7))
  const left = data.today === today ? data.counts.left : tasks.filter((t) => t.date === today).length
  const late = tasks.filter((t) => isLate(t, today, now)).length
  const stamp = data.updatedAt ? new Date(data.updatedAt) : null
  const fresh = stamp && Date.now() - stamp.getTime() < 6 * 3600 * 1000
  const stampText = offline || !fresh ? (stamp ? `от ${pad(stamp.getHours())}:${pad(stamp.getMinutes())}` : 'нет связи') : ''
  const upcoming = tasks.filter((t) => t.date >= today || isLate(t, today, now))

  if (family === 'accessoryInline') {
    const next = upcoming[0]
    w.addText(next ? `${left} на сегодня · ${whenLabel(next, today)} ${next.title}` : 'DayFlow: задач нет')
    return w
  }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true
    const n = w.addText(String(left))
    n.font = Font.boldRoundedSystemFont(22)
    n.centerAlignText()
    const s = w.addText(late ? `просроч. ${late}` : 'сегодня')
    s.font = Font.systemFont(9)
    s.centerAlignText()
    return w
  }
  if (family === 'accessoryRectangular') {
    const next = upcoming[0]
    const top = w.addText(next ? whenLabel(next, today) : `${left} на сегодня`)
    top.font = Font.semiboldSystemFont(12)
    const t = w.addText(next ? next.title : 'Задач нет')
    t.font = Font.boldSystemFont(14)
    t.lineLimit = 2
    return w
  }

  w.setPadding(14, 14, 14, 14)
  if (family === 'small') {
    header(w, 'Сегодня', stampText)
    w.addSpacer(4)
    const big = w.addText(`${left}`)
    big.font = Font.boldRoundedSystemFont(34)
    big.textColor = C.text
    const sub = w.addText(late ? `осталось · ${late} просроч.` : 'осталось')
    sub.font = Font.systemFont(11)
    sub.textColor = late ? C.late : C.muted
    w.addSpacer()
    const next = upcoming[0]
    if (next) {
      const t = w.addText(next.title)
      t.font = Font.semiboldSystemFont(13)
      t.textColor = isLate(next, today, now) ? C.late : C.text
      t.lineLimit = 2
      const wl = w.addText(whenLabel(next, today))
      wl.font = Font.mediumRoundedSystemFont(11)
      wl.textColor = C.muted
    } else emptyText(w, 'Свободный день')
    return w
  }

  const d = new Date()
  header(w, `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} · осталось ${left}`, stampText)
  w.addSpacer(8)
  const max = family === 'large' || family === 'extraLarge' ? 8 : 4
  const list = upcoming.slice(0, max)
  if (!list.length) emptyText(w, 'Задач нет — свободный день')
  list.forEach((t, i) => {
    taskRow(w, t, today, now, family === 'medium' ? 13 : 14)
    if (i < list.length - 1) w.addSpacer(family === 'medium' ? 5 : 8)
  })
  w.addSpacer()
  if (family === 'large' || family === 'extraLarge') {
    const week = w.addStack()
    week.spacing = 6
    ;(data.week || []).forEach((x) => {
      const cell = week.addStack()
      cell.layoutVertically()
      cell.centerAlignContent()
      cell.backgroundColor = x.date === today ? C.accent : C.tile
      cell.cornerRadius = 10
      cell.setPadding(5, 7, 5, 7)
      const dd = new Date(`${x.date}T00:00:00`)
      const a = cell.addText(WD[dd.getDay()])
      a.font = Font.semiboldSystemFont(10)
      a.textColor = x.date === today ? new Color('#042c53') : C.muted
      const b = cell.addText(String(x.n))
      b.font = Font.boldRoundedSystemFont(14)
      b.textColor = x.date === today ? new Color('#042c53') : C.text
    })
  }
  return w
}

function addDays(s, n) {
  const d = new Date(`${s}T00:00:00`)
  d.setDate(d.getDate() + n)
  return localDate(d)
}

/** Полный список задач внутри Scriptable — открывается по нажатию на виджет. */
async function showList() {
  const { data, offline } = await load()
  const now = new Date()
  const today = localDate(now)
  const t = new UITable()
  t.showSeparators = true
  const head = new UITableRow()
  head.isHeader = true
  head.height = 60
  const d = new Date()
  const title = head.addText('DayFlow', data ? `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${offline ? ' · без сети' : ''}` : 'нет данных')
  title.titleFont = Font.boldRoundedSystemFont(22)
  title.subtitleColor = C.muted
  t.addRow(head)
  if (!data) {
    const r = new UITableRow()
    r.addText('Откройте DayFlow на телефоне, чтобы виджет получил задачи')
    t.addRow(r)
    await t.present()
    return
  }
  const tasks = (data.tasks || []).filter((x) => x.date >= addDays(today, -7))
  const groups = [
    ['Просрочено', tasks.filter((x) => isLate(x, today, now))],
    ['Сегодня', tasks.filter((x) => x.date === today && !isLate(x, today, now))],
    ['Дальше', tasks.filter((x) => x.date > today)],
  ]
  for (const [name, list] of groups) {
    if (!list.length) continue
    const g = new UITableRow()
    g.height = 36
    const gt = g.addText(name.toUpperCase())
    gt.titleFont = Font.semiboldSystemFont(12)
    gt.titleColor = name === 'Просрочено' ? C.late : C.accent
    t.addRow(g)
    for (const x of list) {
      const r = new UITableRow()
      r.height = 52
      const dot = r.addText('●')
      dot.widthWeight = 6
      dot.titleColor = name === 'Просрочено' ? C.late : new Color(x.color || '#8e8e93')
      const tt = r.addText(x.title)
      tt.widthWeight = 70
      tt.titleFont = Font.semiboldSystemFont(16)
      const w = r.addText(whenLabel(x, today))
      w.widthWeight = 24
      w.rightAligned()
      w.titleColor = C.muted
      t.addRow(r)
    }
  }
  if (!tasks.length) {
    const r = new UITableRow()
    r.addText('Задач нет — свободный день')
    t.addRow(r)
  }
  const foot = new UITableRow()
  foot.height = 56
  const f = foot.addText('Отмечать и менять задачи — в приложении DayFlow на экране «Домой»')
  f.titleFont = Font.systemFont(12)
  f.titleColor = C.muted
  t.addRow(foot)
  await t.present()
}

if (config.runsInWidget) Script.setWidget(await build())
else await showList()
Script.complete()
