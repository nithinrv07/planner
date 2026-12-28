import { useState } from 'react'
import { useDialog } from '../components/ItemDialog.jsx'
import { Mic } from '../components/Mic.jsx'
import { Bar, Button, Empty, Heading, Item, List, Options, Tag } from '../components/ui.jsx'
import { isActive, list, matchingIdeas, projectType, results, resumeText, upcomingDates } from '../lib/calc.js'
import { KINDS, RESULTS, statusesFor } from '../lib/constants.js'
import { planOf } from '../lib/plan.js'
import { HEALTH, projectNumbers, projectTasks } from '../lib/progress.js'
import { daysBetween, fmt, isDate, relative } from '../lib/dates.js'
import { useStore } from '../lib/store.jsx'

// Adds one checklist item or note. The text stays put if saving fails.
function AddLine({ label, placeholder, onAdd, long }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const Field = long ? 'textarea' : 'input'
  async function submit(e) {
    e.preventDefault()
    const value = text.trim()
    if (!value || busy) return
    setBusy(true)
    const ok = await onAdd(value)
    setBusy(false)
    if (ok) setText((now) => (now.trim() === value ? '' : now))
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2 py-1.5">
      <Field className={`field min-w-0 ${long ? 'min-h-20 w-full' : 'flex-1'}`} aria-label={label} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" look="dark" disabled={busy || !text.trim()} aria-label={label}>Add</Button>
      {long && <Mic label="your note" look="card" onText={(t) => setText((old) => (old ? `${old} ${t}` : t))} />}
    </form>
  )
}

const TONES = { on_track: 'proj', at_risk: 'daily', behind: 'trip' }
function PlanBox({ p, go }) {
  const { data, now } = useStore()
  if (!planOf(data, p.id)) return <Button look="card" onClick={() => go(`plan/${p.id}`)} aria-label={`Upload a plan for ${p.name}`}>Upload your plan</Button>
  const n = projectNumbers(p, projectTasks(data, p.id), now)
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <strong className="font-head text-xl">{n.percent}% done</strong>
        {n.health && <Tag tone={TONES[n.health]}>{HEALTH[n.health]}</Tag>}
      </div>
      <Bar percent={n.percent} />
      <p className="text-sm text-mute">{Math.round(n.left)} h of work left{n.estimated && ', partly estimated'}. Never checked</p>
      <Button look="card" onClick={() => go(`plan/${p.id}`)} aria-label={`See the plan of ${p.name}`}>See the plan</Button>
    </div>
  )
}

