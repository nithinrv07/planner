import { describe, expect, test } from 'vitest'
import { addDays, addMonths, daysBetween, daysInMonth, iso } from '../src/lib/dates.js'
import {
  archive, attention, calendarLink, clashes, dropTask, events, ideasToReview, isDue, matchingIdeas, money, moneyWarning,
  parseIdea, parseSpend, rupees, tickPatch, todayTasks,
} from '../src/lib/calc.js'

const data = (o) => ({ tasks: {}, projects: {}, ideas: {}, trips: {}, spends: {}, diary: {}, settings: {}, ...o })

describe('dates', () => {
  test('month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(daysInMonth('2027-02')).toBe(28)
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
  })
  test('a date is the local day on both sides of midnight', () => {
    expect(iso(new Date(2027, 0, 31, 23, 59, 59))).toBe('2027-01-31')
    expect(iso(new Date(2027, 1, 1, 0, 0, 0))).toBe('2027-02-01')
  })
})

describe('tasks', () => {
  test('repeats fall on the right days', () => {
    const fri = '2027-01-01', sat = '2027-01-02'
    expect(isDue({ repeat: 'weekdays', date: fri }, fri)).toBe(true)
    expect(isDue({ repeat: 'weekdays', date: fri }, sat)).toBe(false)
    expect(isDue({ repeat: 'weekly', date: fri }, '2027-01-08')).toBe(true)
    expect(isDue({ repeat: 'daily', date: sat }, fri)).toBe(false)
  })
  test('unfinished tasks carry over, finished ones do not', () => {
    const d = data({ tasks: { a: { title: 'a', date: '2026-12-31' }, b: { title: 'b', date: '2026-12-31', done: true, doneOn: '2026-12-31' }, c: { title: 'c', date: '2027-01-01' } } })
    const r = todayTasks(d, '2027-01-01')
    expect(r.carried.map((t) => t.id)).toEqual(['a'])
    expect(r.rows.map((t) => t.id)).toEqual(['c'])
  })
  test('a review over several days is due each day and carries over only after it ends', () => {
    const d = data({ tasks: { r: { title: 'Review', type: 'academic', date: '2026-12-28', end: '2026-12-31' } } })
    const on = (now) => { const r = todayTasks(d, now); return [r.rows.length, r.carried.length] }
    expect([on('2026-12-27'), on('2026-12-28'), on('2026-12-31'), on('2027-01-01')]).toEqual([[0, 0], [1, 0], [1, 0], [0, 1]])
    expect(events(d, '2026-12-27')[0]).toMatchObject({ date: '2026-12-28', end: '2026-12-31', hard: true })
  })
  test('the archive holds what is finished, dropped or past, and can put it back', () => {
    const now = '2027-02-10'
    const d = data({
      tasks: { a: { title: 'Done', done: true, doneOn: '2027-02-09' }, b: { title: 'Open', date: now }, c: { title: 'Late', date: '2027-02-01', ...dropTask(now) }, d: { title: 'Habit', repeat: 'daily', done: true } },
      projects: { p: { name: 'Old', kind: 'hackathon', status: 'done' }, q: { name: 'Paused', kind: 'personal', status: 'paused' } },
      ideas: { i: { text: 'No', status: 'dropped', created: '2027-01-01' }, j: { text: 'Yes', status: 'open', created: '2027-01-01' } },
      trips: { t: { name: 'Past', travel: '2027-01-13', back: '2027-01-17', status: 'conf' }, u: { name: 'Now', travel: '2027-02-09', back: now, status: 'conf' } },
      spends: { s: { note: 'tea', amount: 10, kind: 'out', date: '2027-01-31' }, v: { note: 'bus', amount: 20, kind: 'out', date: '2027-02-01' } },
      diary: { '2027-02-09': { text: 'hello' }, [now]: { text: 'today' } },
    })
    const found = archive(d, now)
    expect(found.map((x) => `${x.group}/${x.id}`).sort()).toEqual(['diary/2027-02-09', 'ideas/i', 'projects/p', 'spends/s', 'tasks/a', 'tasks/c', 'trips/t'])
    expect(todayTasks(d, now)).toMatchObject({ rows: [{ id: 'b' }, { id: 'd' }], carried: [] })
    expect(ideasToReview(d, now).map((i) => i.id)).toEqual(['j'])
    for (const x of found.filter((x) => x.back)) Object.assign(d[x.group][x.id], x.back)
    expect(archive(d, now).filter((x) => x.back)).toEqual([])
    expect(d.projects.p.status).toBe('found')
  })
  test('unticking a repeating task restores its last date', () => {
    const t = { repeat: 'daily', last: '2027-01-01' }
    const ticked = { ...t, ...tickPatch(t, '2027-01-02') }
    expect(ticked.last).toBe('2027-01-02')
    expect(tickPatch(ticked, '2027-01-02')).toEqual({ last: '2027-01-01' })
  })
})

