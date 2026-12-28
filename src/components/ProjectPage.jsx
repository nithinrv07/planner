import { useEffect, useState } from 'react'
import { clashNotes, clashes, events, isActive, list } from '../lib/calc.js'
import { checksOf, proofLink, questions } from '../lib/check.js'
import { statusesFor } from '../lib/constants.js'
import { daysBetween, fmt, isDate, relative } from '../lib/dates.js'
import { plansOf } from '../lib/plan.js'
import { HEALTH, LEAVE_TODAY, finishAll, openIn, STATUS, confirmTask, correctTask, doNext, dueOf, hasEffort, hours, inToday, isTicked, planFor, projectNumbers, projectTasks, startTask, statusOf, taskProgress, unconfirmTask, undoOf, waitsFor, effortOf } from '../lib/progress.js'
import { newId, useStore } from '../lib/store.jsx'
import { updateDocs } from '../lib/update.js'
import { CheckPanel } from './CheckPanel.jsx'
import { useDialog } from './ItemDialog.jsx'
import { PlanTab, ProgressTab, UpdatesTab } from './ProjectTabs.jsx'
import { Bar, Button, Heading, Item, List, Options, Tag } from './ui.jsx'

const TONES = { on_track: 'proj', at_risk: 'daily', behind: 'trip' }

export function ProjectActions({ p, look }) {
  const { edit, setProjectStatus } = useDialog()
  return (
    <div className="flex max-w-100 gap-2">
      <select className="field flex-1" aria-label={`Status of ${p.name}`} value={p.status} onChange={(e) => setProjectStatus(p.id, e.target.value)}>
        <Options of={statusesFor(p.kind)} />
      </select>
      <Button look={look} onClick={() => edit('project', p.id)} aria-label={`Edit ${p.name}`}>Edit</Button>
    </div>
  )
}

// Percent, health, bar and hours left. Also on the cards of the projects list.
export function Progress({ numbers: n, big }) {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className={`font-head ${big ? 'text-[34px] leading-tight' : 'text-xl'}`}>{n.percent}% done</strong>
        {n.health && <Tag tone={TONES[n.health]}>{HEALTH[n.health]}</Tag>}
      </div>
      <Bar percent={n.percent} />
      <p className="text-sm text-mute">{hours(n.left)} of work left{n.estimated && ', partly estimated'}</p>
    </div>
  )
}

// Your word against the check's. A status that you set here is never overwritten by a check.
function Correct({ task: t, plan, tasks, change, close }) {
  const { now, saveMany, notify } = useStore()
  const code = t.code !== false
  const [f, setF] = useState({ status: statusOf(t), why: t.overrideWhy || '', effort: hasEffort(t) ? t.effort : '', due: t.due || '', blocked: !!t.blocked, blockedWhy: t.blockedWhy || '' })
  const [busy, setBusy] = useState(false)
  const set = (fields) => setF((o) => ({ ...o, ...fields }))
  const statuses = Object.fromEntries(Object.entries(STATUS).filter(([k]) => code || k !== 'code_complete'))
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    const corrected = f.status !== statusOf(t) || (t.override && f.why !== (t.overrideWhy || ''))
    const ok = await change({
      ...(corrected && correctTask(f.status, f.why.trim(), now)),
      effort: +f.effort > 0 ? +f.effort : '', due: f.due, blocked: f.blocked, blockedWhy: f.blocked ? f.blockedWhy.trim() : '',
    }, 'Corrected')
    setBusy(false)
    if (ok) close()
  }
  async function drop() {
    if (!confirm(`Drop "${t.title}"? It leaves all totals, and the plan gets a new version. This cannot be undone.`)) return
    setBusy(true)
    const words = `Dropped "${t.title}"`
    if (await saveMany(updateDocs({ changes: [{ kind: 'drop', task: t.id }], tasks, plan, projectId: t.project, words, now, time: new Date().toISOString(), newId, date: fmt }))) notify('Task dropped')
    else setBusy(false)
  }
  const label = 'grid content-start gap-1 text-sm'
  return (
    <form onSubmit={submit} className="grid w-full gap-3 rounded-2xl bg-soft p-4 sm:grid-cols-2">
      <label className={label}>Status<select className="field text-base" value={f.status} onChange={(e) => set({ status: e.target.value })}><Options of={statuses} /></select></label>
      <label className={label}>Why (you can leave this empty)<input className="field text-base" value={f.why} onChange={(e) => set({ why: e.target.value })} /></label>
      <label className={label}>Hours of work<input type="number" inputMode="decimal" min="0" step="any" className="field text-base" value={f.effort} onChange={(e) => set({ effort: e.target.value })} /></label>
      <label className={label}>Due<input type="date" className="field text-base" value={f.due} onChange={(e) => set({ due: e.target.value })} /></label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" className="size-5.5 accent-ink" checked={f.blocked} onChange={() => set({ blocked: !f.blocked })} />This task is blocked</label>
      {f.blocked && <label className={label}>What blocks it<input className="field text-base" value={f.blockedWhy} onChange={(e) => set({ blockedWhy: e.target.value })} /></label>}
      {code && <p className="text-sm text-mute sm:col-span-2">A later check never changes a status you set here. It can only ask about it.</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" look="dark" disabled={busy}>Save correction</Button>
        <Button look="card" disabled={busy} onClick={close}>Cancel</Button>
        <Button look="card" disabled={busy} onClick={drop}>Drop this task</Button>
      </div>
    </form>
  )
}

