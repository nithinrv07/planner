import { useEffect, useRef, useState } from 'react'
import { Button, Empty, Heading, Item, List, Options, Tag } from '../components/ui.jsx'
import { supabase } from '../lib/backend.js'
import { KINDS } from '../lib/constants.js'
import { fmt, isDate } from '../lib/dates.js'
import { MAX_TEXT, emptyTask, gaps, hasDue, planDocs, planOf, problem, toDraft } from '../lib/plan.js'
import { GUESS, deadlineOf, hasEffort, projectTasks, taskProgress } from '../lib/progress.js'
import { newId, useStore } from '../lib/store.jsx'

const ERRORS = {
  signed_out: 'You are signed out. Sign in again, then press "Read my plan".',
  empty: 'That is too short to be a plan. Paste the whole plan.',
  too_long: 'That plan is too long. Paste a shorter version.',
  no_key: 'The AI key is missing or not accepted. Check AI_API_KEY in Vercel.',
  limit: "Google's free limit is used up for now. Try again in a while.",
  invalid: 'The AI could not turn this into tasks. Try again, or add the tasks yourself.',
  unavailable: 'The AI did not answer. Try again in a minute.',
}

async function readWithAi(text) {
  const { data } = await supabase.auth.getSession()
  const r = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify({ text }),
  })
  const body = await r.json().catch(() => ({}))
  if (!r.ok || !body.plan) throw new Error(body.error || 'unavailable')
  return body.plan
}

// The text and the corrections are kept on this device until the plan is approved.
function useDraft(id) {
  const key = `planner:plan:${id || 'new'}`
  const [state, setState] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) || { text: '', draft: null, projectId: id || newId() }
    } catch {
      return { text: '', draft: null, projectId: id || newId() }
    }
  })
  const over = useRef(false)
  useEffect(() => {
    if (over.current) return
    try {
      localStorage.setItem(key, JSON.stringify(state))
    } catch {
      // Storage is full or blocked. The page still works, it only forgets when closed.
    }
  }, [key, state])
  const update = (fields) => setState((s) => ({ ...s, ...(typeof fields === 'function' ? fields(s) : fields) }))
  const clear = () => {
    over.current = true
    localStorage.removeItem(key)
  }
  return [state, update, clear]
}

function Upload({ state, update, start }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const file = useRef(null)
  const { text } = state
  async function pick(e) {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    if (f.size > MAX_TEXT * 4) return setError(ERRORS.too_long)
    setError('')
    update({ text: await f.text() })
  }
  async function read(e) {
    e.preventDefault()
    if (text.length > MAX_TEXT) return setError(ERRORS.too_long)
    setBusy(true)
    setError('')
    try {
      const plan = await readWithAi(text)
      start(plan)
    } catch (err) {
      setError(ERRORS[err.message] || ERRORS.unavailable)
      setBusy(false)
    }
  }
  return (
    <form onSubmit={read} className="grid max-w-[720px] justify-items-start gap-3.5">
      <label className="grid w-full gap-1 font-semibold">
        Paste your plan
        <textarea rows="12" className="field font-normal" value={text} disabled={busy} onChange={(e) => update({ text: e.target.value })} />
      </label>
      <Button onClick={() => file.current.click()} disabled={busy}>Choose a text or Markdown file</Button>
      <input ref={file} type="file" accept=".md,.markdown,.txt,text/plain,text/markdown" hidden onChange={pick} aria-label="Plan file" />
      {supabase ? (
        <p className="text-mute">Your plan is sent to Google Gemini's free service. Google may use it to improve its products, and its staff may read it. Leave out anything private.</p>
      ) : (
        <p className="text-mute">Sign in to have your plan read for you. Without that, add the tasks yourself.</p>
      )}
      <p role="alert" className="font-semibold">{error}</p>
      <div className="flex flex-wrap gap-2">
        {supabase && <Button type="submit" look="dark" disabled={busy || text.trim().length < 20}>{busy ? 'Reading your plan' : 'Read my plan'}</Button>}
        <Button disabled={busy} onClick={() => start({ name: '', goal: '', deadline: '', milestones: [], tasks: [] })}>Add the tasks myself</Button>
      </div>
      <p role="status" className="text-mute">{busy && 'This can take a minute or two. Keep this page open.'}</p>
    </form>
  )
}