describe('calendar', () => {
  const now = '2027-01-01'
  const hack = (dates, o) => ({ name: 'H', kind: 'hackathon', status: 'registered', dates, ...o })
  test('overlapping ranges clash, touching neighbours do not', () => {
    const d = data({
      projects: { a: hack([{ label: 'Final', date: '2027-01-30', end: '2027-02-01' }]) },
      tasks: { x: { title: 'Exam', type: 'academic', date: '2027-02-01' }, y: { title: 'Exam 2', type: 'academic', date: '2027-02-02' } },
    })
    const c = clashes(events(d, now), now)
    expect(c).toHaveLength(1)
    expect(c[0].date).toBe('2027-02-01')
  })
  test('daily tasks and dates of the same item never clash', () => {
    const d = data({
      projects: { a: hack([{ label: 'A', date: '2027-01-05' }, { label: 'B', date: '2027-01-05' }]) },
      tasks: { x: { title: 'Laundry', type: 'daily', date: '2027-01-05' } },
    })
    expect(clashes(events(d, now), now)).toEqual([])
  })
  test('ticket booking opens 60 days before travel', () => {
    const d = data({ trips: { p: { name: 'Pongal', travel: '2027-03-02', status: 'book' } } })
    expect(events(d, now)[0]).toMatchObject({ date: '2027-01-01', time: '07:45' })
    expect(attention(d, now)[0].title).toBe('Pongal: booking opens today at 8 am')
    expect(attention(d, '2026-12-31')[0].title).toBe('Pongal: booking opens tomorrow at 8 am')
    expect(attention(d, '2026-12-30')).toEqual([])
  })
  test('attention: missing dates, quiet projects, internship ending', () => {
    const d = data({
      projects: {
        a: hack([]),
        b: hack([{ label: 'Final', date: '2027-01-20' }]),
        c: { name: 'I', kind: 'internship', status: 'active', updated: '2026-12-25', dates: [{ label: 'End', date: '2027-01-15' }] },
        d: { name: 'Old', kind: 'college', status: 'done', updated: '2026-01-01' },
      },
    })
    expect(attention(d, now).map((x) => x.title)).toEqual(['H: no upcoming date', 'H: add the submission date', 'I ends 15 Jan', 'I has gone quiet'])
  })
  test('calendar links', () => {
    const dates = (e) => new URL(calendarLink(e)).searchParams.get('dates')
    expect(dates({ title: 'x', date: '2027-01-31' })).toBe('20270131/20270201')
    expect(dates({ title: 'x', date: '2027-01-31', time: '07:45' })).toBe('20270131T074500/20270131T081500')
    expect(dates({ title: 'x', date: '2027-01-31', time: '23:50' })).toBe('20270131T235000/20270131T235900')
  })
})

describe('ideas', () => {
  test('tags work in Tamil and English', () => {
    expect(parseIdea('Bus tracker #iot #தமிழ்')).toEqual({ text: 'Bus tracker', tags: ['iot', 'தமிழ்'] })
  })
  test('review starts after 7 days, three at most, and tags match hackathons', () => {
    const ideas = Object.fromEntries([1, 2, 3, 4].map((n) => [n, { text: 'i' + n, created: `2026-12-0${n}`, status: 'open', tags: ['AI'] }]))
    ideas.new = { text: 'new', created: '2026-12-27', status: 'open' }
    const d = data({ ideas })
    expect(ideasToReview(d, '2027-01-01').map((i) => i.id)).toEqual(['1', '2', '3'])
    expect(matchingIdeas({ kind: 'hackathon', tags: ['ai'] }, d)).toHaveLength(4)
  })
})

describe('money', () => {
  const base = (spends, main) => data({ spends, settings: { main: { budget: 6000, savings: 500, bills: [{ name: 'Recharge', amount: 300 }], ...main } } })
  test('follows the formula in the plan', () => {
    const m = money(base({
      a: { amount: 1000, kind: 'out', date: '2027-01-05' },
      b: { amount: 50, kind: 'out', date: '2027-01-22' },
      c: { amount: 800, kind: 'in', date: '2027-01-02' },
      d: { amount: 200, kind: 'lent', date: '2027-01-03' },
      e: { amount: 999, kind: 'lent', date: '2027-01-03', settled: true },
      f: { amount: 999, kind: 'out', date: '2026-12-31' },
    }), '2027-01-22')
    // (6000 + 800 - 500 - 300 - 1000 - 200) / 10 - 50
    expect(m.safe).toBe(430)
    expect(m.daysLeft).toBe(10)
  })
  test('last day of the month, then a fresh start', () => {
    const d = base({ a: { amount: 5000, kind: 'out', date: '2027-01-30' } })
    expect(money(d, '2027-01-31').safe).toBe(200)
    expect(money(d, '2027-02-01').safe).toBeCloseTo(5200 / 28)
  })
  test('warnings', () => {
    const w = (amount, now) => moneyWarning(money(base({ a: { amount, kind: 'out', date: '2027-01-01' } }), now))
    expect(w(5200, '2027-01-31')).toMatch(/over this month/)
    expect(w(4200, '2027-01-31')).toMatch(/80%/)
    expect(w(1500, '2027-01-02')).toMatch(/spending fast/)
    expect(w(2700, '2027-01-31')).toMatch(/half/)
    expect(w(100, '2027-01-31')).toBe('')
  })
  test.each([
    ['120 lunch', 120, 'Food', 'lunch'],
    ['bus ku 40 rupees', 40, 'Travel', 'bus ku'],
    ['₹1,250 ESP32 sensor', 1250, 'Projects', 'ESP32 sensor'],
    ['2 tea 30', 30, 'Food', '2 tea'],
    ['சாப்பாடு 80 ரூபாய்', 80, 'Food', 'சாப்பாடு'],
    ['steam 500', 500, 'Other', 'steam'],
    ['lunch', 0, 'Food', 'lunch'],
  ])('parses "%s"', (text, amount, cat, note) => expect(parseSpend(text)).toEqual({ amount, cat, note }))
  test('rupees', () => {
    expect(rupees(-1234.4)).toBe('-₹1,234')
    expect(rupees(-0.2)).toBe('₹0')
  })
})