function Card({ p, go }) {
  const { data, now, patch, notify } = useStore()
  const { edit, setProjectStatus } = useDialog()
  const dates = (p.dates || []).filter((d) => isDate(d.date))
  const checks = p.checklist || []
  const ideas = matchingIdeas(p, data)
  const details = [['Team', p.team], ['Problem', p.problem], ['Files needed', p.files]].filter((x) => x[1])
  const link = /^https:\/\//.test(p.link || '') && p.link
  const update = (fields) => patch('projects', p.id, { updated: now, ...fields })
  const check = (i) => update({ checklist: checks.map((c, j) => (j === i ? { ...c, d: !c.d } : c)) })
  const addCheck = (t) => update({ checklist: [...checks, { t, d: false }] })
  const addNote = (t) => update({ notes: [p.notes, `${fmt(now)}: ${t}`].filter(Boolean).join('\n') })

  return (
    <article className={`tone-${projectType(p)} overflow-hidden rounded-3xl bg-soft`}>
      <header className="bg-(--c) px-4.5 py-4 text-(--t)">
        <p className="text-sm">{KINDS[p.kind] || 'Project'}</p>
        <h3 className="text-[22px] wrap-anywhere">{p.name}</h3>
      </header>
      <div className="grid gap-2.5 px-4.5 py-3.5 wrap-anywhere">
        <div className="flex gap-2">
          <select className="field flex-1" aria-label={`Status of ${p.name}`} value={p.status} onChange={(e) => setProjectStatus(p.id, e.target.value)}>
            <Options of={statusesFor(p.kind)} />
          </select>
          <Button look="card" onClick={() => edit('project', p.id)} aria-label={`Edit ${p.name}`}>Edit</Button>
        </div>
        <PlanBox p={p} go={go} />
        {dates.length ? (
          <dl className="grid gap-1.5">
            {dates.map((d, i) => (
              <div key={i} className="flex justify-between gap-2.5">
                <dt className="font-semibold">{d.label || 'Date'}</dt>
                <dd className="text-right">
                  {fmt(d.date)}{isDate(d.end) && ` to ${fmt(d.end)}`}
                  <span className="block text-sm text-mute">{(d.end || d.date) < now ? 'Passed' : relative(Math.max(0, daysBetween(now, d.date)))}</span>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-mute">No dates yet</p>
        )}
        <div>
          <strong className="font-semibold">Next step</strong>
          <p>{p.next ? `${p.next}${isDate(p.nextDate) ? `, by ${fmt(p.nextDate)}` : ''}` : <span className="text-mute">Not set</span>}</p>
        </div>
        <details>
          <summary className="min-h-8 font-semibold">Checklist{checks.length > 0 && `, ${checks.filter((c) => c.d).length} of ${checks.length}`}</summary>
          {checks.map((c, i) => (
            <div key={i} className="flex items-center gap-1">
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1">
                <input type="checkbox" className="size-5.5 shrink-0 accent-ink" checked={!!c.d} onChange={() => check(i)} />
                <span className={`min-w-0 ${c.d ? 'line-through opacity-65' : ''}`}>{c.t}</span>
              </label>
              {c.d && (
                <button className="min-h-11 px-2 text-sm underline" aria-label={`Remove ${c.t}`} onClick={() => update({ checklist: checks.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              )}
            </div>
          ))}
          <AddLine label={`Add to the checklist of ${p.name}`} placeholder="Something to do" onAdd={addCheck} />
        </details>
        <details>
          <summary className="min-h-8 font-semibold">Notes and ideas</summary>
          {p.notes && <p className="whitespace-pre-wrap">{p.notes}</p>}
          <AddLine long label={`Add a note to ${p.name}`} placeholder="An idea to improve it, or anything to remember" onAdd={addNote} />
        </details>
        {(details.length > 0 || link) && (
          <details>
            <summary className="min-h-8 font-semibold">Details</summary>
            {details.map(([k, v]) => <p key={k} className="whitespace-pre-wrap"><strong className="font-semibold">{k}:</strong> {v}</p>)}
            {link && <a className="inline-block py-2 underline" href={link} target="_blank" rel="noopener">Open the link</a>}
          </details>
        )}
        {ideas.length > 0 && <p><strong className="font-semibold">Your matching ideas:</strong> {ideas.map((i) => i.text).join('; ')}</p>}
        <Button
          look="card"
          onClick={async () => (await update({})) && notify('Marked as worked on today')}
        >
          I worked on this today
        </Button>
      </div>
    </article>
  )
}

function Results() {
  const { data, notify } = useStore()
  const { edit } = useDialog()
  const all = results(data)
  if (!all.length) return null
  const count = (...k) => all.filter((p) => k.includes(p.result)).length
  const text = resumeText(data)
  const copy = () => navigator.clipboard.writeText(text).then(() => notify('Copied for your resume'), () => notify('Your browser did not allow copying'))
  return (
    <section id="results" className="mt-10 scroll-mt-20">
      <Heading title="Hackathon results">{text && <Button onClick={copy}>Copy for resume</Button>}</Heading>
      <p className="mb-3 text-mute">{all.length} finished, {count('won', 'placed')} with a prize, {count('shortlisted')} shortlisted</p>
      <List>
        {all.map((p) => (
          <Item key={p.id} className="flex-wrap">
            <div className="min-w-50 flex-1">
              {p.result && <Tag tone={/won|placed/.test(p.result) ? 'daily' : 'hack'}>{RESULTS[p.result]}</Tag>}
              <p className="font-semibold wrap-anywhere">{p.name}</p>
              <p className="text-sm wrap-anywhere text-mute">{[p.award, isDate(p.on) && fmt(p.on, { month: 'short', year: 'numeric' })].filter(Boolean).join(', ')}</p>
              {/^https:\/\//.test(p.certificate || '') && <a className="inline-block py-1.5 underline" href={p.certificate} target="_blank" rel="noopener noreferrer">Certificate</a>}
            </div>
            <Button onClick={() => edit('result', p.id)} aria-label={`${p.result ? 'Edit' : 'Add'} the result of ${p.name}`}>{p.result ? 'Edit' : 'Add result'}</Button>
          </Item>
        ))}
      </List>
    </section>
  )
}

export default function Projects({ go }) {
  const { data, now, ready } = useStore()
  const { add } = useDialog()
  const [kind, setKind] = useState('all')
  const next = (p) => upcomingDates(p, now).map((d) => d.date).sort()[0] || '9'
  const done = list(data.projects).filter((p) => p.status === 'done').length
  const shown = list(data.projects)
    .filter((p) => p.status !== 'done')
    .filter((p) => kind === 'all' || p.kind === kind)
    .sort((a, b) => isActive(b) - isActive(a) || next(a).localeCompare(next(b)) || a.name.localeCompare(b.name))

  return (
    <>
      <Heading title={<h1 className="text-[34px]">Projects</h1>}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => go('plan')}>Add from a plan</Button>
          <Button look="dark" onClick={() => add('project')}>Add project</Button>
        </div>
      </Heading>
      <div className="mb-3.5 flex flex-wrap gap-2">
        {Object.entries({ all: 'All', ...KINDS }).map(([k, t]) => (
          <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className="min-h-11 rounded-full bg-soft px-3.5 font-semibold aria-pressed:bg-ink aria-pressed:text-bg">
            {t}
          </button>
        ))}
      </div>
      {shown.length ? (
        <div className="grid items-start gap-3.5 sm:grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
          {shown.map((p) => <Card key={p.id} p={p} go={go} />)}
        </div>
      ) : (
        <Empty ready={ready}>Nothing here yet. Add a project to start.</Empty>
      )}
      {done > 0 && <Button className="mt-4" onClick={() => go('settings', 'archive')}>See {done} done in the archive</Button>}
      <Results />
    </>
  )
}
