import { useEffect, useRef, useState } from 'react'
import { fmt } from '../lib/dates.js'
import { indianDay } from '../lib/reminders.js'

const HIGH = 210
const PAD = { top: 10, right: 12, bottom: 26, left: 44 }
const dayOf = (c) => fmt(indianDay(Date.parse(c.ended)))

// Planned against actual progress, one point for each finished check, oldest first.
export function ProgressChart({ checks }) {
  const box = useRef(null)
  const [width, setWidth] = useState(0)
  const [at, setAt] = useState(null)
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [])
  const times = checks.map((c) => Date.parse(c.ended))
  const last = checks.length - 1
  const i = Math.min(at ?? last, last)
  const x = (n) => PAD.left + ((times[n] - times[0]) / (times[last] - times[0] || 1)) * (width - PAD.left - PAD.right)
  const y = (percent) => PAD.top + (1 - percent / 100) * (HIGH - PAD.top - PAD.bottom)
  const line = (key) => checks.map((c, n) => `${n ? 'L' : 'M'}${x(n).toFixed(1)} ${y(c[key] || 0).toFixed(1)}`).join('')
  const nearest = (e) => {
    const px = e.clientX - box.current.getBoundingClientRect().left
    setAt(checks.reduce((best, _, n) => (Math.abs(x(n) - px) < Math.abs(x(best) - px) ? n : best), 0))
  }
  const keys = (e) => {
    const n = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: last }[e.key]
    if (n === undefined) return
    e.preventDefault()
    setAt(Math.max(0, Math.min(last, n)))
  }
  const c = checks[i]
  const says = `${dayOf(c)}: actual ${c.percent}%, planned ${c.planned || 0}%`
  return (
    <div className="grid gap-3">
      <p className="flex flex-wrap items-center gap-x-5 gap-y-1" aria-hidden="true">
        <span className="text-mute">{dayOf(c)}</span>
        <span className="flex items-center gap-2"><svg width="22" height="4"><path d="M0 2H22" className="stroke-actual" strokeWidth="3" /></svg><strong className="font-semibold">{c.percent}%</strong> actual</span>
        <span className="flex items-center gap-2"><svg width="22" height="4"><path d="M0 2H22" className="stroke-mute" strokeWidth="2" strokeDasharray="6 4" /></svg><strong className="font-semibold">{c.planned || 0}%</strong> planned</span>
      </p>
      <div ref={box} className="touch-pan-y" onPointerMove={nearest} onPointerDown={nearest} onPointerLeave={() => setAt(null)}>
        {width > 0 && (
          <svg width={width} height={HIGH} tabIndex="0" role="slider" aria-label="Progress at each check" aria-valuemin="0" aria-valuemax={last} aria-valuenow={i} aria-valuetext={says} onKeyDown={keys} onBlur={() => setAt(null)} className="block rounded-lg">
            {[0, 50, 100].map((p) => (
              <g key={p}>
                <path d={`M${PAD.left} ${y(p)}H${width - PAD.right}`} className="stroke-line" />
                <text x={PAD.left - 8} y={y(p) + 5} textAnchor="end" className="fill-mute text-sm">{p}%</text>
              </g>
            ))}
            <path d={`M${x(i)} ${PAD.top}V${HIGH - PAD.bottom}`} className="stroke-mute" />
            <path d={line('planned')} className="fill-none stroke-mute" strokeWidth="2" strokeDasharray="6 4" strokeLinejoin="round" />
            <path d={line('percent')} className="fill-none stroke-actual" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={x(i)} cy={y(c.planned || 0)} r="4.5" className="fill-mute stroke-bg" strokeWidth="2" />
            <circle cx={x(i)} cy={y(c.percent)} r="5.5" className="fill-actual stroke-bg" strokeWidth="2" />
            <text x={PAD.left} y={HIGH - 6} className="fill-mute text-sm">{dayOf(checks[0])}</text>
            {dayOf(checks[0]) !== dayOf(checks[last]) && <text x={width - PAD.right} y={HIGH - 6} textAnchor="end" className="fill-mute text-sm">{dayOf(checks[last])}</text>}
          </svg>
        )}
      </div>
    </div>
  )
}
