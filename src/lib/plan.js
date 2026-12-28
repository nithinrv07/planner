// Turning an uploaded plan into milestones and tasks. The AI's answer is checked here,
// shown for review, and saved only after approval.
import { addDays, isDate } from './dates.js'
import { deadlineOf, findLoop, hasEffort } from './progress.js'

export const MAX_TEXT = 100000
const MAX_TASKS = 200

const text = { type: 'string' }
export const PLAN_SCHEMA = {
  type: 'object',
  required: ['name', 'goal', 'deadline', 'milestones', 'tasks'],
  properties: {
    name: { ...text, description: 'Short project name' },
    goal: { ...text, description: 'What the project is for, in one or two sentences' },
    deadline: { ...text, description: 'YYYY-MM-DD, or empty if the plan gives none' },
    milestones: {
      type: 'array',
      items: { type: 'object', required: ['id', 'name', 'due'], properties: { id: text, name: text, due: { ...text, description: 'YYYY-MM-DD or empty' } } },
    },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'title', 'description', 'milestone', 'effort', 'due', 'after', 'code', 'checklist'],
        properties: {
          id: text,
          title: text,
          description: text,
          milestone: { ...text, description: 'id of its milestone, or empty' },
          effort: { type: 'number', description: 'Hours written in the plan for this task, or 0' },
          due: { ...text, description: 'YYYY-MM-DD or empty' },
          after: { type: 'array', items: text, description: 'ids of tasks that must be finished first' },
          code: { type: 'boolean', description: 'false for a presentation, report, meeting and so on' },
          checklist: {
            type: 'array',
            items: { type: 'object', required: ['t', 'kind'], properties: { t: text, kind: { type: 'string', enum: ['code', 'test'] } } },
          },
        },
      },
    },
  },
}

const realDate = (s) => isDate(s) && addDays(s, 0) === s
const MONTHS = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'june?', 'july?', 'aug(?:ust)?', 'sept?(?:ember)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?']

// Is this date really written in the text? "20 Jan", "January 20th", "2027-01-20", "20/1" and "18-20 Jan" all count.
export function isWritten(date, source) {
  const [, m, d] = date.split('-').map(Number)
  const day = `0?${d}(?:st|nd|rd|th)?`
  const month = `${MONTHS[m - 1]}\\b`
  const to = '\\s*(?:-|–|—|to|and|&)\\s*'
  return [
    `\\b${date}\\b`,
    `(?<!\\d)${day}(?:${to}\\d{1,2}(?:st|nd|rd|th)?)?(?:\\s+of)?[\\s,-]*${month}`,
    `\\b${month}\\.?[\\s-]*(?:\\d{1,2}(?:st|nd|rd|th)?${to})?${day}(?!\\d)`,
    `(?<![\\d./-])0?${d}[./-]0?${m}(?!\\d)`,
  ].some((re) => new RegExp(re, 'i').test(source))
}

const str = (x) => (typeof x === 'string' ? x.trim() : '')
const isObject = (x) => x && typeof x === 'object' && !Array.isArray(x)

// Checks the AI's answer. Dates and hours that the plan does not contain are emptied, never trusted.
// `errors` lists what makes the answer unusable. `thin` lists code tasks without 3 to 6 checklist items.
export function readPlan(raw, source) {
  const errors = []
  if (!isObject(raw) || !Array.isArray(raw.milestones) || !Array.isArray(raw.tasks)) return { errors: ['the answer is not a plan with milestones and tasks'], thin: [] }
  const date = (x) => (realDate(str(x)) && isWritten(str(x), source) ? str(x) : '')
  const hours = (x) => (typeof x === 'number' && x > 0 && x <= 2000 && new RegExp(`(?<![\\d.])${String(x).replace('.', '\\.')}(?![\\d]|\\.\\d)`).test(source) ? x : '')
  const unique = (items, word) => {
    const ids = items.map((x) => (isObject(x) ? str(x.id) : ''))
    if (ids.some((id) => !id) || new Set(ids).size < ids.length) errors.push(`every ${word} needs its own id`)
    return new Set(ids)
  }
  const milestoneIds = unique(raw.milestones, 'milestone')
  const taskIds = unique(raw.tasks, 'task')
  if (!raw.tasks.length) errors.push('there are no tasks')
  if (raw.tasks.length > MAX_TASKS) errors.push(`there are more than ${MAX_TASKS} tasks`)
  if (errors.length) return { errors, thin: [] }

  const plan = {
    name: str(raw.name).slice(0, 120),
    goal: str(raw.goal),
    deadline: date(raw.deadline),
    milestones: raw.milestones.map((m) => ({ id: str(m.id), name: str(m.name), due: date(m.due) })),
    tasks: raw.tasks.map((t) => {
      const items = Array.isArray(t.checklist) ? t.checklist.filter((i) => isObject(i) && str(i.t)) : []
      return {
        id: str(t.id), title: str(t.title), description: str(t.description), milestone: str(t.milestone), effort: hours(t.effort), due: date(t.due),
        code: t.code !== false, after: Array.isArray(t.after) ? [...new Set(t.after.map(str).filter(Boolean))] : [],
        checklist: items.map((i) => ({ t: str(i.t), kind: i.kind === 'test' ? 'test' : 'code' })),
      }
    }),
  }
  if (plan.milestones.some((m) => !m.name)) errors.push('a milestone has no name')
  for (const t of plan.tasks) {
    if (!t.title) errors.push(`task ${t.id} has no title`)
    if (t.milestone && !milestoneIds.has(t.milestone)) errors.push(`task ${t.id} names a milestone that does not exist`)
    for (const id of t.after) if (!taskIds.has(id)) errors.push(`task ${t.id} waits for a task that does not exist`)
  }
  const loop = findLoop(plan.tasks)
  if (loop) errors.push(`these tasks wait for each other in a circle: ${loop.join(', ')}`)
  const thin = plan.tasks.filter((t) => t.code && (t.checklist.length < 3 || t.checklist.length > 6)).map((t) => t.id)
  return { plan, errors, thin }
}

