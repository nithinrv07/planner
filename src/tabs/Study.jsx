import { useState } from 'react'
import { useDialog } from '../components/ItemDialog.jsx'
import { FromPhoto } from '../components/FromPhoto.jsx'
import { ClassList, StudyList, Unit, useUnits } from '../components/StudyParts.jsx'
import { Button, DaysLeft, Empty, Heading, Item, List } from '../components/ui.jsx'
import { classesFor, exams, list, studyPlan } from '../lib/calc.js'
import { DAYS } from '../lib/constants.js'
import { fmtFull, toDate } from '../lib/dates.js'
import { useStore } from '../lib/store.jsx'

const FEW = 7

function Timetable() {
  const { data, now, ready, save } = useStore()
  const { add, edit } = useDialog()
  const [day, setDay] = useState(() => toDate(now).getDay() || 1)
  const classes = classesFor(data, day)
  const until = data.settings.timetable?.until || ''
  return (
    <section>
      <Heading title="Timetable"><Button look="dark" onClick={() => add('class', { preset: { day: String(day) } })}>Add class</Button></Heading>
      <div className="mb-3.5 flex flex-wrap gap-2">
        {Object.entries(DAYS).map(([k, name]) => (
          <button key={k} aria-pressed={+k === day} aria-label={name} onClick={() => setDay(+k)} className="min-h-11 min-w-12 rounded-full bg-soft px-3 font-semibold aria-pressed:bg-ink aria-pressed:text-bg">
            {name.slice(0, 3)}
          </button>
        ))}
      </div>
      {classes.length ? (
        <ClassList classes={classes}>{(c) => <Button onClick={() => edit('class', c.id)} aria-label={`Edit ${c.name}`}>Edit</Button>}</ClassList>
      ) : (
        <Empty ready={ready}>No classes on {DAYS[day]}.</Empty>
      )}
      {list(data.classes).length > 0 && (
        <label className="mt-4 flex flex-wrap items-center gap-3">
          Last day of classes (optional)
          <input type="date" className="field w-auto" value={until} onChange={(e) => save('settings', 'timetable', { until: e.target.value })} />
        </label>
      )}
    </section>
  )
}

function Exam({ exam: e }) {
  const { now, patch, notify } = useStore()
  const { edit } = useDialog()
  const tick = useUnits()
  const [text, setText] = useState('')
  const units = e.units || []
  const add = async (ev) => {
    ev.preventDefault()
    const lines = text.split('\n').map((t) => t.trim()).filter(Boolean)
    if (lines.length && (await patch('tasks', e.id, { units: [...units, ...lines.map((t) => ({ t, d: '' }))] }))) setText('')
  }
  const remove = async (i) => {
    if (await patch('tasks', e.id, { units: units.filter((_, j) => j !== i) })) notify('Unit removed', () => patch('tasks', e.id, { units }))
  }
  return (
    <Item className="flex-wrap items-start">
      <DaysLeft now={now} date={e.date} tone="acad" />
      <div className="min-w-50 flex-1">
        <h3 className="wrap-anywhere">{e.title}</h3>
        <p className="text-sm text-mute">{fmtFull(e.date)}</p>
        <details>
          <summary className="min-h-11 py-2.5 font-semibold">{units.length ? `Units, ${units.filter((u) => u.d).length} of ${units.length} done` : 'Add units'}</summary>
          {units.map((u, i) => (
            <div key={i} className="flex items-center gap-1">
              <Unit done={u.d} onTick={() => tick(e, i)}>{u.t}</Unit>
              <button className="min-h-11 px-2 text-sm underline" onClick={() => remove(i)} aria-label={`Remove ${u.t}`}>Remove</button>
            </div>
          ))}
          <form onSubmit={add} className="grid justify-items-start gap-2 py-2">
            <label className="grid w-full gap-1 text-sm">
              Units or topics, one per line
              <textarea rows="3" className="field text-base" value={text} onChange={(ev) => setText(ev.target.value)} />
            </label>
            <Button type="submit" look="dark" disabled={!text.trim()}>Add units</Button>
          </form>
        </details>
      </div>
      <Button onClick={() => edit('task', e.id)} aria-label={`Edit ${e.title}`}>Edit</Button>
    </Item>
  )
}

export default function Study() {
  const { data, now, ready } = useStore()
  const { add } = useDialog()
  const [all, setAll] = useState(false)
  const plan = studyPlan(data, now)
  const list = exams(data, now)
  return (
    <div className="grid gap-10">
      <h1 className="-mb-4 text-[34px]">Study</h1>
      <Timetable />
      <FromPhoto />
      <section id="plan" className="scroll-mt-20">
        <Heading title="Study plan" />
        <p className="mb-3 text-mute">Your units are spread over the days before each exam. If you miss a day, the plan adjusts itself.</p>
        {plan.length ? (
          <div className="grid gap-5">
            {plan.slice(0, FEW).map(({ day, items }) => (
              <div key={day}>
                <h3 className="mb-1">{day === now ? 'Today' : fmtFull(day)}</h3>
                <StudyList items={items} />
              </div>
            ))}
            {plan.length > FEW && <p className="text-mute">The plan goes on until {fmtFull(plan.at(-1).day)}.</p>}
          </div>
        ) : (
          <Empty ready={ready}>Add units to an exam below to get a plan.</Empty>
        )}
      </section>
      <section>
        <Heading title="Exams"><Button onClick={() => add('academic')}>Add exam</Button></Heading>
        {list.length ? <List>{list.slice(0, all ? undefined : FEW).map((e) => <Exam key={e.id} exam={e} />)}</List> : <Empty ready={ready}>No exams saved.</Empty>}
        {list.length > FEW && !all && <Button className="mt-3" onClick={() => setAll(true)}>Show {list.length - FEW} more</Button>}
      </section>
    </div>
  )
}