// Puts the task itself in Today. There is no copy, so its status is the same in both places.
function TodayButton({ task: t, project }) {
  const { now, patch, notify } = useStore()
  const [busy, setBusy] = useState(false)
  if (statusOf(t) === 'verified' || !isActive(project)) return null
  const on = inToday(t, now)
  async function toggle() {
    const fields = on ? LEAVE_TODAY : planFor(t, now)
    setBusy(true)
    if (await patch('tasks', t.id, fields)) notify(on ? 'Off Today' : 'Added to Today', () => patch('tasks', t.id, undoOf(t, fields)))
    setBusy(false)
  }
  return <Button look={on ? 'dark' : 'soft'} disabled={busy} aria-pressed={on} aria-label={`${on ? 'In Today' : '+ Today'}: ${t.title}`} onClick={toggle}>{on ? 'In Today' : '+ Today'}</Button>
}

// Finishes all open tasks of a milestone in one go. They are saved together, or not at all.
function MilestoneDone({ milestone: m, tasks }) {
  const { now, saveMany, notify } = useStore()
  const [busy, setBusy] = useState(false)
  const open = openIn(tasks, m.id)
  if (!open.length) return null
  async function finish() {
    setBusy(true)
    const before = open.map(({ id, ...data }) => ({ c: 'tasks', id, data }))
    if (await saveMany(finishAll(open, now))) notify(`${open.length} task${open.length === 1 ? '' : 's'} marked as done`, () => saveMany(before))
    setBusy(false)
  }
  return <Button disabled={busy} aria-label={`Done: ${m.name}`} onClick={finish}>Done</Button>
}

