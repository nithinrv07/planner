import { useState } from 'react'
import { ClassList, StudyList } from '../components/StudyParts.jsx'
import { Diary } from '../components/Diary.jsx'
import { useDialog } from '../components/ItemDialog.jsx'
import { QuickAdd } from '../components/QuickAdd.jsx'
import { Button, CalendarLink, DaysLeft, Empty, Heading, Item, List, Tag, When } from '../components/ui.jsx'
import { attention, classesOn, dropTask, events, isRepeating, isTaskDone, lastDay, list, money, rupees, studyPlan, tickPatch, todayTasks } from '../lib/calc.js'
import { HOLIDAYS, TYPES } from '../lib/constants.js'
import { addDays, daysBetween, fmtFull, fmtLong } from '../lib/dates.js'
import { newId, useStore } from '../lib/store.jsx'

const REPEAT = { daily: 'every day', weekdays: 'weekdays', weekly: 'every week' }

function DayPanel() {
  const { data, now, ready, save, patch, notify } = useStore()
  const { edit } = useDialog()
  const { rows, carried } = todayTasks(data, now)
  const done = rows.filter((t) => isTaskDone(t, now)).length
  const tick = (t) => patch('tasks', t.id, tickPatch(t, now))
  const snooze = async (t) => {
    if (await patch('tasks', t.id, { date: addDays(now, 1), end: '', moves: (t.moves || 0) + 1 }))
      notify('Moved to tomorrow', () => patch('tasks', t.id, { date: t.date, end: t.end || '', moves: t.moves || 0 }))
  }
  const drop = async (t) => {
    if (await patch('tasks', t.id, dropTask(now))) notify('Moved to the archive', () => patch('tasks', t.id, { done: false, droppedOn: '' }))
  }
  const add = (title) => save('tasks', newId(), { title, type: 'daily', date: now, repeat: 'none', done: false, moves: 0 })

  return (
    <div className="relative overflow-hidden rounded-[28px] bg-daily p-6 text-on before:absolute before:-top-16 before:-right-12 before:size-48 before:rounded-full before:bg-[#ff9d2e] md:min-h-95">
      <div className="relative">
        <h1 className="text-[clamp(38px,6vw,52px)]">{fmtLong(now)}</h1>
        <p className="mt-1 mb-3.5 text-[#4d3c08]">
          {!ready ? 'Loading your planner' : rows.length ? `${done} of ${rows.length} done` : 'Nothing planned yet'}
        </p>
        <QuickAdd label="New task for today" placeholder="Add a task for today" action="Add" onAdd={add} />
        {carried.length > 0 && (
          <>
            <h3 className="mt-4 mb-1.5">Carried over</h3>
            <List className="divide-on/20 border-on/20">
              {carried.map((t) => (
                <Item key={t.id} className="flex-wrap">
                  <div className="min-w-40 flex-1">
                    <strong className="font-semibold wrap-anywhere">{t.title}</strong>
                    <p className="text-sm text-[#4d3c08]">
                      {(t.moves || 0) >= 3 ? `Moved ${t.moves} times. Still want to do it?` : `From ${fmtFull(t.date)}`}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button look="glass" onClick={() => tick(t)}>Done</Button>
                    <Button look="glass" onClick={() => snooze(t)}>Tomorrow</Button>
                    <Button look="glass" onClick={() => drop(t)}>Drop</Button>
                  </div>
                </Item>
              ))}
            </List>
          </>
        )}
        {rows.length > 0 && (
          <List className="mt-3 divide-on/20 border-on/20">
            {rows.map((t) => {
              const isDone = isTaskDone(t, now)
              const detail = [t.end > t.date && !isRepeating(t) && `until ${fmtFull(t.end)}`, t.time, isRepeating(t) && REPEAT[t.repeat]].filter(Boolean).join(', ')
              return (
                <Item key={t.id}>
                  <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={isDone}
                      onChange={() => tick(t)}
                      className="grid size-7.5 shrink-0 appearance-none place-items-center rounded-full border-[2.5px] border-on bg-white checked:bg-on checked:after:h-1.5 checked:after:w-3 checked:after:translate-x-px checked:after:-translate-y-px checked:after:-rotate-45 checked:after:border-b-3 checked:after:border-l-3 checked:after:border-white"
                    />
                    <span className={`wrap-anywhere ${isDone ? 'line-through opacity-65' : ''}`}>
                      {t.title} {detail && <span className="text-sm text-[#4d3c08]">{detail}</span>}
                    </span>
                  </label>
                  <Button look="glass" onClick={() => edit('task', t.id)} aria-label={`Edit ${t.title}`}>Edit</Button>
                </Item>
              )
            })}
          </List>
        )}
      </div>
    </div>
  )
}

