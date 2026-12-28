// Pure calculations. `data` is { tasks, projects, ideas, trips, spends, diary, settings },
// each a map of id -> document. `now` is today's date string.
import { addDays, daysBetween, daysInMonth, fmt, fmtFull, isDate, toDate } from './dates.js'
import { list } from './list.js'
import { DEADLINE, isDropped, isTicked, openDues, openMilestones, todayText } from './progress.js'
import { BOOKING_DAYS, CATEGORY_WORDS, HOLIDAYS, KINDS, RESULTS, TICKET, statusesFor } from './constants.js'

export { list }
const num = (x) => +x || 0

export const rupees = (n) => (Math.round(n) < 0 ? '-' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN')

/* ---------- tasks ---------- */
export const isRepeating = (t) => !!t.repeat && t.repeat !== 'none'
export const isTaskDone = (t, now) => (t.project ? isTicked(t) : isRepeating(t) ? t.last === now : !!t.done)

// Exams and reviews can run over several days.
export const lastTaskDay = (t) => (isDate(t.end) && t.end > t.date ? t.end : t.date)

export function isDue(t, now) {
  if (!isRepeating(t)) return !isTaskDone(t, now) && isDate(t.date) && t.date <= now && now <= lastTaskDay(t)
  if (isDate(t.date) && t.date > now) return false
  const day = toDate(now).getDay()
  if (t.repeat === 'daily') return true
  if (t.repeat === 'weekdays') return day > 0 && day < 6
  return isDate(t.date) ? toDate(t.date).getDay() === day : day === 1
}

// Tasks of a paused, finished or deleted project, and dropped ones, wait in the project.
const isLive = (data, t) => !t.project || (!isDropped(t) && !!data.projects[t.project] && isActive(data.projects[t.project]))
const finishedToday = (t, now) => (t.project ? t.date === now || (isDate(t.date) && t.date < now && [t.said, t.confirmed].includes(now)) : t.doneOn === now)

export function todayTasks(data, now) {
  const all = list(data.tasks).filter((t) => isLive(data, t))
  const byTime = (a, b) => (a.time || '99').localeCompare(b.time || '99')
  return {
    rows: all
      .filter((t) => isDue(t, now) || (!isRepeating(t) && isTaskDone(t, now) && finishedToday(t, now)))
      .sort((a, b) => isTaskDone(a, now) - isTaskDone(b, now) || byTime(a, b)),
    carried: all
      .filter((t) => !isRepeating(t) && !isTaskDone(t, now) && isDate(t.date) && lastTaskDay(t) < now)
      .sort((a, b) => a.date.localeCompare(b.date)),
  }
}

export const tickPatch = (t, now) =>
  isRepeating(t)
    ? t.last === now
      ? { last: t.prev || '' }
      : { last: now, prev: t.last || '' }
    : t.done
      ? { done: false }
      : { done: true, doneOn: now }

/* ---------- projects ---------- */
export const projectType = (p) => (p.kind === 'hackathon' || p.kind === 'event' ? 'hack' : 'proj')
export const isActive = (p) => p.status !== 'done' && p.status !== 'paused'
export const hasSubmissionDate = (p) => (p.dates || []).some((d) => /subm|deadline/i.test(d.label) && isDate(d.date))
export const upcomingDates = (p, now) => (p.dates || []).filter((d) => isDate(d.date) && (d.end || d.date) >= now)

export function matchingIdeas(project, data) {
  if (project.kind !== 'hackathon') return []
  const tags = (project.tags || []).map((t) => t.toLowerCase())
  return list(data.ideas).filter((i) => i.status !== 'dropped' && (i.tags || []).some((t) => tags.includes(t.toLowerCase())))
}

/* ---------- calendar ---------- */
export const tripLegs = (t) =>
  [
    { date: t.travel, word: 'travel' },
    { date: t.back, word: 'return' },
  ]
    .filter((l) => isDate(l.date))
    .map((l) => ({ ...l, opens: addDays(l.date, -BOOKING_DAYS) }))

// `hard` marks fixed commitments that can clash with each other, and `deadline` the end of a project.
// Things with a `page` open there, the others open in the edit form.
export function events(data, now) {
  const out = []
  const byProject = {}
  for (const t of list(data.tasks)) {
    if (t.project) {
      if (!isLive(data, t)) continue
      ;(byProject[t.project] ||= []).push(t)
      if (isDate(t.date) && !isTicked(t))
        out.push({ date: t.date, title: `${data.projects[t.project].name}: ${todayText(t)}`, type: 'daily', kind: 'task', id: t.id, page: `plan/${t.project}/${t.id}` })
      continue
    }
    if (!isDate(t.date) || isRepeating(t) || t.done) continue
    const academic = t.type === 'academic'
    const end = lastTaskDay(t) > t.date ? t.end : ''
    out.push({ date: t.date, time: t.time, end, title: t.title, type: academic ? 'acad' : 'daily', kind: 'task', id: t.id, hard: academic })
  }
  for (const p of list(data.projects)) {
    if (!isActive(p)) continue
    const base = { type: projectType(p), kind: 'project', id: p.id }
    for (const d of p.dates || []) {
      if (!isDate(d.date)) continue
      const end = isDate(d.end) && d.end > d.date ? d.end : ''
      out.push({ ...base, date: d.date, time: d.time, end, title: `${p.name}: ${d.label || 'date'}`, label: d.label || '', hard: true, deadline: base.type === 'proj' && DEADLINE.test(d.label || '') })
    }
    const tasks = byProject[p.id] || []
    for (const m of openMilestones(p, tasks)) out.push({ ...base, kind: 'milestone', id: `${p.id}-${m.id}`, date: m.due, title: `${p.name}: ${m.name} milestone`, page: `plan/${p.id}` })
    for (const t of openDues(p, tasks)) out.push({ ...base, kind: 'due', id: t.id, date: t.due, title: `${p.name}: ${t.title} is due`, page: `plan/${p.id}/${t.id}` })
    if (p.next && isDate(p.nextDate)) out.push({ ...base, date: p.nextDate, title: `${p.name}: ${p.next}` })
  }
  for (const t of list(data.trips)) {
    if (t.status === 'skip') continue
    const base = { type: 'trip', kind: 'trip', id: t.id }
    for (const { date, word, opens } of tripLegs(t)) {
      out.push({ ...base, date, title: `${t.name}: ${word} day`, hard: true })
      if (t.status === 'book' && opens >= now)
        out.push({ ...base, date: opens, time: '07:45', title: `${t.name}: ${word} ticket booking opens at 8 am` })
    }
  }
  const key = (e) => e.date + (e.time || '99')
  return out.sort((a, b) => key(a).localeCompare(key(b)))
}

export const lastDay = (e) => e.end || e.date
export const eventsOn = (evs, day) => evs.filter((e) => e.date <= day && lastDay(e) >= day)

// A project deadline the day before an exam or a hackathon is as bad as one on the same day.
const isDayBefore = (a, b) => a.deadline && ['acad', 'hack'].includes(b.type) && !/regist|result/i.test(b.label || '') && addDays(lastDay(a), 1) === b.date

export function clashes(evs, now) {
  const hard = evs.filter((e) => e.hard && lastDay(e) >= now)
  const out = []
  hard.forEach((a, i) => {
    for (const b of hard.slice(i + 1)) {
      const sameItem = a.kind === b.kind && a.id === b.id
      if (sameItem) continue
      if (a.date <= lastDay(b) && b.date <= lastDay(a)) out.push({ a, b, date: a.date > b.date ? a.date : b.date })
      else if (isDayBefore(a, b)) out.push({ a, b, date: lastDay(a), before: true })
    }
  })
  return out
}

// What clashes with one date of an item, in words. `is(event)` says which event is meant.
export const clashNotes = (found, is) =>
  found.filter((c) => is(c.a) || is(c.b)).map((c) => {
    const other = is(c.a) ? c.b : c.a
    return !c.before ? `Same day as ${other.title}` : other === c.b ? `The day before ${other.title}` : `The day after ${other.title}`
  })

/* ---------- ideas ---------- */
export function ideasToReview(data, now) {
  const seen = (i) => i.reviewed || i.created || now
  return list(data.ideas)
    .filter((i) => i.status !== 'started' && i.status !== 'dropped' && daysBetween(seen(i), now) >= 7)
    .sort((a, b) => seen(a).localeCompare(seen(b)))
    .slice(0, 3)
}

export function parseIdea(line) {
  const re = /#([\p{L}\p{M}\p{N}_-]+)/gu
  const tags = [...line.matchAll(re)].map((m) => m[1])
  return { text: line.replace(re, '').replace(/\s+/g, ' ').trim() || line.trim(), tags }
}

/* ---------- needs attention ---------- */
export function attention(data, now) {
  const out = []
  const push = (type, title, sub, kind, id, tag) => out.push({ type, title, sub, kind, id, tag })

  for (const { a, b, date, before } of clashes(events(data, now), now))
    push('hack', before ? `Tight dates, ${fmtFull(date)}` : `Clash on ${fmtFull(date)}`, before ? `${a.title} is the day before ${b.title}` : `${a.title} and ${b.title}`, a.kind, a.id, 'Clash')

  for (const t of list(data.trips)) {
    if (t.status !== 'book') continue
    for (const { date, word, opens } of tripLegs(t)) {
      const n = daysBetween(now, opens)
      if (date < now || n > 1) continue
      const title = n === 1 ? 'booking opens tomorrow at 8 am' : n === 0 ? 'booking opens today at 8 am' : 'booking is open'
      push('trip', `${t.name}: ${title}`, `${word === 'travel' ? 'Travel' : 'Return'} on ${fmtFull(date)}`, 'trip', t.id)
    }
  }

  for (const p of list(data.projects).filter(isActive)) {
    const upcoming = upcomingDates(p, now)
    if (p.kind === 'hackathon' && !upcoming.length)
      push('hack', `${p.name}: no upcoming date`, 'Add the next deadline so you do not miss it', 'project', p.id)
    else if (p.kind === 'hackathon' && p.status === 'registered' && !hasSubmissionDate(p))
      push('hack', `${p.name}: add the submission date`, 'You are registered, but the next stage is missing', 'project', p.id)
    if (p.kind === 'internship')
      for (const d of upcoming)
        if (/end/i.test(d.label) && daysBetween(now, d.date) <= 14)
          push('proj', `${p.name} ends ${fmt(d.date)}`, 'Ask for your certificate and finish your report', 'project', p.id)
    // Ticking its tasks and pushing code count as work on it too.
    const signs = [p.checked?.pushed?.slice(0, 10), ...list(data.tasks).filter((t) => t.project === p.id).flatMap((t) => [t.said, t.confirmed, t.began, t.override])]
    const worked = isDate(p.updated) && [p.updated, ...signs.filter(isDate)].sort().at(-1)
    if (worked && daysBetween(worked, now) >= 7)
      push(projectType(p), `${p.name} has gone quiet`, `No update for ${daysBetween(worked, now)} days`, 'project', p.id)
  }

  const review = ideasToReview(data, now).length
  if (toDate(now).getDay() === 0 && review)
    push('idea', 'Sunday idea review', `${review} saved idea${review > 1 ? 's' : ''} to look at again`, 'ideas')
  return out
}

/* ---------- money ---------- */
export function money(data, now, month = now.slice(0, 7)) {
  const settings = data.settings?.main || {}
  const spends = list(data.spends).filter((s) => (s.date || '').startsWith(month))
  const sum = (f) => spends.filter(f).reduce((a, s) => a + num(s.amount), 0)
  const out = sum((s) => s.kind === 'out')
  const extra = sum((s) => s.kind === 'in')
  const lent = sum((s) => s.kind === 'lent' && !s.settled)
  const spentToday = sum((s) => s.kind === 'out' && s.date === now)
  const bills = (settings.bills || []).reduce((a, b) => a + num(b.amount), 0)
  const setAside = bills + num(settings.savings)
  const pool = num(settings.budget) + extra - setAside

  const days = daysInMonth(month)
  const day = month === now.slice(0, 7) ? +now.slice(8) : days
  // Anything logged for a later day this month counts as already committed.
  const safe = (pool - (out - spentToday) - lent) / (days - day + 1) - spentToday
  return {
    settings, spends, out, lent, setAside, spentToday, safe,
    daysLeft: days - day + 1,
    left: pool - out - lent,
    percent: pool > 0 ? (out / pool) * 100 : out > 0 ? 100 : 0,
    pace: (day / days) * 100,
    hasBudget: num(settings.budget) > 0,
  }
}

export function moneyWarning(m) {
  if (m.percent >= 100) return "You are over this month's budget."
  if (m.percent >= 80) return "You have used over 80% of this month's money."
  if (m.percent > m.pace + 15)
    return `You are spending fast: ${Math.round(m.percent)}% used, ${Math.round(m.pace)}% of the month gone.`
  if (m.percent >= 50) return "You have used half of this month's money."
  return ''
}

// "120 lunch" or "bus ku 40 rupees". Without a currency word, the largest number wins.
export function parseSpend(text) {
  const marked =
    text.match(/(?:₹|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d+)?)/i) ||
    text.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:₹|rs\b|rupees?|rupai|ரூ[\p{L}\p{M}]*)/iu)
  const value = (s) => parseFloat(s.replace(/,/g, ''))
  const bare = [...text.matchAll(/(?<![\w.])(\d[\d,]*(?:\.\d+)?)(?![\w])/g)].map((m) => m[1]).sort((a, b) => value(b) - value(a))
  const raw = marked ? marked[1] : bare[0]
  const cat = Object.keys(CATEGORY_WORDS).find((k) => CATEGORY_WORDS[k].test(text)) || 'Other'
  const note = text.replace(marked ? marked[0] : raw || '', '').replace(/\s+/g, ' ').trim()
  return { amount: raw ? value(raw) : 0, cat, note: note || cat }
}

