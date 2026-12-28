import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { clashNotes, clashes, events, hasSubmissionDate, list } from '../lib/calc.js'
import { CATEGORIES, DAYS, KINDS, RESULTS, TICKET, statusesFor } from '../lib/constants.js'
import { newId, useStore } from '../lib/store.jsx'
import { Button, Options } from './ui.jsx'

const DialogContext = createContext(null)
export const useDialog = () => useContext(DialogContext)

// A project form starts short. These fields wait under "More details".
const LATER = ['link', 'team', 'problem', 'files', 'checklist', 'tags', 'notes']

// Field: [name, label, type, required or row columns]. An object as type is a set of choices.
const FORMS = {
  task: {
    c: 'tasks',
    title: 'task',
    fields: [
      ['title', 'Task', 'text', true],
      ['type', 'Type', { daily: 'Daily task', academic: 'Academic (exam, assignment)' }],
      ['date', 'Date', 'date', true],
      ['end', 'Last day, if it runs over several days (optional)', 'date'],
      ['time', 'Time (optional)', 'time'],
      ['repeat', 'Repeat', { none: 'Does not repeat', daily: 'Every day', weekdays: 'Weekdays', weekly: 'Every week' }],
      ['note', 'Note', 'area'],
    ],
  },
  project: {
    c: 'projects',
    title: 'project',
    fields: [
      ['name', 'Name', 'text', true],
      ['kind', 'Kind', KINDS],
      ['dates', 'Dates', 'rows', [['label', 'What', 'text'], ['date', 'Date', 'date'], ['time', 'Time (optional)', 'time'], ['end', 'Ends (optional)', 'date']]],
      ['next', 'Next step', 'text'],
      ['nextDate', 'Next step by', 'date'],
      ['link', 'Link (starts with https://)', 'url'],
      ['team', 'Team members', 'text'],
      ['problem', 'Problem statement', 'area'],
      ['files', 'Files needed (PPT, video, repo)', 'text'],
      ['checklist', 'Checklist, one item per line', 'lines'],
      ['tags', 'Tags, separated by commas', 'tags'],
      ['notes', 'Notes', 'area'],
    ],
  },
  idea: { c: 'ideas', title: 'idea', fields: [['text', 'Idea', 'area', true], ['tags', 'Tags, separated by commas', 'tags']] },
  trip: {
    c: 'trips',
    title: 'trip',
    fields: [
      ['name', 'Trip or festival', 'text', true],
      ['travel', 'Travel date', 'date', true],
      ['back', 'Return date (optional)', 'date'],
      ['status', 'Ticket', TICKET],
    ],
  },
  spend: {
    c: 'spends',
    title: 'money entry',
    fields: [
      ['amount', 'Amount in rupees', 'number', true],
      ['note', 'What for, or who', 'text', true],
      ['kind', 'Type', { out: 'I spent it', in: 'Money in', lent: 'I lent it' }],
      ['cat', 'Category', Object.fromEntries(CATEGORIES.map((c) => [c, c]))],
      ['date', 'Date', 'date', true],
    ],
  },
  class: {
    c: 'classes',
    title: 'class',
    fields: [
      ['name', 'Subject', 'text', true],
      ['day', 'Day', DAYS],
      ['start', 'Starts', 'time', true],
      ['end', 'Ends', 'time', true],
      ['room', 'Room (optional)', 'text'],
    ],
  },
  result: {
    c: 'projects',
    title: 'result',
    fields: [
      ['result', 'How did it go?', RESULTS],
      ['award', 'Prize or award (optional)', 'text'],
      ['resultDate', 'Date (optional)', 'date'],
      ['certificate', 'Certificate link (starts with https://)', 'url'],
    ],
  },
  budget: {
    c: 'settings',
    title: 'monthly budget',
    fields: [
      ['budget', 'Money for the month, in rupees', 'number', true],
      ['savings', 'Savings to set aside', 'number'],
      ['bills', 'Monthly bills', 'rows', [['name', 'Bill', 'text'], ['amount', 'Amount', 'number'], ['day', 'Day of month', 'number']]],
    ],
  },
}