/* ---------- review ---------- */
export const emptyTask = (id, milestone = '') => ({ id, title: '', description: '', milestone, effort: '', due: '', code: true, after: [], checklist: [] })

// Gives everything a lasting id, so saving twice cannot make copies.
export function toDraft(plan, newId) {
  const own = {}
  for (const kind of ['milestones', 'tasks']) own[kind] = Object.fromEntries(plan[kind].map((x) => [x.id, newId()]))
  return {
    ...plan,
    milestones: plan.milestones.map((m) => ({ ...m, id: own.milestones[m.id] })),
    tasks: plan.tasks.map((t) => ({ ...t, id: own.tasks[t.id], milestone: own.milestones[t.milestone] || '', after: t.after.map((id) => own.tasks[id]) })),
  }
}

export const hasDue = (draft, t) => !!(t.due || draft.milestones.find((m) => m.id === t.milestone)?.due)

// What the review points out, but does not insist on.
export const gaps = (draft) => ({
  deadline: !draft.deadline,
  dates: draft.tasks.filter((t) => !hasDue(draft, t)).length,
  effort: draft.tasks.filter((t) => !hasEffort(t)).length,
  checklist: draft.tasks.filter((t) => t.code && !t.checklist.some((i) => i.t.trim())).length,
})

// What has to be put right before the plan can be saved.
export function problem(draft) {
  if (!draft.name.trim()) return 'Give the project a name.'
  if (!draft.tasks.length) return 'Add at least one task.'
  if (draft.tasks.some((t) => !t.title.trim())) return 'One task has no title. Add a title or remove the task.'
  if (draft.milestones.some((m) => !m.name.trim())) return 'One milestone has no name. Add a name or remove it.'
  const loop = findLoop(draft.tasks)
  if (loop) return `These tasks wait for each other: ${loop.map((id) => draft.tasks.find((t) => t.id === id).title).join(', ')}. Remove one of the waits.`
  return ''
}

// Moves the project's deadline, or adds one, so the calendar and alerts follow it.
export function withDeadline(dates = [], deadline) {
  const now = deadlineOf({ dates })
  if (!deadline || deadline === now) return dates
  const i = dates.findIndex((d) => now && d.date === now && /deadline|subm/i.test(d.label || ''))
  return i < 0 ? [...dates.filter((d) => isDate(d.date)), { label: 'Deadline', date: deadline }] : dates.map((d, j) => (j === i ? { ...d, date: deadline } : d))
}

// Everything that approving the plan saves, as one list: the project, version 1 and the tasks.
export function planDocs({ draft, source, project, projectId, now }) {
  const { kind, ...plan } = draft
  const milestones = plan.milestones.map((m) => ({ ...m, name: m.name.trim() }))
  const tasks = plan.tasks.map((t) => ({
    ...t, title: t.title.trim(), effort: hasEffort(t) ? +t.effort : '',
    checklist: t.code ? t.checklist.filter((i) => i.t.trim()).map((i) => ({ t: i.t.trim(), kind: i.kind })) : [],
  }))
  const base = project || { kind: kind || 'personal', status: 'active', tags: [], checklist: [], notes: '', link: '' }
  return [
    { c: 'projects', id: projectId, data: { ...base, name: plan.name.trim(), goal: plan.goal.trim(), milestones, dates: withDeadline(base.dates, plan.deadline), updated: now } },
    { c: 'plans', id: `${projectId}-1`, data: { project: projectId, version: 1, text: source, plan: { ...plan, milestones, tasks }, created: now } },
    ...tasks.map(({ id, checklist, ...t }) => ({
      c: 'tasks', id,
      data: { ...t, type: 'project', project: projectId, date: '', status: 'not_started', done: false, moves: 0, source: 'plan', checklist: checklist.map((i) => ({ ...i, found: false })) },
    })),
  ]
}

// Every version of a project's plan, the original first. The page works from the newest one.
export const plansOf = (data, projectId) =>
  Object.entries(data.plans || {}).map(([id, p]) => ({ ...p, id })).filter((p) => p.project === projectId).sort((a, b) => a.version - b.version)
export const planOf = (data, projectId) => plansOf(data, projectId).at(-1)
