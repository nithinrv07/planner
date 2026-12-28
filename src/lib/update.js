// Turning a written update into changes. The AI only proposes. Each proposal is checked here,
// shown to you, and saved only if you tick it.
import { addDays, isDate, toDate } from './dates.js'
import { isWritten } from './plan.js'
import { STATUS, correctTask, finishTask, isBuilt, startTask, statusOf } from './progress.js'

export const MAX_UPDATE = 5000
const text = { type: 'string' }
const KINDS = ['done', 'started', 'not_done', 'blocked', 'unblocked', 'drop', 'due', 'effort', 'add']
export const UPDATE_SCHEMA = {
  type: 'object',
  required: ['changes'],
  properties: {
    changes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['kind'],
        properties: {
          kind: { type: 'string', enum: KINDS },
          task: { ...text, description: 'number of the task, such as T3. Empty for add' },
          why: { ...text, description: 'for blocked and not_done: the reason that is given, or empty' },
          due: { ...text, description: 'for due and add: YYYY-MM-DD, or empty' },
          effort: { type: 'number', description: 'for effort and add: hours, or 0' },
          title: { ...text, description: 'for add' },
          milestone: { ...text, description: 'for add: number of the milestone, such as M2, or empty' },
          code: { type: 'boolean', description: 'for add: false for a presentation, report and so on' },
          checklist: { type: 'array', description: 'for add', items: { type: 'object', required: ['t', 'kind'], properties: { t: text, kind: { type: 'string', enum: ['code', 'test'] } } } },
        },
      },
    },
  },
}

// What the AI sees. Tasks and milestones go by short numbers.
export const updateText = (tasks, milestones, words) =>
  `MILESTONES\n${milestones.map((m, i) => `M${i + 1}: ${m.name}`).join('\n') || 'none'}\n\nTASKS\n${tasks
    .map((t, i) => `T${i + 1}: ${t.title} (${STATUS[statusOf(t)]}${t.blocked ? ', blocked' : ''}, M${milestones.findIndex((m) => m.id === t.milestone) + 1 || '-'})`)
    .join('\n') || 'none'}\n\nUPDATE\n${words}`

const DAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
// A date counts only if the update names it: written out, "today", "tomorrow", or a weekday in the next two weeks.
function isMeant(date, words, today) {
  if (!isDate(date) || addDays(date, 0) !== date) return false
  const says = (w) => new RegExp(`\\b${w}\\b`, 'i').test(words)
  return isWritten(date, words) || (date === today && says('today|tonight')) || (date === addDays(today, 1) && says('tomorrow')) ||
    (date > today && date <= addDays(today, 14) && says(DAY[toDate(date).getDay()]))
}
const str = (x) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')
const plain = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// Keeps only changes that make sense for these tasks. `faults` is what the AI should put right.
export function readUpdate(value, { tasks, milestones, words, today }) {
  if (!Array.isArray(value?.changes)) return { changes: [], faults: ['there is no list of changes'] }
  const changes = []
  const faults = []
  const seen = new Set()
  const hoursIn = (n) => (typeof n === 'number' && n > 0 && n <= 2000 && new RegExp(`(?<![\\d.])${String(n).replace('.', '\\.')}(?![\\d]|\\.\\d)`).test(words) ? n : '')
  for (const c of value.changes.slice(0, 50)) {
    if (!KINDS.includes(c?.kind)) continue
    if (c.kind === 'add') {
      const title = str(c.title).slice(0, 200)
      if (!title || seen.has(plain(title)) || tasks.some((t) => plain(t.title) === plain(title))) continue
      seen.add(plain(title))
      const code = c.code !== false
      const checklist = code && Array.isArray(c.checklist) ? c.checklist.map((i) => ({ t: str(i?.t).slice(0, 300), kind: i?.kind === 'test' ? 'test' : 'code' })).filter((i) => i.t).slice(0, 6) : []
      if (code && checklist.length < 3) faults.push(`the new task "${title}" needs 3 to 6 checklist items`)
      const m = milestones[+str(c.milestone).match(/^M(\d+)$/)?.[1] - 1]
      changes.push({ kind: 'add', title, code, checklist, milestone: m?.id || '', due: isMeant(c.due, words, today) ? c.due : '', effort: hoursIn(c.effort) })
      continue
    }
    const t = tasks[+str(c.task).match(/^T(\d+)$/)?.[1] - 1]
    if (!t) {
      faults.push(`there is no task ${str(c.task).slice(0, 20) || 'without a number'}`)
      continue
    }
    const group = ['done', 'started', 'not_done', 'drop'].includes(c.kind) ? 'status' : ['blocked', 'unblocked'].includes(c.kind) ? 'block' : c.kind
    if (seen.has(`${group}/${t.id}`)) continue
    const change = { kind: c.kind, task: t.id }
    if (c.kind === 'done' && isBuilt(t)) continue
    if (c.kind === 'started' && statusOf(t) !== 'not_started') continue
    if (c.kind === 'not_done' && !isBuilt(t)) continue
    if (c.kind === 'unblocked' && !t.blocked) continue
    if (['blocked', 'not_done'].includes(c.kind)) change.why = str(c.why).slice(0, 300)
    if (c.kind === 'due') {
      if (!isMeant(c.due, words, today) || c.due === t.due) continue
      change.due = c.due
    }
    if (c.kind === 'effort') {
      change.effort = hoursIn(c.effort)
      if (!change.effort || change.effort === +t.effort) continue
    }
    seen.add(`${group}/${t.id}`)
    changes.push(change)
  }
  return { changes, faults }
}