const PICK = [
  ['task', 'Task', 'daily'],
  ['hackathon', 'Hackathon', 'hack'],
  ['academic', 'Exam or assignment', 'acad'],
  ['trip', 'Trip', 'trip'],
  ['project', 'Project', 'proj'],
  ['idea', 'Idea', 'idea'],
  ['spend', 'Money', 'money'],
]

const BLANK = {
  task: (now) => ({ type: 'daily', date: now, repeat: 'none' }),
  academic: (now) => ({ type: 'academic', date: now, repeat: 'none' }),
  hackathon: () => ({
    kind: 'hackathon',
    dates: ['Registration closes', 'Submission', 'Final', 'Result'].map((label) => ({ label })),
  }),
  project: () => ({ kind: 'college', dates: [{ label: 'Deadline' }] }),
  trip: () => ({ status: 'book' }),
  spend: (now) => ({ kind: 'out', cat: 'Food', date: now }),
}
const FORM_OF = { academic: 'task', hackathon: 'project' }
const TITLE_OF = { academic: 'exam or assignment', hackathon: 'hackathon' }

const toField = (type, v) => {
  if (type === 'rows') return v?.length ? v : [{}]
  if (type === 'lines') return (v || []).map((c) => c.t).join('\n')
  if (type === 'tags') return (v || []).join(', ')
  return v ?? (typeof type === 'object' ? Object.keys(type)[0] : '')
}
const split = (s, by) => s.split(by).map((x) => x.trim()).filter(Boolean)

