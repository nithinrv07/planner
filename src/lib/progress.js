// Progress, health and next steps of a project. Plain calculations, no AI.
//
// A project task is a document in `tasks` with these extra fields:
//   project, milestone   ids. The project keeps `milestones: [{ id, name, due }]` in order
//   date, due            the day it is planned for, and the day it has to be finished
//   effort               hours
//   status               not_started, in_progress, code_complete or verified
//   code                 false for a PPT, a report and so on
//   checklist            [{ t, kind: 'code' | 'test', found, path, commit, note }]
//   after                ids of the tasks that have to be finished first
//   confirmed            the day you said that it works. A check may question that, not undo it
//   said                 the day you said that a code task is built, until a check has seen the code
//   began                the day you said that you started it
//   override, overrideWhy  the day you corrected its status, and why. Checks leave that status alone
//   okay                 questions you have answered: checklist texts, or FINISHED
//   blocked, blockedWhy, dropped (a date), source
import { list } from './calc.js'
import { addDays, isDate } from './dates.js'

export const GUESS = 2 // hours, when a task has no effort
const UNPROVEN = 0.8 // the most that reading code alone can give
const TINY = 1e-9 // absorbs the rounding of decimal numbers
export const HEALTH = { on_track: 'On track', at_risk: 'At risk', behind: 'Behind' }

export const STATUS = { not_started: 'Not started', in_progress: 'In progress', code_complete: 'Built, not tested', verified: 'Done' }

export const isDropped = (t) => !!t.dropped
export const projectTasks = (data, id) => list(data.tasks).filter((t) => t.project === id && !isDropped(t))
export const statusOf = (t) => t.status || (t.done ? 'verified' : 'not_started')
export const isBuilt = (t) => ['code_complete', 'verified'].includes(statusOf(t))

export const hasEffort = (t) => +t.effort > 0
export const effortOf = (t) => (hasEffort(t) ? +t.effort : GUESS)

// The last date of the project that is a deadline or submission.
export const deadlineOf = (p) =>
  (p.dates || []).filter((d) => /deadline|subm/i.test(d.label || '') && isDate(d.date)).map((d) => d.date).sort().at(-1) || ''

export function taskProgress(t) {
  const status = statusOf(t)
  if (status === 'verified') return 1
  if (status === 'code_complete') return UNPROVEN
  if (status !== 'in_progress') return 0
  if (t.code === false) return 0.5
  const items = t.checklist || []
  return items.length ? (UNPROVEN * items.filter((i) => i.found).length) / items.length : 0
}

// The status that a code task's checklist proves. `passed` says if the repo's own tests passed on that commit.
export function statusFromChecklist(items = [], passed = false) {
  const code = items.filter((i) => i.kind !== 'test')
  const all = items.length > 0 && items.every((i) => i.found)
  if (all && passed && code.length < items.length) return 'verified'
  if (code.length && code.every((i) => i.found)) return 'code_complete'
  return items.some((i) => i.found) ? 'in_progress' : 'not_started'
}

// 100 is shown only when everything is really finished.
const percent = (x) => (x >= 1 ? 100 : Math.min(99, Math.round(x * 100)))

function totals(tasks) {
  const total = tasks.reduce((a, t) => a + effortOf(t), 0)
  const earned = tasks.reduce((a, t) => a + effortOf(t) * taskProgress(t), 0)
  const progress = tasks.length && tasks.every((t) => statusOf(t) === 'verified') ? 1 : total ? earned / total : 0
  return { total, earned, progress, percent: percent(progress), left: Math.max(0, total - earned), estimated: tasks.some((t) => !hasEffort(t)) }
}

// A task with no due date of its own uses its milestone's.
export const dueOf = (project, t) => [t.due, (project.milestones || []).find((m) => m.id === t.milestone)?.due].find(isDate)

