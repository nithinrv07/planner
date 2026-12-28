import { useEffect, useState } from 'react'
import { duration } from '../lib/calc.js'
import { clock } from '../lib/reminders.js'
import { useStore } from '../lib/store.jsx'
import { Item, List, Tag } from './ui.jsx'

function useClock() {
  const read = () => new Date().toTimeString().slice(0, 5)
  const [time, setTime] = useState(read)
  useEffect(() => {
    const t = setInterval(() => setTime(read()), 30000)
    return () => clearInterval(t)
  }, [])
  return time
}

// `live` marks the class that is on now and fades the ones that are over.
export function ClassList({ classes, live, children }) {
  const time = useClock()
  return (
    <List>
      {classes.map((c) => {
        const on = live && c.start <= time && time < c.end
        return (
          <Item key={c.id}>
            <div className={`min-w-0 flex-1 ${live && c.end <= time ? 'opacity-60' : ''}`}>
              <strong className="font-semibold wrap-anywhere">{c.name}</strong> {on && <Tag tone="acad">Now</Tag>}
              <p className="text-sm text-mute">{clock(c.start)} to {clock(c.end)}{c.room && `, ${c.room}`}</p>
              {c.free > 0 && <p className="text-sm font-semibold">Then {duration(c.free)} free</p>}
            </div>
            {children?.(c)}
          </Item>
        )
      })}
    </List>
  )
}

export function useUnits() {
  const { now, patch } = useStore()
  // `d` is the day a unit was finished, so the plan knows what was done today.
  return (exam, i) => patch('tasks', exam.id, { units: exam.units.map((u, j) => (j === i ? { ...u, d: u.d ? '' : now } : u)) })
}

export const Unit = ({ done, onTick, children, sub }) => (
  <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
    <input type="checkbox" className="size-5.5 shrink-0 accent-ink" checked={!!done} onChange={onTick} />
    <span className={`min-w-0 wrap-anywhere ${done ? 'line-through opacity-65' : ''}`}>
      {children}
      {sub && <span className="block text-sm text-mute">{sub}</span>}
    </span>
  </label>
)

export function StudyList({ items }) {
  const tick = useUnits()
  return (
    <List>
      {items.map((u) => (
        <Item key={`${u.exam.id}/${u.i}`}>
          <Unit done={u.done} onTick={() => tick(u.exam, u.i)} sub={u.exam.title}>{u.t}</Unit>
        </Item>
      ))}
    </List>
  )
}