/* ---------- Google Calendar link ---------- */
export function calendarLink(e) {
  const compact = (s) => s.replace(/-/g, '')
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title })
  if (e.time && !e.end) {
    const [h, m] = e.time.split(':').map(Number)
    const end = Math.min(h * 60 + m + 30, 1439)
    const t = (mins) => `${compact(e.date)}T${String(Math.floor(mins / 60)).padStart(2, '0')}${String(mins % 60).padStart(2, '0')}00`
    q.set('dates', `${t(h * 60 + m)}/${t(end)}`)
    q.set('ctz', 'Asia/Kolkata')
  } else q.set('dates', `${compact(e.date)}/${compact(addDays(lastDay(e), 1))}`)
  return `https://calendar.google.com/calendar/render?${q}`
}

/* ---------- check out ---------- */
export const lastChance = (x) => x.deadline || x.event || addDays(x.sent, 30)

// Hackathons from email that are still open, soonest first. The same one is often sent twice.
export function checkout(data, now) {
  const seen = new Set()
  const keys = (x) => [x.link && x.link.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase(), x.name.toLowerCase()].filter(Boolean)
  return list(data.checkout)
    .sort((a, b) => (a.state === 'new') - (b.state === 'new') || (b.sent || '').localeCompare(a.sent || '') || a.id.localeCompare(b.id))
    .filter((x) => {
      const known = keys(x).some((k) => seen.has(k))
      keys(x).forEach((k) => seen.add(k))
      return !known && x.state === 'new' && lastChance(x) >= now
    })
    .sort((a, b) => !(a.deadline || a.event) - !(b.deadline || b.event) || lastChance(a).localeCompare(lastChance(b)))
}