const Missing = ({ children }) => <Tag tone="daily">{children}</Tag>
const Field = ({ label, note, className = '', children }) => (
  <label className={`grid content-start gap-1 text-sm ${className}`}>
    <span className="flex flex-wrap items-center gap-2">{label} {note && <Missing>{note}</Missing>}</span>
    {children}
  </label>
)

function TaskEditor({ task: t, draft, change, remove }) {
  const set = (fields) => change({ ...t, ...fields })
  const item = (i, fields) => set({ checklist: t.checklist.map((x, j) => (j === i ? { ...x, ...fields } : x)) })
  const others = draft.tasks.filter((o) => o.id !== t.id && !t.after.includes(o.id) && o.title.trim())
  const input = 'field text-base'
  const [open, setOpen] = useState(!t.title)
  return (
    <details className="w-full" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="min-h-11 py-2">
        <span className="font-semibold wrap-anywhere">{t.title || 'New task'}</span>{' '}
        <span className="text-sm text-mute">{hasEffort(t) ? `${+t.effort} h` : `${GUESS} h, estimated`}{isDate(t.due) && `, by ${fmt(t.due)}`}</span>{' '}
        {!hasDue(draft, t) && <Missing>No date</Missing>}
      </summary>
      {open && <div className="grid gap-3 pb-4 sm:grid-cols-2">
        <Field label="Task" className="sm:col-span-2"><input className={input} value={t.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Details" className="sm:col-span-2"><textarea rows="2" className={input} value={t.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <Field label="Milestone">
          <select className={input} value={t.milestone} onChange={(e) => set({ milestone: e.target.value })}>
            <option value="">None</option>
            {draft.milestones.map((m) => <option key={m.id} value={m.id}>{m.name || 'New milestone'}</option>)}
          </select>
        </Field>
        <Field label="Due" note={!hasDue(draft, t) && 'Missing'}><input type="date" className={input} value={t.due} onChange={(e) => set({ due: e.target.value })} /></Field>
        <Field label="Hours of work" note={!hasEffort(t) && `Estimated as ${GUESS}`}>
          <input type="number" inputMode="decimal" min="0" step="any" className={input} value={t.effort} onChange={(e) => set({ effort: e.target.value })} />
        </Field>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 self-end">
          <input type="checkbox" className="size-5.5 accent-ink" checked={t.code} onChange={() => set({ code: !t.code })} />
          This is work in the code
        </label>
        <div className="grid gap-1.5 sm:col-span-2">
          <Field label="Has to wait for">
            <select className={input} value="" onChange={(e) => set({ after: [...t.after, e.target.value] })}>
              <option value="">{others.length ? 'Choose a task' : 'No other tasks'}</option>
              {others.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          </Field>
          {t.after.map((id) => {
            const name = draft.tasks.find((o) => o.id === id)?.title
            return (
              <p key={id} className="flex items-center justify-between gap-2">
                <span className="wrap-anywhere">{name}</span>
                <button type="button" className="min-h-11 px-2 text-sm underline" aria-label={`Do not wait for ${name}`} onClick={() => set({ after: t.after.filter((x) => x !== id) })}>Remove</button>
              </p>
            )
          })}
        </div>
        {t.code && (
          <fieldset className="grid gap-2 sm:col-span-2">
            <legend className="mb-1 text-sm">Checklist, what the code must have</legend>
            {t.checklist.map((x, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <input className={`${input} max-sm:w-full`} aria-label={`Checklist item ${i + 1}`} value={x.t} onChange={(e) => item(i, { t: e.target.value })} />
                <select className={`${input} w-auto! flex-1 sm:flex-none`} aria-label={`Kind of item ${i + 1}`} value={x.kind} onChange={(e) => item(i, { kind: e.target.value })}>
                  <option value="code">Code</option>
                  <option value="test">Test</option>
                </select>
                <button type="button" className="min-h-11 px-2 text-sm underline" aria-label={`Remove checklist item ${i + 1}`} onClick={() => set({ checklist: t.checklist.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
            <Button className="justify-self-start" onClick={() => set({ checklist: [...t.checklist, { t: '', kind: 'code' }] })}>Add checklist item</Button>
          </fieldset>
        )}
        <Button className="justify-self-start sm:col-span-2" onClick={remove}>Remove this task</Button>
      </div>}
    </details>
  )
}

function Review({ state, update, project, back, done, busy, setBusy }) {
  const { now, saveMany, notify } = useStore()
  const [error, setError] = useState('')
  const { draft, text, projectId } = state
  const set = (fields) => update((s) => ({ draft: { ...s.draft, ...(typeof fields === 'function' ? fields(s.draft) : fields) } }))
  const missing = gaps(draft)
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
  const notes = [
    missing.deadline && 'No deadline. Add one if there is one.',
    missing.dates > 0 && `${plural(missing.dates, 'task has', 'tasks have')} no date`,
    missing.effort > 0 && `${plural(missing.effort, 'task has', 'tasks have')} no hours, so ${GUESS} is used`,
    missing.checklist > 0 && `${plural(missing.checklist, 'code task has', 'code tasks have')} no checklist`,
  ].filter(Boolean)
  const milestone = (id, fields) => set((d) => ({ milestones: d.milestones.map((m) => (m.id === id ? { ...m, ...fields } : m)) }))
  const removeMilestone = (id) =>
    set((d) => ({ milestones: d.milestones.filter((m) => m.id !== id), tasks: d.tasks.map((t) => (t.milestone === id ? { ...t, milestone: '' } : t)) }))
  const removeTask = (id) => {
    const before = draft.tasks
    set((d) => ({ tasks: d.tasks.filter((t) => t.id !== id).map((t) => ({ ...t, after: t.after.filter((x) => x !== id) })) }))
    notify('Task removed', () => set({ tasks: before }))
  }
  const input = 'field text-base'

  async function approve() {
    const wrong = problem(draft)
    setError(wrong)
    if (wrong) return
    setBusy(true)
    const { id: _, ...base } = project || {}
    const ok = await saveMany(planDocs({ draft, source: text, project: project && base, projectId, now }))
    if (ok) done(projectId)
    else setError('Nothing was saved. Your plan is still here, so you can try again.')
    setBusy(false)
  }

  const groups = [...draft.milestones, { id: '', name: draft.milestones.length ? 'No milestone' : 'Tasks' }]
  return (
    <div className="grid gap-8">
      <p className="text-mute">Check everything and correct what is wrong. Nothing is saved until you approve it.</p>
      {notes.length > 0 && (
        <ul className="grid gap-1 rounded-3xl bg-soft px-5 py-4" aria-label="Things to look at">
          {notes.map((n) => <li key={n} className="font-semibold">{n}</li>)}
        </ul>
      )}
      <section className="grid gap-3 sm:grid-cols-2">
        <h2 className="sm:col-span-2">Project</h2>
        <Field label="Name"><input className={input} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Deadline" note={missing.deadline && 'Missing'}><input type="date" className={input} value={draft.deadline} onChange={(e) => set({ deadline: e.target.value })} /></Field>
        <Field label="Goal" className="sm:col-span-2"><textarea rows="2" className={input} value={draft.goal} onChange={(e) => set({ goal: e.target.value })} /></Field>
        {!project && <Field label="Kind"><select className={input} value={draft.kind || 'personal'} onChange={(e) => set({ kind: e.target.value })}><Options of={KINDS} /></select></Field>}
      </section>
      <section>
        <Heading title="Milestones"><Button onClick={() => set((d) => ({ milestones: [...d.milestones, { id: newId(), name: '', due: '' }] }))}>Add milestone</Button></Heading>
        <div className="grid gap-3">
          {draft.milestones.map((m, i) => (
            <div key={m.id} className="flex flex-wrap items-end gap-2">
              <Field label={`Milestone ${i + 1}`} className="min-w-50 flex-1"><input className={input} value={m.name} onChange={(e) => milestone(m.id, { name: e.target.value })} /></Field>
              <Field label="Due" note={!m.due && 'Missing'}><input type="date" className={input} value={m.due} onChange={(e) => milestone(m.id, { due: e.target.value })} /></Field>
              <button type="button" className="min-h-11 px-2 text-sm underline" aria-label={`Remove ${m.name || `milestone ${i + 1}`}`} onClick={() => removeMilestone(m.id)}>Remove</button>
            </div>
          ))}
        </div>
      </section>
      {groups.map((g) => {
        const tasks = draft.tasks.filter((t) => t.milestone === g.id)
        if (!g.id && !tasks.length && draft.milestones.length) return null
        return (
          <section key={g.id}>
            <Heading title={g.name || 'New milestone'}>
              <Button aria-label={`Add a task to ${g.name || 'the new milestone'}`} onClick={() => set((d) => ({ tasks: [...d.tasks, emptyTask(newId(), g.id)] }))}>Add task</Button>
            </Heading>
            {tasks.length > 0 && (
              <List>
                {tasks.map((t) => (
                  <Item key={t.id} className="py-1!">
                    <TaskEditor task={t} draft={draft} change={(next) => set((d) => ({ tasks: d.tasks.map((x) => (x.id === t.id ? next : x)) }))} remove={() => removeTask(t.id)} />
                  </Item>
                ))}
              </List>
            )}
          </section>
        )
      })}
      <div className="grid gap-3">
        <p role="alert" className="font-semibold">{error}</p>
        <div className="flex flex-wrap gap-2">
          <Button look="dark" disabled={busy} onClick={approve}>{busy ? 'Saving' : `Approve and save ${plural(draft.tasks.length, 'task', 'tasks')}`}</Button>
          <Button disabled={busy} onClick={() => confirm('Go back to the text? Your corrections here will be lost.') && back()}>Back to the text</Button>
        </div>
      </div>
    </div>
  )
}

function Saved({ project, plan }) {
  const { data } = useStore()
  const tasks = projectTasks(data, project.id)
  const groups = [...(project.milestones || []), { id: '', name: 'No milestone' }]
  return (
    <div className="grid gap-8">
      {project.goal && <p>{project.goal}</p>}
      {groups.map((g) => {
        const mine = tasks.filter((t) => (t.milestone || '') === g.id)
        if (!mine.length) return null
        return (
          <section key={g.id}>
            <Heading title={g.name}>{isDate(g.due) && <span className="text-mute">Due {fmt(g.due)}</span>}</Heading>
            <List>
              {mine.map((t) => (
                <Item key={t.id}>
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <p className="font-semibold">{t.title}</p>
                    <p className="text-sm text-mute">{hasEffort(t) ? `${+t.effort} h` : `${GUESS} h, estimated`}{isDate(t.due) && `, by ${fmt(t.due)}`}</p>
                  </div>
                  <span className="font-semibold">{Math.round(taskProgress(t) * 100)}%</span>
                </Item>
              ))}
            </List>
          </section>
        )
      })}
      {plan.text && (
        <details>
          <summary className="min-h-11 font-semibold">Original plan</summary>
          <p className="whitespace-pre-wrap wrap-anywhere">{plan.text}</p>
        </details>
      )}
    </div>
  )
}

function NewPlan({ project, go, busy, setBusy }) {
  const { notify } = useStore()
  const [state, update, clear] = useDraft(project?.id)
  const start = (plan) => {
    const draft = toDraft(plan, newId)
    // What you already saved for this project stays unless the plan says otherwise.
    update({ draft: { ...draft, name: project?.name || draft.name, goal: draft.goal || project?.goal || '', deadline: draft.deadline || deadlineOf(project || {}) } })
    scrollTo(0, 0)
  }
  const done = (id) => {
    clear()
    notify('Plan saved')
    go(`plan/${id}`)
  }
  if (!state.draft) return <Upload state={state} update={update} start={start} />
  return <Review state={state} update={update} project={project} back={() => update({ draft: null })} done={done} busy={busy} setBusy={setBusy} />
}

export default function Plan({ id, go }) {
  const { data, ready } = useStore()
  // A save shows in `data` before the server confirms it, so the review stays up until then.
  const [busy, setBusy] = useState(false)
  const project = id && data.projects[id] ? { ...data.projects[id], id } : null
  const plan = project && planOf(data, id)
  return (
    <div className="grid gap-6">
      <div>
        <button className="min-h-11 font-semibold underline" onClick={() => go('projects')}>Back to Projects</button>
        <h1 className="text-[34px] wrap-anywhere">{project ? project.name : id ? 'Plan' : 'New project from a plan'}</h1>
      </div>
      {!ready || (id && !project) ? <Empty ready={ready}>This project is not here any more.</Empty> : plan && !busy ? <Saved project={project} plan={plan} /> : <NewPlan project={project} go={go} busy={busy} setBusy={setBusy} />}
    </div>
  )
}
