import { useState } from 'react'
import { useDialog } from '../components/ItemDialog.jsx'
import { Mic } from '../components/Mic.jsx'
import { Progress, ProjectActions } from '../components/ProjectPage.jsx'
import { Button, Chips, Empty, Heading, Item, List, Tag } from '../components/ui.jsx'
import { isActive, list, matchingIdeas, projectType, results, resumeText, upcomingDates } from '../lib/calc.js'
import { KINDS, RESULTS, statusesFor } from '../lib/constants.js'
import { ago } from '../lib/check.js'
import { planOf } from '../lib/plan.js'
import { projectNumbers, projectTasks } from '../lib/progress.js'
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

function Card({ p, go }) {
  const { data, now, patch } = useStore()
  const [open, setOpen] = useState('') // which part is open: checklist, notes or more
  const next = upcomingDates(p, now).sort((a, b) => a.date.localeCompare(b.date))[0]
  const others = (p.dates || []).filter((d) => isDate(d.date) && d !== next)
  const checks = p.checklist || []
  const ideas = matchingIdeas(p, data)
  const details = [['Team', p.team], ['Problem', p.problem], ['Files needed', p.files]].filter((x) => x[1])
  const link = /^https:\/\//.test(p.link || '') && p.link
  const hasPlan = !!planOf(data, p.id)
  const update = (fields) => patch('projects', p.id, { updated: now, ...fields })
  const check = (i) => update({ checklist: checks.map((c, j) => (j === i ? { ...c, d: !c.d } : c)) })
  const addCheck = (t) => update({ checklist: [...checks, { t, d: false }] })
  const addNote = (t) => update({ notes: [p.notes, `${fmt(now)}: ${t}`].filter(Boolean).join('\n') })
  const parts = { checklist: checks.length ? `Checklist ${checks.filter((c) => c.d).length}/${checks.length}` : 'Checklist', notes: 'Notes', more: 'More' }

  return (
    <article className={`tone-${projectType(p)} overflow-hidden rounded-3xl bg-soft`}>
      <button className="flex w-full items-center gap-3 bg-(--c) px-4.5 py-3 text-left text-(--t)" onClick={() => go(`plan/${p.id}`)} aria-label={`Open the project page of ${p.name}`}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm">{[KINDS[p.kind] || 'Project', p.kind !== 'hackathon' && p.status !== 'active' && statusesFor(p.kind)[p.status]].filter(Boolean).join(', ')}</span>
          <strong role="heading" aria-level="2" className="block font-head text-[22px] leading-tight wrap-anywhere">{p.name}</strong>
        </span>
        <svg viewBox="0 0 24 24" className="w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
      <div className="grid gap-2.5 px-4.5 py-3.5 wrap-anywhere">
        {p.kind === 'hackathon' && <ProjectActions p={p} look="card" />}
        {hasPlan && (
          <div>
            <Progress numbers={projectNumbers(p, projectTasks(data, p.id), now)} />
            {p.checked && <p className="text-sm text-mute">Checked {ago(p.checked.at)}</p>}
          </div>
        )}
        {next && <DateLine d={next} now={now} />}
        {p.next && <p><strong className="font-semibold">Next:</strong> {p.next}{isDate(p.nextDate) && `, by ${fmt(p.nextDate)}`}</p>}
        <div className="flex flex-wrap gap-2">
          {Object.entries(parts).map(([k, label]) => (
            <Button key={k} look={open === k ? 'dark' : 'card'} className="px-3.5!" aria-expanded={open === k} aria-label={`${label} of ${p.name}`} onClick={() => setOpen(open === k ? '' : k)}>{label}</Button>
          ))}
        </div>
        {open === 'checklist' && (
          <div>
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
          </div>
        )}
        {open === 'notes' && (
          <div>
            {p.notes && <p className="whitespace-pre-wrap">{p.notes}</p>}
            <AddLine long label={`Add a note to ${p.name}`} placeholder="An idea to improve it, or anything to remember" onAdd={addNote} />
          </div>
        )}
        {open === 'more' && (
          <div className="grid gap-2.5">
            {others.map((d, i) => <DateLine key={i} d={d} now={now} />)}
            {details.map(([k, v]) => <p key={k} className="whitespace-pre-wrap"><strong className="font-semibold">{k}:</strong> {v}</p>)}
            {ideas.length > 0 && <p><strong className="font-semibold">Your matching ideas:</strong> {ideas.map((i) => i.text).join('; ')}</p>}
            {link && <a className="inline-flex min-h-11 items-center underline" href={link} target="_blank" rel="noopener">Open the link</a>}
            {p.kind !== 'hackathon' && <ProjectActions p={p} look="card" />}
            {!hasPlan && <Button look="card" onClick={() => go(`plan/${p.id}`)} aria-label={`Upload a plan for ${p.name}`}>Upload your plan</Button>}
          </div>
        )}
      </div>
    </article>
  )
}

const DateLine = ({ d, now }) => (
  <p className="flex justify-between gap-2.5">
    <strong className="font-semibold">{d.label || 'Date'}</strong>
    <span className="text-right">
      {fmt(d.date)}{isDate(d.end) && ` to ${fmt(d.end)}`}
      <span className="text-sm text-mute">, {(d.end || d.date) < now ? 'passed' : relative(Math.max(0, daysBetween(now, d.date))).toLowerCase()}</span>
    </span>
  </p>
)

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
      <Chips label="Kind of project" of={{ all: 'All', ...KINDS }} value={kind} onPick={setKind} />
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