export const checkoutProject = (x, now) => ({
  kind: 'hackathon', status: 'found', name: x.name, link: x.link || '', updated: now, tags: [], checklist: [],
  dates: [
    { label: 'Registration closes', date: x.deadline },
    { label: 'Submission', date: x.submit },
    { label: 'Event', date: x.event, end: x.eventEnd || '' },
  ].filter((d) => isDate(d.date)),
  notes: [x.about, x.prize && `Prize: ${x.prize}`, x.team && `Team size: ${x.team}`, x.by && `Organiser: ${x.by}`, x.mode && `Mode: ${x.mode}`].filter(Boolean).join('\n'),
})

/* ---------- timetable ---------- */
const minutes = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5)
export const classesFor = (data, weekday) => list(data.classes).filter((c) => +c.day === +weekday).sort((a, b) => a.start.localeCompare(b.start))

// Classes on a date, with the free time of half an hour or more after each one.
export function classesOn(data, day) {
  const until = data.settings?.timetable?.until
  if (HOLIDAYS[day] || (isDate(until) && day > until)) return []
  const all = classesFor(data, toDate(day).getDay())
  return all.map((c, i) => {
    const free = all[i + 1] ? minutes(all[i + 1].start) - minutes(c.end) : 0
    return { ...c, free: free >= 30 ? free : 0 }
  })
}
export const duration = (m) => [m >= 60 && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ')

/* ---------- study plan ---------- */
export const EXAM = /exam|assessment|theory|practical|test|viva|quiz|\bia\b/i
export const exams = (data, now) =>
  list(data.tasks)
    .filter((t) => t.type === 'academic' && !t.done && !isRepeating(t) && isDate(t.date) && t.date >= now && (t.units?.length || EXAM.test(t.title)))
    .sort((a, b) => a.date.localeCompare(b.date))

// Spreads the units that are left over the days before each exam, nearest exam first.
// It works out one steady pace that finishes every exam's units in time, so a missed day
// makes the next days a little fuller. Units ticked today still count as today's.
export function studyPlan(data, now) {
  const units = exams(data, now).flatMap((e) =>
    (e.units || []).map((u, i) => ({ exam: e, i, t: u.t, done: u.d === now, skip: u.d && u.d !== now, days: Math.max(1, daysBetween(now, e.date)) })),
  )
  const left = units.filter((u) => !u.skip).sort((a, b) => b.done - a.done)
  let pace = [1, Infinity] // units, days
  left.forEach((u, k) => {
    if (!u.done && (k + 1) * pace[1] > pace[0] * u.days) pace = [k + 1, u.days]
  })
  const plan = new Map()
  left.forEach((u, k) => {
    const n = u.done || pace[1] === Infinity ? 0 : Math.min(u.days - 1, Math.floor((k * pace[1]) / pace[0]))
    const day = addDays(now, n)
    plan.set(day, [...(plan.get(day) || []), u])
  })
  return [...plan].sort(([a], [b]) => a.localeCompare(b)).map(([day, items]) => ({ day, items }))
}

/* ---------- hackathon results ---------- */
export const results = (data) =>
  list(data.projects)
    .filter((p) => p.kind === 'hackathon' && (p.status === 'done' || p.result))
    .map((p) => ({ ...p, on: p.resultDate || (p.dates || []).map((d) => d.end || d.date).filter(isDate).sort().at(-1) || p.updated || '' }))
    .sort((a, b) => b.on.localeCompare(a.on))

export const resumeText = (data) =>
  results(data)
    .filter((p) => ['won', 'placed', 'shortlisted'].includes(p.result))
    .map((p) => `${p.name}: ${p.award || RESULTS[p.result]}${isDate(p.on) ? ` (${fmt(p.on, { month: 'short', year: 'numeric' })})` : ''}${p.certificate ? `, ${p.certificate}` : ''}`)
    .join('\n')

/* ---------- archive ---------- */
export const dropTask = (now) => ({ done: true, doneOn: '', droppedOn: now })

// Everything finished, dropped or past, newest first. `back` is the change that makes it current again.
export function archive(data, now) {
  const pick = (c, keep, make) => list(data[c]).filter(keep).map((x) => ({ group: c, id: x.id, ...make(x) }))
  const month = now.slice(0, 7)
  return [
    ...pick('tasks', (t) => t.done && !isRepeating(t), (t) => ({
      title: t.title, sub: t.droppedOn ? 'Dropped' : 'Done', date: t.droppedOn || t.doneOn || t.date, form: 'task', text: t.note,
      back: { done: false, doneOn: '', droppedOn: '' }, undo: { done: true, doneOn: t.doneOn || '', droppedOn: t.droppedOn || '' },
    })),
    ...pick('projects', (p) => p.status === 'done', (p) => ({
      title: p.name, sub: `${KINDS[p.kind] || 'Project'} done`, date: p.updated, form: 'project', text: p.notes,
      back: { status: Object.keys(statusesFor(p.kind))[0], updated: now }, undo: { status: 'done', updated: p.updated || '' },
    })),
    ...pick('ideas', (i) => i.status === 'started' || i.status === 'dropped', (i) => ({
      title: i.text, sub: i.status === 'dropped' ? 'Dropped' : 'Started as a project', date: i.droppedOn || i.created, form: 'idea',
      back: { status: 'open', droppedOn: '', reviewed: now }, undo: { status: i.status, droppedOn: i.droppedOn || '', reviewed: i.reviewed || '' },
    })),
    ...pick('trips', (t) => isDate(t.travel) && (t.back || t.travel) < now, (t) => ({ title: t.name, sub: TICKET[t.status], date: t.travel, form: 'trip' })),
    ...pick('checkout', (x) => x.state === 'skipped', (x) => ({
      title: x.name, sub: 'Skipped', date: x.skippedOn, text: x.about,
      back: { state: 'new', skippedOn: '' }, undo: { state: 'skipped', skippedOn: x.skippedOn || '' },
    })),
    ...pick('spends', (s) => isDate(s.date) && s.date.slice(0, 7) < month, (s) => ({
      title: `${s.note || 'Money'}: ${s.kind === 'in' ? '+' : ''}${rupees(num(s.amount))}`, date: s.date, form: 'spend',
      sub: s.kind === 'in' ? 'Money in' : s.kind === 'lent' ? (s.settled ? 'Paid back' : 'Owed to you') : s.cat || 'Other',
    })),
    ...pick('diary', (d) => d.text && isDate(d.id) && d.id < now, (d) => ({ title: fmtFull(d.id), sub: '', date: d.id, text: d.text })),
  ].sort((a, b) => (b.date || '').localeCompare(a.date || ''))
}