const BigCard = ({ tone, title, big, children, onClick }) => (
  <button
    onClick={onClick}
    className={`tone-${tone} flex min-h-38 flex-col justify-between gap-2 rounded-[28px] bg-(--c) p-4 text-left text-(--t) md:px-5.5 md:py-5`}
  >
    <strong className="font-semibold">{title}</strong>
    <span className="font-head text-[38px] leading-none font-bold md:text-[clamp(40px,5vw,60px)]">{big}</span>
    <span className="wrap-anywhere">{children}</span>
  </button>
)

export default function Today({ go }) {
  const { data, now, ready } = useStore()
  const { edit } = useDialog()
  const [all, setAll] = useState(false)
  const deadlines = events(data, now).filter((e) => lastDay(e) >= now && e.type !== 'daily')
  const next = deadlines[0]
  const days = next && Math.max(0, daysBetween(now, next.date))
  const m = money(data, now)
  const alerts = attention(data, now)
  const classes = classesOn(data, now)
  const study = studyPlan(data, now).find((p) => p.day === now)?.items || []

  return (
    <div className="grid gap-8">
      <div className="grid gap-3.5 md:grid-cols-[1.5fr_1fr]">
        <DayPanel />
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-1 md:grid-rows-2">
          <BigCard tone={next?.type || 'hack'} title="Next up" big={next ? (days ? `${days} day${days > 1 ? 's' : ''}` : 'Today') : 'Clear'} onClick={() => go('calendar')}>
            {next ? next.title : ready ? 'No deadlines saved' : 'Loading'}
          </BigCard>
          <BigCard tone="money" title="Safe to spend today" big={m.hasBudget ? rupees(m.safe) : '₹'} onClick={() => go('money')}>
            {!ready ? 'Loading' : !m.hasBudget ? 'Set your monthly budget' : m.left < 0 ? `${rupees(-m.left)} over budget` : `${rupees(m.left)} left this month`}
          </BigCard>
        </div>
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <section>
          <Heading title="Next deadlines" />
          {deadlines.length ? (
            <List>
              {deadlines.slice(0, 3).map((e, i) => (
                <Item key={i}>
                  <DaysLeft now={now} date={e.date} tone={e.type} />
                  <div className="min-w-0 flex-1">
                    <strong className="font-semibold wrap-anywhere">{e.title}</strong>
                    <When event={e} />
                    <CalendarLink event={e} />
                  </div>
                  <Button onClick={() => edit(e.kind, e.id)} aria-label={`Edit ${e.title}`}>Edit</Button>
                </Item>
              ))}
            </List>
          ) : (
            <Empty ready={ready}>No deadlines saved. Add one with the plus button.</Empty>
          )}
        </section>
        <section>
          <Heading title="Needs attention" />
          {alerts.length ? (
            <List>
              {alerts.slice(0, all ? undefined : 4).map((a, i) => (
                <Item key={i}>
                  <Tag tone={a.type}>{TYPES[a.type] || 'Ideas'}</Tag>
                  <div className="min-w-0 flex-1">
                    <strong className="font-semibold wrap-anywhere">{a.title}</strong>
                    <p className="text-sm wrap-anywhere text-mute">{a.sub}</p>
                  </div>
                  <Button onClick={() => (a.kind === 'ideas' ? go('ideas') : edit(a.kind, a.id))} aria-label={`Open ${a.title}`}>Open</Button>
                </Item>
              ))}
            </List>
          ) : (
            <Empty ready={ready}>Nothing needs you right now.</Empty>
          )}
          {alerts.length > 4 && !all && <Button className="mt-2.5" onClick={() => setAll(true)}>Show {alerts.length - 4} more</Button>}
        </section>
      </div>
      <div className="grid gap-8 md:grid-cols-2">
        <section>
          <Heading title="Classes today"><Button onClick={() => go('study')}>Timetable</Button></Heading>
          {classes.length ? <ClassList classes={classes} live /> : (
            <Empty ready={ready}>{!list(data.classes).length ? 'Add your timetable to see your classes here.' : HOLIDAYS[now] ? `Holiday: ${HOLIDAYS[now]}` : 'No classes today.'}</Empty>
          )}
        </section>
        <section>
          <Heading title="Study today"><Button onClick={() => go('study', 'plan')}>Study plan</Button></Heading>
          {study.length ? <StudyList items={study} /> : <Empty ready={ready}>Nothing to study today. Add units to an exam to get a plan.</Empty>}
        </section>
      </div>
      <Diary />
    </div>
  )
}
