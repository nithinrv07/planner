import { useEffect, useState } from 'react'
import { checksOf, openProblems, proofLink } from '../lib/check.js'
import { statusesFor } from '../lib/constants.js'
import { daysBetween, fmt, isDate, relative } from '../lib/dates.js'
import { HEALTH, STATUS, confirmTask, doNext, dueOf, hasEffort, hours, projectNumbers, projectTasks, startTask, statusOf, taskProgress, unconfirmTask, waitsFor, effortOf } from '../lib/progress.js'
import { useStore } from '../lib/store.jsx'
import { CheckPanel } from './CheckPanel.jsx'
import { useDialog } from './ItemDialog.jsx'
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

function Task({ task: t, project, tasks, open, setOpen }) {
  const { now, patch, notify } = useStore()
  const [busy, setBusy] = useState(false)
  const status = statusOf(t)
  const code = t.code !== false
  const due = dueOf(project, t)
  const waits = waitsFor(t, tasks)
  const items = t.checklist || []
  async function change(fields, text) {
    const before = Object.fromEntries(Object.keys(fields).map((k) => [k, t[k] ?? '']))
    setBusy(true)
    const ok = await patch('tasks', t.id, fields)
    setBusy(false)
    if (ok) notify(text, () => patch('tasks', t.id, { ...before, status }))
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
        </span>
      </summary>
      {open && (
        <div className="grid justify-items-start gap-3 pt-1 pb-4 wrap-anywhere">
          {t.description && <p className="whitespace-pre-wrap">{t.description}</p>}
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
            {!code && status === 'not_started' && <Button disabled={busy} onClick={() => change(startTask(), 'Marked as started')}>I started this</Button>}
          </div>
        </div>
      )}
    </details>
  )
}

export function ProjectPage({ project, plan }) {
  const { data, now } = useStore()
  const { edit } = useDialog()
  const [open, setOpen] = useState({})
  const [target, setTarget] = useState(null)
  const tasks = projectTasks(data, project.id)
  const n = projectNumbers(project, tasks, now)
  const next = doNext(tasks, now)
  const problems = openProblems(checksOf(data, project.id).find((c) => c.state === 'done'), tasks)
  const known = new Set(n.milestones.map((m) => m.id))
  const groups = [
    ...n.milestones.map((m) => ({ ...m, tasks: tasks.filter((t) => t.milestone === m.id) })),
    { id: '', name: known.size ? 'No milestone' : 'All tasks', tasks: tasks.filter((t) => !known.has(t.milestone)) },
  ].filter((g) => g.tasks.length)
  // Wait until the task is open before moving to it
  useEffect(() => {
    if (!target) return
    const el = document.getElementById(`task-${target.id}`)
    el?.scrollIntoView({ block: 'start' })
    el?.querySelector('summary').focus({ preventScroll: true })
  }, [target])
  const show = (id) => {
    setOpen((o) => ({ ...o, [id]: true }))
    setTarget({ id })
  }

  return (
    <div className="grid gap-9">
      <section aria-label="Progress" className="grid gap-3 rounded-3xl bg-soft p-5">
        <Progress numbers={n} big />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>{n.deadline ? <><strong className="font-semibold">Due {fmt(n.deadline)}</strong> <span className="text-mute">{relative(daysBetween(now, n.deadline))}</span></> : 'No deadline. Add one to be warned when you fall behind.'}</p>
          {!n.deadline && <Button look="card" onClick={() => edit('project', project.id)}>Add a deadline</Button>}
        </div>
        <CheckPanel project={project} />
      </section>
      {problems.length > 0 && (
        <section>
          <Heading title="Problems and questions" />
          <List>
            {problems.map((p) => (
              <Item key={p.task + p.kind}>
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <p className="font-semibold">{p.kind === 'missing' ? `You marked "${p.title}" as done, but some of it is not in the code. Is it on another branch?` : `"${p.title}" was moved back. This was in the code before and is gone now.`}</p>
                  <p className="text-sm text-mute">{p.items.join(', ')}</p>
                </div>
                <Button onClick={() => show(p.task)} aria-label={`Open ${p.title}`}>Open</Button>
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
                <Item key={task.id}>
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <p className="font-semibold">{step}</p>
                    <p className="text-sm text-mute">{step !== task.title && `${task.title}, `}{hours(effortOf(task) * (1 - taskProgress(task)))} left{!hasEffort(task) && ', estimated'}</p>
                  </div>
                  <Button onClick={() => show(task.id)} aria-label={`Open ${task.title}`}>Open</Button>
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
                <li key={m.id} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 font-semibold wrap-anywhere">{m.name}</span>
                    <span className="shrink-0 text-sm">{isDate(m.due) && <span className="text-mute">Due {fmt(m.due)}, </span>}{m.percent}%</span>
                  </div>
                  <Bar percent={m.percent} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <section className="grid gap-7">
        <h2>Tasks</h2>
        {groups.map((g) => (
          <div key={g.id}>
            <h3 className="mb-2 text-lg wrap-anywhere">{g.name}</h3>
            <List>
              {g.tasks.map((t) => (
                <Item key={t.id} className="py-1!">
                  <Task task={t} project={project} tasks={tasks} open={!!open[t.id]} setOpen={(id, v) => setOpen((o) => (!!o[id] === v ? o : { ...o, [id]: v }))} />
                </Item>
              ))}
            </List>
          </div>
        ))}
      </section>
      <section>
        <h2 className="mb-2">Plan</h2>
        {project.goal && <p className="wrap-anywhere">{project.goal}</p>}
        {plan.text && (
          <details>
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">Original plan</summary>
            <p className="whitespace-pre-wrap wrap-anywhere">{plan.text}</p>
          </details>
        )}
      </section>
    </div>
  )
}
