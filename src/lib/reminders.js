// Works out which phone alerts fall between two moments. Runs on the server.
// Dates and times in the planner are Indian time, which has no daylight saving.
import { checkout, clashNotes, clashes, classesOn, events, isActive, isDue, isRepeating, isTaskDone, lastDay, list, money, projectType, rupees, studyPlan, todayTasks, tripLegs } from './calc.js'
import { addDays, daysBetween, fmtFull, isDate, toDate } from './dates.js'
import { openDues, openMilestones, projectTasks, todayText } from './progress.js'

const OFFSET = '+05:30'
const MORNING = '09:00' // for alerts that come days ahead
const EVENING = '19:00' // the evening before ticket booking opens
const END_OF_DAY = '23:59' // for deadlines saved without a time
const HOUR = 36e5

const at = (date, time) => Date.parse(`${date}T${time}:00${OFFSET}`)
export const indianDay = (ms) => new Date(ms + 5.5 * HOUR).toISOString().slice(0, 10)
export const clock = (t) => {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`
}
const when = (days, date, time, end) => `${days === 1 ? 'Tomorrow' : `In ${days} days`}, ${fmtFull(date)}${end > date ? ` to ${fmtFull(end)}` : ''}${time ? ` at ${clock(time)}` : ''}`

// A stage you have already completed needs no alert.
const isPast = (p, d) =>
  p.kind === 'hackathon' &&
  ((/regist/i.test(d.label) && p.status !== 'found') || (/subm|deadline/i.test(d.label) && /submitted|waiting/.test(p.status)))

export function reminders(data, from, to) {
  const out = []
  const push = (id, ms, title, body, tab) => {
    if (ms > from && ms <= to) out.push({ key: `${id}@${ms}`, at: ms, title, body, tab })
  }
  const ahead = (id, days, { title, date, time, end, tab, notes = [] }) => {
    for (const n of days) push(`${id}:${n}d`, at(addDays(date, -n), MORNING), title, [when(n, date, time, end), ...notes].join('\n'), tab)
  }
  const today = []
  for (let d = indianDay(from); d <= indianDay(to); d = addDays(d, 1)) today.push(d)

  const found = clashes(events(data, today[0]), today[0])
  const notesOn = (kind, id, date) => clashNotes(found, (e) => e.kind === kind && e.id === id && e.date === date)

  for (const t of list(data.tasks)) {
    if (t.project) continue
    if (t.type === 'academic' && !isRepeating(t)) {
      if (!t.done && isDate(t.date)) ahead(`task/${t.id}`, [7, 1], { title: t.title, date: t.date, time: t.time, end: t.end, tab: 'calendar', notes: notesOn('task', t.id, t.date) })
    } else if (t.time) {
      for (const d of today) if (isDue(t, d) && t.last !== d) push(`task/${t.id}`, at(d, t.time), t.title, `Now, ${clock(t.time)}`, 'today')
    }
  }

  for (const p of list(data.projects).filter(isActive)) {
    const hack = projectType(p) === 'hack'
    for (const d of p.dates || []) {
      if (!isDate(d.date) || isPast(p, d)) continue
      const label = d.label || 'Date'
      const id = `project/${p.id}/${label}`
      const item = { title: `${p.name}: ${label}`, date: d.date, time: d.time, tab: 'projects', notes: notesOn('project', p.id, d.date) }
      if (p.kind === 'internship' && /end/i.test(label)) {
        push(`${id}:14d`, at(addDays(d.date, -14), MORNING), `${p.name} ends in 2 weeks`, 'Ask for your certificate and finish your report', 'projects')
        continue
      }
      ahead(id, [7, 3, 1], item)
      if (!hack) continue
      const end = at(d.date, d.time || END_OF_DAY)
      push(`${id}:3h`, end - 3 * HOUR, item.title, d.time ? `3 hours left, ${clock(d.time)} today` : 'Today is the last day', 'projects')
    }
    const tasks = projectTasks(data, p.id)
    const page = `plan/${p.id}`
    for (const m of openMilestones(p, tasks)) ahead(`milestone/${p.id}/${m.id}`, [3, 1], { title: `${p.name}: ${m.name}`, date: m.due, tab: page })
    // Tasks that are due on the same day share one alert.
    const dues = openDues(p, tasks)
    for (const date of new Set(dues.map((t) => t.due))) {
      const due = dues.filter((t) => t.due === date)
      push(`due/${p.id}/${date}`, at(addDays(date, -1), MORNING), `${p.name}: ${due.length === 1 ? 'a task is' : `${due.length} tasks are`} due tomorrow`, names(due.map((t) => ({ name: t.title }))), page)
    }
    // Internship update, every Friday at 6 pm
    if (p.kind === 'internship')
      for (const d of today) if (toDate(d).getDay() === 5) push(`weekly/${p.id}`, at(d, '18:00'), `${p.name}: weekly update`, 'Write down what you did this week', 'projects')
  }

  for (const t of list(data.trips)) {
    if (t.status !== 'book') continue
    for (const { date, word, opens } of tripLegs(t)) {
      const body = `${word === 'travel' ? 'Travel' : 'Return'} on ${fmtFull(date)}`
      push(`trip/${t.id}/${word}:eve`, at(addDays(opens, -1), EVENING), `${t.name}: booking opens tomorrow at 8 am`, body, 'calendar')
      push(`trip/${t.id}/${word}:open`, at(opens, '07:45'), `${t.name}: booking opens in 15 minutes`, body, 'calendar')
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

const BATCH = HOUR / 4 // new contests from the same quarter hour share one alert
export const MORNING_AT = '07:30'
const names = (xs) => xs.slice(0, 3).map((x) => x.name).join(', ') + (xs.length > 3 ? ` and ${xs.length - 3} more` : '')

export function morningText(data, day) {
  const { rows, carried } = todayTasks(data, day)
  const todo = [...rows.filter((t) => !isTaskDone(t, day)), ...carried]
  const classes = classesOn(data, day)
  const study = (studyPlan(data, day).find((p) => p.day === day)?.items || []).filter((u) => !u.done)
  const next = events(data, day).find((e) => lastDay(e) >= day && e.type !== 'daily')
  const m = money(data, day)
  const days = next && Math.max(0, daysBetween(day, next.date))
  return {
    title: todo.length ? `${todo.length} thing${todo.length > 1 ? 's' : ''} to do today` : 'Good morning. No tasks today',
    body: [
      todo.length && names(todo.map((t) => ({ name: todayText(t) }))),
      classes.length && `${classes.length} class${classes.length > 1 ? 'es' : ''}, first at ${clock(classes[0].start)}`,
      study.length && `Study: ${names(study.map((u) => ({ name: u.t })))}`,
      next && `Next: ${next.title}, ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`,
      m.hasBudget && `Safe to spend: ${rupees(Math.max(0, m.safe))}`,
    ].filter(Boolean).join('\n'),
  }
}

// The morning summary, and contests from the Check out page. Both can be turned off in Settings.
export function digests(data, from, to) {
  const out = []
  const choice = { morning: MORNING_AT, contests: true, ...data.settings?.alerts }
  const due = (ms) => ms > from && ms <= to
  for (let d = indianDay(from); d <= indianDay(to); d = addDays(d, 1)) {
    if (choice.morning && due(at(d, choice.morning))) out.push({ key: `morning/${d}`, at: at(d, choice.morning), ...morningText(data, d), tab: 'today' })
    if (!choice.contests || !due(at(d, MORNING))) continue
    const day = addDays(d, 2)
    const closing = checkout(data, d).filter((x) => x.deadline === day)
    if (closing.length)
      out.push({ key: `closing/${d}`, at: at(d, MORNING), title: `${closing.length === 1 ? closing[0].name : `${closing.length} contests`}: registration closes in 2 days`, body: closing.length === 1 ? `Register by ${fmtFull(day)}` : names(closing), tab: 'checkout' })
  }
  if (choice.contests) {
    const batches = {}
    for (const x of checkout(data, indianDay(to))) if (x.found) (batches[Math.floor(x.found / BATCH) + 1] ||= []).push(x)
    for (const [n, xs] of Object.entries(batches))
      if (due(n * BATCH)) out.push({ key: `contests/${n}`, at: n * BATCH, title: xs.length === 1 ? 'New contest to check out' : `${xs.length} new contests to check out`, body: names(xs), tab: 'checkout' })
  }
  return out
}