function Task({ task: t, project, tasks, plan, open, setOpen }) {
  const { now, patch, notify } = useStore()
  const [busy, setBusy] = useState(false)
  const [correcting, setCorrecting] = useState(false)
  const status = statusOf(t)
  const code = t.code !== false
  const due = dueOf(project, t)
  const waits = waitsFor(t, tasks)
  const items = t.checklist || []
  async function change(fields, text) {
    setBusy(true)
    const ok = await patch('tasks', t.id, fields)
    setBusy(false)
    if (ok) notify(text, () => patch('tasks', t.id, undoOf(t, fields)))
    return ok
  }
  return (
    <details id={`task-${t.id}`} className="w-full scroll-mt-20" open={open} onToggle={(e) => setOpen(t.id, e.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer py-2">
        <span className="font-semibold wrap-anywhere">{t.title}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-sm text-mute">
          <span>{STATUS[status]}, {Math.round(taskProgress(t) * 100)}%</span>
          <span>{hours(effortOf(t))}{!hasEffort(t) && ', estimated'}</span>
          {due && <span>Due {fmt(due)}</span>}
          {due && due < now && status !== 'verified' && <Tag tone="trip">Overdue</Tag>}
          {t.blocked && <Tag tone="daily">Blocked</Tag>}
          {t.date > now && !isTicked(t) && <span>Planned for {fmt(t.date)}</span>}
        </span>
      </summary>
      {open && (
        <div className="grid justify-items-start gap-3 pt-1 pb-4 wrap-anywhere">
          {t.description && <p className="whitespace-pre-wrap">{t.description}</p>}
          {t.override && <p><strong className="font-semibold">You corrected this on {fmt(t.override)}.</strong> {t.overrideWhy}</p>}
          {t.blocked && t.blockedWhy && <p><strong className="font-semibold">Blocked:</strong> {t.blockedWhy}</p>}
          {waits.length > 0 && <p><strong className="font-semibold">Waits for:</strong> {waits.map((o) => o.title).join(', ')}</p>}
          {items.length > 0 && (
            <div className="w-full">
              <h3 className="text-base">Checklist</h3>
              <ul>
                {items.map((i, n) => (
                  <li key={n} className="py-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">{i.t}</span>
                      <span className="shrink-0 text-sm text-mute">{i.kind === 'test' ? 'Test, ' : ''}{i.found ? 'found' : 'not found yet'}</span>
                    </div>
                    {i.note && <p className="text-sm text-mute">{i.note}</p>}
                    {i.found && i.path && project.repo && <a className="inline-block py-2 text-sm underline" href={proofLink(project.repo, i)} target="_blank" rel="noopener">{i.path}{i.line ? `, line ${i.line}` : ''}</a>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {status === 'verified' ? (
              <Button disabled={busy} onClick={() => change(unconfirmTask(t), 'Marked as not finished')}>It is not finished</Button>
            ) : (
              <Button look="dark" disabled={busy} onClick={() => change(confirmTask(now), 'Marked as done')}>{code ? 'I tested it, it works' : 'Mark as done'}</Button>
            )}
            {!code && status === 'not_started' && <Button disabled={busy} onClick={() => change(startTask(now), 'Marked as started')}>I started this</Button>}
            <TodayButton task={t} project={project} />
            {!correcting && <Button disabled={busy} onClick={() => setCorrecting(true)}>Correct this</Button>}
            {code && t.override && !correcting && <Button disabled={busy} onClick={() => change(unconfirmTask(t), 'The next check decides')}>Let checks decide again</Button>}
          </div>
          {correcting && <Correct task={t} tasks={tasks} plan={plan} change={change} close={() => setCorrecting(false)} />}
        </div>
      )}
    </details>
  )
}

const TABS = { tasks: 'Tasks', progress: 'Progress', updates: 'Updates', plan: 'Plan' }

export function ProjectPage({ project, plan, taskId }) {
  const { data, now, patch, notify } = useStore()
  const { edit } = useDialog()
  const [open, setOpen] = useState(taskId ? { [taskId]: true } : {})
  const [target, setTarget] = useState(taskId ? { id: taskId } : null)
  const [tab, setTab] = useState('tasks')
  const [news, setNews] = useState(0)
  const [draft, setDraft] = useState({ words: '', changes: null, picked: [] })
  const tasks = projectTasks(data, project.id)
  const n = projectNumbers(project, tasks, now)
  const next = doNext(tasks, now)
  const checks = checksOf(data, project.id)
  const updates = list(data.updates).filter((u) => u.project === project.id)
  const plans = plansOf(data, project.id)
  const tight = clashNotes(clashes(events(data, now), now), (e) => e.kind === 'project' && e.id === project.id && e.date === n.deadline)
  const asks = questions({ project, tasks, check: checks.find((c) => c.state === 'done'), updates, plans, now, news, finished: n.percent === 100 })
  const known = new Set(n.milestones.map((m) => m.id))
  const groups = [
    ...n.milestones.map((m) => ({ ...m, tasks: tasks.filter((t) => t.milestone === m.id) })),
    { id: '', name: known.size ? 'No milestone' : 'All tasks', tasks: tasks.filter((t) => !known.has(t.milestone)) },
  ].filter((g) => g.tasks.length)
  // Wait until the task, or the tab, is open before moving to it
  useEffect(() => {
    if (!target) return
    const el = document.getElementById(target.id ? `task-${target.id}` : 'project-tabs')
    el?.scrollIntoView({ block: 'start' })
    el?.querySelector(target.id ? 'summary' : 'textarea')?.focus({ preventScroll: true })
  }, [target])
  const show = (id) => {
    setTab('tasks')
    setOpen((o) => ({ ...o, [id]: true }))
    setTarget({ id })
  }
  const write = () => {
    setTab('updates')
    setTarget({})
  }
  // The answer "It is fine" is remembered, so the same thing is not asked again.
  async function settle(q) {
    const [c, id, key, more] = q.kind === 'extra' ? ['projects', project.id, 'known', q.files] : ['tasks', q.task, 'okay', q.items]
    const old = data[c][id]?.[key] || []
    if (await patch(c, id, { [key]: [...new Set([...old, ...more])] })) notify('It will not ask that again', () => patch(c, id, { [key]: old }))
  }

  return (
    <div className="grid gap-9">
      <section aria-label="Progress" className="grid gap-3 rounded-3xl bg-soft p-5">
        <Progress numbers={n} big />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>{n.deadline ? <><strong className="font-semibold">Due {fmt(n.deadline)}</strong> <span className="text-mute">{relative(daysBetween(now, n.deadline))}</span></> : 'No deadline. Add one to be warned when you fall behind.'}</p>
          {!n.deadline && <Button look="card" onClick={() => edit('project', project.id)}>Add a deadline</Button>}
        </div>
        {tight.length > 0 && <ul className="grid gap-1.5">{tight.map((x) => <li key={x} className="wrap-anywhere"><Tag tone="hack">Clash</Tag> {x}</li>)}</ul>}
        <CheckPanel project={project} news={news} setNews={setNews} />
      </section>
      {asks.length > 0 && (
        <section>
          <Heading title="Problems and questions" />
          <List>
            {asks.map((q) => (
              <Item key={q.key} className="flex-wrap">
                <div className="min-w-55 flex-1 wrap-anywhere">
                  <p className="font-semibold">{q.text}</p>
                  {q.note && <p className="text-sm text-mute">{q.note}</p>}
                </div>
                <div className="flex gap-2">
                  {['missing', 'found', 'extra'].includes(q.kind) && <Button onClick={() => settle(q)} aria-label={`It is fine: ${q.title || q.name}`}>It is fine</Button>}
                  {q.task && <Button onClick={() => show(q.task)} aria-label={`Open ${q.title}`}>Open</Button>}
                  {q.kind === 'quiet' && <Button onClick={write}>Write an update</Button>}
                </div>
              </Item>
            ))}
          </List>
        </section>
      )}
      <div className="grid items-start gap-9 lg:grid-cols-2">
        <section>
          <Heading title="Do next" />
          {next.length ? (
            <List>
              {next.map(({ task, step }) => (
                <Item key={task.id} className="flex-wrap">
                  <div className="min-w-55 flex-1 wrap-anywhere">
                    <p className="font-semibold">{step}</p>
                    <p className="text-sm text-mute">{step !== task.title && `${task.title}, `}{hours(effortOf(task) * (1 - taskProgress(task)))} left{!hasEffort(task) && ', estimated'}</p>
                  </div>
                  <div className="flex gap-2">
                    <TodayButton task={task} project={project} />
                    <Button onClick={() => show(task.id)} aria-label={`Open ${task.title}`}>Open</Button>
                  </div>
                </Item>
              ))}
            </List>
          ) : (
            <p className="text-mute">{!tasks.length ? 'This project has no tasks.' : n.percent === 100 ? 'Everything is done.' : 'Every open task is blocked or waits for a blocked one.'}</p>
          )}
        </section>
        {n.milestones.length > 0 && (
          <section>
            <Heading title="Milestones" />
            <ul className="grid gap-3.5">
              {n.milestones.map((m) => (
                <li key={m.id} className="flex items-center gap-3">
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 font-semibold wrap-anywhere">{m.name}</span>
                      <span className="shrink-0 text-sm">{isDate(m.due) && <span className="text-mute">Due {fmt(m.due)}, </span>}{m.percent}%</span>
                    </div>
                    <Bar percent={m.percent} />
                  </div>
                  <MilestoneDone milestone={m} tasks={tasks} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <div id="project-tabs" className="grid scroll-mt-4 gap-6">
        <div className="grid grid-cols-4 gap-1 rounded-full bg-soft p-1 sm:w-110" role="group" aria-label="Parts of the project">
          {Object.entries(TABS).map(([k, t]) => (
            <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)} className="min-h-11 rounded-full font-semibold aria-pressed:bg-ink aria-pressed:text-bg">{t}</button>
          ))}
        </div>
        {tab === 'tasks' && (
          <section className="grid gap-7" aria-label="Tasks">
            {groups.map((g) => (
              <div key={g.id}>
                <h3 className="mb-2 text-lg wrap-anywhere">{g.name}</h3>
                <List>
                  {g.tasks.map((t) => (
                    <Item key={t.id} className="py-1!">
                      <Task task={t} project={project} tasks={tasks} plan={plan} open={!!open[t.id]} setOpen={(id, v) => setOpen((o) => (!!o[id] === v ? o : { ...o, [id]: v }))} />
                    </Item>
                  ))}
                </List>
              </div>
            ))}
            {!groups.length && <p className="text-mute">No tasks. Write an update to add some.</p>}
          </section>
        )}
        {tab === 'progress' && <ProgressTab checks={checks} />}
        {tab === 'updates' && <UpdatesTab project={project} tasks={tasks} allTasks={list(data.tasks)} plan={plan} checks={checks} updates={updates} draft={draft} setDraft={setDraft} />}
        {tab === 'plan' && <PlanTab project={project} plans={plans} />}
      </div>
    </div>
  )
}