function fromField([name, , type, cols], v, old) {
  if (type === 'rows')
    return v
      .map((r) => Object.fromEntries(cols.map(([k, , t]) => [k, t === 'number' ? (r[k] ? +r[k] : '') : String(r[k] || '').trim()])))
      .filter((r) => (name === 'dates' ? r.date : r.name))
  if (type === 'number') return +v || 0
  if (type === 'tags') return split(v, ',').map((t) => t.replace(/^#/, ''))
  if (type === 'lines') return split(v, '\n').map((t) => ({ t, d: !!(old?.checklist || []).find((c) => c.t === t)?.d }))
  return String(v).trim()
}

const numeric = { inputMode: 'decimal', min: 0, step: 'any' }
const inputProps = (type) => ({
  type: type === 'tags' ? 'text' : type,
  ...(type === 'number' && numeric),
  ...(type === 'url' && { pattern: 'https://.*', title: 'A link that starts with https://' }),
})

function Rows({ legend, cols, value, onChange }) {
  const set = (i, k, v) => onChange(value.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  return (
    <fieldset className="grid gap-2">
      <legend className="font-semibold">{legend}</legend>
      {value.map((r, i) => (
        <div key={i} className={`grid grid-cols-2 gap-1.5 border-b-[1.5px] border-line pb-2 ${cols.length === 3 ? 'sm:grid-cols-3' : ''}`}>
          {cols.map(([k, label, type], n) => (
            <label key={k} className={`text-sm ${n > 0 ? '' : cols.length === 3 ? 'max-sm:col-span-2' : ''}`}>
              {label}
              <input className="field text-base" {...inputProps(type)} value={r[k] ?? ''} onChange={(e) => set(i, k, e.target.value)} />
            </label>
          ))}
        </div>
      ))}
      <Button className="justify-self-start" onClick={() => onChange([...value, {}])}>
        Add another
      </Button>
    </fieldset>
  )
}

// The dates to ask for first: only a day and a time for each.
const FirstDates = ({ value, count, onChange }) =>
  value.slice(0, count).map((r, i) => {
    const set = (k) => (e) => onChange(value.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))
    const label = r.label || 'Date'
    return (
      <div key={i} className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 font-semibold">{label}<input type="date" className="field font-normal" value={r.date ?? ''} onChange={set('date')} /></label>
        <label className="grid gap-1 font-semibold">Time (optional)<input type="time" className="field font-normal" aria-label={`Time for ${label} (optional)`} value={r.time ?? ''} onChange={set('time')} /></label>
      </div>
    )
  })

function ItemForm({ kind, id, preset, message, ideaId, close }) {
  const store = useStore()
  const { data, now, save, saveMany, patch, del, remove, notify } = store
  // A project takes its plan and tasks with it.
  async function removeProject() {
    const parts = ['tasks', 'plans', 'checks', 'updates'].flatMap((c) => list(data[c]).filter((x) => x.project === id).map(({ id: part, ...doc }) => ({ c, id: part, data: doc })))
    if (!parts.length) return remove('projects', { ...old, id })
    if (!confirm(`Delete ${old.name} with its plan and ${parts.filter((x) => x.c === 'tasks').length} tasks?`)) return
    if (!(await del('projects', id))) return
    await Promise.all(parts.map((x) => del(x.c, x.id)))
    notify('Deleted', () => saveMany([{ c: 'projects', id, data: old }, ...parts]))
  }
  const base = FORM_OF[kind] || kind
  const form = FORMS[base]
  const [old] = useState(() => (id ? data[form.c][id] : null))
  const [values, setValues] = useState(() => {
    const from = { ...(old || BLANK[kind]?.(now)), ...preset }
    return Object.fromEntries(form.fields.map(([name, , type]) => [name, toField(type, from[name])]))
  })
  // A new project asks for its first dates only: registration and submission, or the deadline.
  const first = base === 'project' && !id ? (kind === 'hackathon' ? 2 : 1) : 0
  const more = useRef(null)
  const [error, setError] = useState(message || '')
  const [busy, setBusy] = useState(false)
  const set = (name, v) => setValues((s) => ({ ...s, [name]: v }))

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const doc = { ...old, ...preset }
    for (const f of form.fields) doc[f[0]] = fromField(f, values[f[0]], old)
    if ((doc.dates || []).some((d) => d.end && d.end < d.date) || (doc.back && doc.back < doc.travel) || (doc.end && doc.end < doc.date))
      return setError('The end date is before the start date. Change one of them.')
    if (base === 'class' && doc.end <= doc.start) return setError('The class ends before it starts. Change one of the times.')
    if (base === 'spend' && !doc.amount) return setError('The amount needs to be more than zero.')

    if (base === 'project') {
      doc.updated = now
      if (!statusesFor(doc.kind)[doc.status]) doc.status = Object.keys(statusesFor(doc.kind))[0]
    }
    if (base === 'idea') {
      doc.created ||= now
      doc.status ||= 'open'
    }
    if (base === 'task' && !old) Object.assign(doc, { done: false, moves: 0 })
    if (base === 'spend' && doc.kind !== 'lent') delete doc.settled

    const newDocId = base === 'budget' ? 'main' : id || newId()
    setBusy(true)
    const ok = await save(form.c, newDocId, doc)
    setBusy(false)
    if (!ok) return
    if (ideaId) patch('ideas', ideaId, { status: 'started' })

    const after = { ...data, [form.c]: { ...data[form.c], [newDocId]: doc } }
    const mine = (x) => x.kind === base && x.id === newDocId
    const [clash] = clashNotes(clashes(events(after, now), now), mine)
    notify(clash ? `Saved. Watch out: ${clash[0].toLowerCase()}${clash.slice(1)}` : 'Saved')
    close()
  }

  const heading = base === 'budget' ? 'Monthly budget' : base === 'result' ? `Result of ${old.name}` : `${id ? 'Edit' : 'Add'} ${TITLE_OF[kind] || form.title}`
  const isLater = (name) => base === 'project' && (LATER.includes(name) || (first > 0 && (['dates', 'next', 'nextDate'].includes(name) || (name === 'kind' && kind === 'hackathon'))))
  const field = ([name, label, type, extra]) => {
      if (type === 'rows') return <Rows key={name} legend={first ? 'Other dates' : label} cols={extra} value={values[name].slice(first)} onChange={(v) => set(name, [...values[name].slice(0, first), ...v])} />
      const common = { className: 'field font-normal', value: values[name], required: extra === true, onChange: (e) => set(name, e.target.value) }
      return (
        <label key={name} className="grid gap-1 font-semibold">
          {label}
          {typeof type === 'object' ? (
            <select {...common}>
              <Options of={type} />
            </select>
          ) : type === 'area' || type === 'lines' ? (
            <textarea rows="3" {...common} />
          ) : (
            <input {...inputProps(type)} {...common} />
          )}
        </label>
      )
  }
  return (
    // A mistake under "More details" has to be seen before the browser can point at it
    <form onSubmit={submit} onInvalidCapture={(e) => more.current?.contains(e.target) && (more.current.open = true)} className="grid gap-3.5">
      <h2 id="dialog-title">{heading}</h2>
      {form.fields.filter(([name]) => !isLater(name)).map(field)}
      {first > 0 && <FirstDates value={values.dates} count={first} onChange={(v) => set('dates', v)} />}
      {base === 'project' && (
        <details ref={more}>
          <summary className="min-h-11 py-2.5 font-semibold">More details</summary>
          <div className="grid gap-3.5 pt-1">{form.fields.filter(([name]) => isLater(name)).map(field)}</div>
        </details>
      )}
      <p role="alert" className="font-semibold">{error}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" look="dark" disabled={busy}>{busy ? 'Saving' : 'Save'}</Button>
        <Button onClick={close}>Cancel</Button>
        {id && base !== 'budget' && base !== 'result' && (
          <Button
            onClick={() => {
              close()
              base === 'project' ? removeProject() : remove(form.c, { ...old, id })
            }}
          >
            Delete
          </Button>
        )}
      </div>
    </form>
  )
}

export function DialogProvider({ children }) {
  const { data, patch, now, notify } = useStore()
  const [open, setOpen] = useState(null)
  const ref = useRef(null)
  const close = () => setOpen(null)

  useEffect(() => {
    if (open && !ref.current.open) ref.current.showModal()
    if (!open && ref.current.open) ref.current.close()
  }, [open])

  const show = (o) => setOpen({ ...o, formKey: newId() })
  const api = {
    pick: () => show({ kind: 'pick' }),
    add: (kind, options) => show({ kind, ...options }),
    edit: (kind, id) => data[FORMS[kind].c][id] && show({ kind, id }),
    budget: () => show({ kind: 'budget', id: data.settings.main ? 'main' : undefined }),
    // Marking a hackathon registered without a submission date asks for it straight away.
    async setProjectStatus(id, status) {
      const p = data.projects[id]
      const undo = () => patch('projects', id, { status: p.status, updated: p.updated || '' })
      const ok = await patch('projects', id, { status, updated: now })
      if (ok && status === 'done' && p.kind === 'hackathon' && !p.result) show({ kind: 'result', id, message: 'Marked as done. Add the result now, or cancel and add it later.' })
      else if (ok && status === 'done') notify('Moved to the archive in Settings', undo)
      if (ok && status === 'registered' && !hasSubmissionDate(p))
        show({
          kind: 'project',
          id,
          preset: { status, dates: [...(p.dates || []).filter((d) => d.date), { label: 'Submission' }] },
          message: 'You are registered. Add the submission date now so you do not miss it.',
        })
    },
  }

  return (
    <DialogContext value={api}>
      {children}
      <dialog
        ref={ref}
        onClose={close}
        aria-labelledby="dialog-title"
        className="m-auto max-h-[88dvh] w-[min(560px,calc(100vw-24px))] overflow-auto rounded-[28px] bg-bg p-5.5 text-ink backdrop:bg-black/55"
      >
        {open?.kind === 'pick' ? (
          <>
            <h2 id="dialog-title" className="mb-3.5">What do you want to add?</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {PICK.map(([kind, label, tone]) => (
                <button key={kind} onClick={() => api.add(kind)} className={`tone-${tone} min-h-19 rounded-2xl bg-(--c) px-3 font-head text-lg font-semibold text-(--t)`}>
                  {label}
                </button>
              ))}
              <button onClick={close} className="min-h-19 rounded-2xl bg-soft font-head text-lg font-semibold">Cancel</button>
            </div>
          </>
        ) : (
          open && <ItemForm key={open.formKey} {...open} close={close} />
        )}
      </dialog>
    </DialogContext>
  )
}