// "1.5 h", or "30 min" below an hour
export const hours = (h) => (h > 0 && h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${Math.round(h * 10) / 10} h`)

/* ---------- what you say about a task ---------- */
const CLEAR = { confirmed: '', said: '', override: '', overrideWhy: '' }
export const FINISHED = 'finished'
export const confirmTask = (now) => ({ ...CLEAR, status: 'verified', confirmed: now })
export const startTask = (now) => ({ ...CLEAR, status: 'in_progress', began: now })
// "It is done" about a code task means that it is built. Tests or your own test make it 100%.
export const finishTask = (t, now) => (t.code === false ? confirmTask(now) : { ...CLEAR, status: 'code_complete', said: now })
export const correctTask = (status, why, now) => ({ ...CLEAR, status, overrideWhy: why, override: now, okay: [], ...(status === 'verified' && { confirmed: now }) })
// Back to what the checklist proves.
export const unconfirmTask = (t) => ({ ...CLEAR, status: t.code === false ? 'in_progress' : statusFromChecklist(t.checklist) })

// `now` is today's date in India.
export function projectNumbers(project, allTasks, now) {
  const tasks = allTasks.filter((t) => !isDropped(t))
  const milestones = project.milestones || []
  const sum = totals(tasks)
  const planned = tasks.filter((t) => dueOf(project, t) <= now).reduce((a, t) => a + effortOf(t), 0)
  const score = planned ? sum.earned / planned : null
  const deadline = deadlineOf(project)
  let health = null // no tasks, so there is nothing to judge
  if (tasks.length) {
    if (deadline && deadline < now && sum.progress < 1) health = 'behind'
    else if (score === null || score + TINY >= 0.9) health = 'on_track'
    else health = score + TINY >= 0.7 ? 'at_risk' : 'behind'
  }
  return {
    ...sum, score, health, deadline,
    plannedPercent: percent(sum.total ? planned / sum.total : 0),
    milestones: milestones.map((m) => ({ ...m, ...totals(tasks.filter((t) => t.milestone === m.id)) })),
  }
}

/* ---------- order of work ---------- */

// The ids of tasks that wait for each other in a circle, or null.
export function findLoop(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const state = new Map()
  const path = []
  const visit = (id) => {
    if (state.get(id) === 'done' || !byId.has(id)) return null
    if (state.get(id) === 'open') return path.slice(path.indexOf(id))
    state.set(id, 'open')
    path.push(id)
    for (const next of byId.get(id).after || []) {
      const loop = visit(next)
      if (loop) return loop
    }
    path.pop()
    state.set(id, 'done')
    return null
  }
  for (const t of tasks) {
    const loop = visit(t.id)
    if (loop) return loop
  }
  return null
}

// The exact thing that is missing, not just the task's name.
export function nextStep(t) {
  const test = `Test it and confirm it works: ${t.title}`
  if (statusOf(t) === 'code_complete' && (t.said || t.override)) return test
  const missing = (t.checklist || []).filter((i) => !i.found)
  const item = missing.find((i) => i.kind !== 'test') || missing[0]
  if (item) return item.t
  return statusOf(t) === 'code_complete' ? test : t.title
}

// The unfinished tasks that this one waits for. One that was dropped or deleted holds nothing up.
export const waitsFor = (t, tasks) => (t.after || []).map((id) => tasks.find((o) => o.id === id)).filter((o) => o && !isDropped(o) && !isBuilt(o))

export function doNext(allTasks, now, count = 3) {
  const tasks = allTasks.filter((t) => !isDropped(t))
  const soon = addDays(now, 3)
  return tasks
    .filter((t) => statusOf(t) !== 'verified' && !t.blocked && !waitsFor(t, tasks).length)
    .map((t) => ({
      task: t,
      step: nextStep(t),
      urgent: isDate(t.due) && t.due <= soon ? t.due : '9999',
      unblocks: tasks.filter((o) => (o.after || []).includes(t.id) && !isBuilt(o)).length,
      progress: taskProgress(t),
      effort: effortOf(t),
    }))
    .sort(
      (a, b) =>
        a.urgent.localeCompare(b.urgent) || b.unblocks - a.unblocks || b.progress - a.progress || a.effort - b.effort ||
        a.task.title.localeCompare(b.task.title) || a.task.id.localeCompare(b.task.id),
    )
    .slice(0, count)
}
