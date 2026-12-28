import { useState } from 'react'
import { askServer } from '../lib/ask.js'
import { supabase } from '../lib/backend.js'
import { ago, checkError } from '../lib/check.js'
import { fmt } from '../lib/dates.js'
import { HEALTH } from '../lib/progress.js'
import { indianDay } from '../lib/reminders.js'
import { newId, useStore } from '../lib/store.jsx'
import { MAX_UPDATE, describe, updateDocs } from '../lib/update.js'
import { ProgressChart } from './ProgressChart.jsx'
import { Button, Item, List } from './ui.jsx'

const ERRORS = {
  empty: 'Write what happened first.',
  too_long: 'That update is too long. Write a shorter one.',
  invalid: 'The AI could not read this. Try other words, or save it as a note.',
}
const dayOf = (time) => fmt(indianDay(Date.parse(time)))

/* ---------- Progress ---------- */
export function ProgressTab({ checks }) {
  const done = checks.filter((c) => c.state === 'done').reverse()
  if (!done.length) return <p className="text-mute">Press Check to see your progress. Each check adds a point to a chart here.</p>
  return (
    <div className="grid gap-4">
      <h2>Planned and actual</h2>
      {done.length > 1 ? <ProgressChart checks={done} /> : <p>One check so far: {done[0].percent}% actual, {done[0].planned || 0}% planned. The chart starts with the second check.</p>}
      {done.every((c) => !c.planned) && <p className="text-sm text-mute">Planned stays at 0% until a task or milestone with a due date is due.</p>}
      <details>
        <summary className="min-h-11 cursor-pointer py-2 font-semibold">Show as a table</summary>
        <div className="overflow-x-auto">
          <table className="w-full text-left tabular-nums">
            <thead><tr className="border-b-[1.5px] border-line">{['Check', 'Actual', 'Planned', 'Health'].map((h) => <th key={h} className="py-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {[...done].reverse().map((c) => (
                <tr key={c.id} className="border-b border-line"><td className="py-2 pr-3">{dayOf(c.ended)}</td><td className="pr-3">{c.percent}%</td><td className="pr-3">{c.planned || 0}%</td><td>{HEALTH[c.health] || '-'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

/* ---------- Updates ---------- */
function NewUpdate({ project, tasks, plan, draft, setDraft }) {
  const { now, saveMany, notify } = useStore()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const { words, changes, picked } = draft
  const titles = Object.fromEntries(tasks.map((t) => [t.id, t]))
  // A task may have gone while the proposals were on the screen.
  const usable = (changes || []).map((c, i) => ({ c, i })).filter(({ c }) => c.kind === 'add' || titles[c.task])
  const chosen = usable.filter(({ i }) => picked.includes(i)).map(({ c }) => c)

  async function read(e) {
    e.preventDefault()
    setBusy('read')
    setError('')
    try {
      const found = (await askServer('/api/update', { id: project.id, text: words })).changes
      setDraft({ words, changes: found, picked: [] })
    } catch (err) {
      setError(ERRORS[err.code] || checkError(err.code))
    }
    setBusy('')
  }
  async function save(list) {
    setBusy('save')
    setError('')
    const ok = await saveMany(updateDocs({ changes: list, tasks, plan, projectId: project.id, words: words.trim(), now, time: new Date().toISOString(), newId, date: fmt }))
    setBusy('')
    if (!ok) return setError('Nothing was saved. Your update is still here, so you can try again.')
    setDraft({ words: '', changes: null, picked: [] })
    notify(list.length ? `Saved with ${list.length} change${list.length === 1 ? '' : 's'}` : 'Update saved')
  }
  const toggle = (i) => setDraft({ ...draft, picked: picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i] })

  if (changes)
    return (
      <div className="grid justify-items-start gap-3 rounded-3xl bg-soft p-5">
        <p className="whitespace-pre-wrap wrap-anywhere">{words}</p>
        {usable.length ? (
          <fieldset className="grid w-full gap-1">
            <legend className="mb-1 font-semibold">Tick what is right. Only that is saved.</legend>
            {usable.map(({ c, i }) => (
              <label key={i} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                <input type="checkbox" className="mt-0.5 size-5.5 shrink-0 accent-ink" checked={picked.includes(i)} disabled={!!busy} onChange={() => toggle(i)} />
                <span className="min-w-0 wrap-anywhere">
                  {describe({ ...c, code: c.kind === 'add' ? c.code : titles[c.task].code }, titles[c.task]?.title, fmt)}
                  {c.checklist?.length > 0 && <span className="block text-sm text-mute">{c.checklist.map((x) => x.t).join(', ')}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        ) : (
          <p>No changes to your tasks were found in this. You can still save it as a note.</p>
        )}
        <p role="alert" className="font-semibold">{error}</p>
        <div className="flex flex-wrap gap-2">
          <Button look="dark" disabled={!!busy} onClick={() => save(chosen)}>{busy ? 'Saving' : chosen.length ? `Save ${chosen.length} change${chosen.length === 1 ? '' : 's'}` : 'Save as a note only'}</Button>
          {usable.length > 1 && chosen.length < usable.length && <Button look="card" disabled={!!busy} onClick={() => setDraft({ ...draft, picked: usable.map(({ i }) => i) })}>Tick all</Button>}
          <Button look="card" disabled={!!busy} onClick={() => setDraft({ words, changes: null, picked: [] })}>Back to the text</Button>
        </div>
      </div>
    )
  return (
    <form onSubmit={read} className="grid justify-items-start gap-3 rounded-3xl bg-soft p-5">
      <label className="grid w-full gap-1 font-semibold">
        What happened?
        <textarea rows="3" maxLength={MAX_UPDATE} className="field font-normal" placeholder="Login is done, the API is stuck, dropping the chatbot" value={words} disabled={!!busy} onChange={(e) => setDraft({ ...draft, words: e.target.value })} />
      </label>
      {supabase && <p className="text-sm text-mute">"Find changes" sends this text and your task names to Google Gemini's free service, which may use them. Nothing changes until you confirm.</p>}
      <p role="alert" className="font-semibold">{error}</p>
      <div className="flex flex-wrap gap-2">
        {supabase && <Button type="submit" look="dark" disabled={!!busy || !words.trim()}>{busy === 'read' ? 'Reading' : 'Find changes'}</Button>}
        <Button look="card" disabled={!!busy || !words.trim()} onClick={() => save([])}>{busy === 'save' ? 'Saving' : 'Save as a note'}</Button>
      </div>
    </form>
  )
}

export function UpdatesTab({ project, tasks, allTasks, plan, checks, updates, draft, setDraft }) {
  const name = (id) => allTasks.find((t) => t.id === id)?.title
  const past = [
    ...updates.map((u) => ({ at: u.created, u })),
    ...checks.filter((c) => c.state !== 'running').map((c) => ({ at: c.ended || c.started, c })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  return (
    <div className="grid gap-7">
      <NewUpdate project={project} tasks={tasks} plan={plan} draft={draft} setDraft={setDraft} />
      <section>
        <h2 className="mb-3">Past updates and checks</h2>
        {past.length ? (
          <List>
            {past.map(({ at, u, c }) => (
              <Item key={(u || c).id}>
                <div className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                  <p className="text-sm text-mute">{u ? 'Update' : 'Check'}, {dayOf(at)}, {ago(at)}</p>
                  {u && <p className="whitespace-pre-wrap">{u.text}</p>}
                  {u?.changes.length > 0 && <ul className="ml-5 list-disc text-sm">{u.changes.map((x, i) => <li key={i}>{x.text}</li>)}</ul>}
                  {c?.state === 'failed' && <p>It failed. {checkError(c.error)}</p>}
                  {c?.state === 'done' && <p>{c.percent}% done{c.percent !== c.before && `, ${c.percent > c.before ? '+' : ''}${c.percent - c.before}%`}{HEALTH[c.health] && `. ${HEALTH[c.health]}`}</p>}
                  {c?.finished?.some(name) && <p className="text-sm">Built since the last check: {c.finished.map(name).filter(Boolean).join(', ')}</p>}
                </div>
              </Item>
            ))}
          </List>
        ) : (
          <p className="text-mute">Nothing yet.</p>
        )}
      </section>
    </div>
  )
}

/* ---------- Plan ---------- */
export function PlanTab({ project, plans }) {
  const [first, ...later] = plans
  const { repo } = project
  return (
    <div className="grid gap-7">
      <section>
        <h2 className="mb-2">Goal</h2>
        <p className={`wrap-anywhere ${project.goal ? '' : 'text-mute'}`}>{project.goal || 'No goal written.'}</p>
      </section>
      <section>
        <h2 className="mb-2">Changes since the original</h2>
        {later.length ? (
          <List>
            {[...later].reverse().map((v) => (
              <Item key={v.id}>
                <div className="grid min-w-0 flex-1 gap-1 wrap-anywhere">
                  <p><strong className="font-semibold">Version {v.version}</strong> <span className="text-sm text-mute">{fmt(v.created)}</span></p>
                  <ul className="ml-5 list-disc">{(v.summary || []).map((s, i) => <li key={i}>{s}</li>)}</ul>
                  {v.text && <p className="text-sm whitespace-pre-wrap text-mute">{v.text}</p>}
                </div>
              </Item>
            ))}
          </List>
        ) : (
          <p className="text-mute">None. Adding or dropping a task in an update makes a new version.</p>
        )}
      </section>
      <section>
        <h2 className="mb-2">Original plan</h2>
        <p className="mb-1 text-sm text-mute">Version 1, {fmt(first.created)}. It never changes.</p>
        {first.text ? (
          <details>
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">Read it</summary>
            <p className="whitespace-pre-wrap wrap-anywhere">{first.text}</p>
          </details>
        ) : (
          <p>You added the {first.plan?.tasks?.length || 0} tasks yourself.</p>
        )}
      </section>
      <section>
        <h2 className="mb-2">Code</h2>
        {repo ? <p className="wrap-anywhere"><a className="inline-block py-2 underline" href={`https://github.com/${repo.owner}/${repo.name}`} target="_blank" rel="noopener">{repo.owner}/{repo.name}</a> <span className="text-mute">{repo.branch}</span></p> : <p className="text-mute">No repo connected. Progress comes from what you say.</p>}
      </section>
    </div>
  )
}