// One line for a change, before and after it is saved. `date` writes a date for people.
export function describe(c, title, date) {
  const when = c.due ? `, due ${date(c.due)}` : ''
  return {
    done: `${title}: ${c.code === false ? 'done' : 'built. It counts as 80% until it is tested'}`,
    started: `${title}: started`,
    not_done: `${title}: not finished${c.why ? `. ${c.why}` : ''}`,
    blocked: `${title}: blocked${c.why ? `. ${c.why}` : ''}`,
    unblocked: `${title}: not blocked any more`,
    drop: `Drop: ${title}`,
    due: `${title}: due ${c.due && date(c.due)}`,
    effort: `${title}: ${c.effort} h of work`,
    add: `New task: ${c.title}${when}${c.effort ? `, ${c.effort} h` : ''}`,
  }[c.kind]
}

const fieldsOf = (c, t, now) =>
  ({
    done: () => ({ ...finishTask(t, now), blocked: false, blockedWhy: '' }),
    started: () => startTask(now),
    not_done: () => correctTask('in_progress', c.why || '', now),
    blocked: () => ({ blocked: true, blockedWhy: c.why || '' }),
    unblocked: () => ({ blocked: false, blockedWhy: '' }),
    drop: () => ({ dropped: now }),
    due: () => ({ due: c.due }),
    effort: () => ({ effort: c.effort }),
  })[c.kind]()

// Everything that saving an update writes, as one list: the update, its tasks and, if the plan
// itself changed, a new version of it. `plan` is the newest version.
export function updateDocs({ changes, tasks, plan, projectId, words, now, time, newId, date }) {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const changed = new Map()
  const added = []
  for (const c of changes) {
    if (c.kind === 'add') {
      const { kind: _, ...t } = c
      added.push({ id: newId(), description: '', after: [], ...t })
    } else if (byId.has(c.task)) changed.set(c.task, { ...(changed.get(c.task) || byId.get(c.task)), ...fieldsOf(c, byId.get(c.task), now) })
  }
  const lines = changes.map((c) => ({ kind: c.kind, text: describe({ ...c, code: byId.get(c.task)?.code }, byId.get(c.task)?.title, date) }))
  const dropped = new Set(changes.filter((c) => c.kind === 'drop').map((c) => c.task))
  const scope = lines.filter((l) => ['add', 'drop'].includes(l.kind)).map((l) => l.text)
  const old = plan?.plan?.tasks || []
  return [
    { c: 'updates', id: newId(), data: { project: projectId, text: words, changes: lines, created: time } },
    ...[...changed.values()].map(({ id, ...data }) => ({ c: 'tasks', id, data })),
    ...added.map(({ id, checklist, ...t }) => ({
      c: 'tasks', id,
      data: { ...t, type: 'project', project: projectId, date: '', status: 'not_started', done: false, moves: 0, source: 'manual', checklist: checklist.map((i) => ({ ...i, found: false })) },
    })),
    ...(scope.length && plan
      ? [{ c: 'plans', id: `${projectId}-${plan.version + 1}`, data: { project: projectId, version: plan.version + 1, text: words, summary: scope, created: now, plan: { ...plan.plan, tasks: [...old.filter((t) => !dropped.has(t.id)), ...added] } } }]
      : []),
  ]
}
