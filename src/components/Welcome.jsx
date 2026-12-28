import { useEffect, useState } from 'react'
import { isTaskDone, todayTasks } from '../lib/calc.js'
import { SHORTEST, splashIsUp } from '../lib/splash.js'
import { useStore } from '../lib/store.jsx'

const greeting = (hour) => (hour < 4 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening')

// Opens out of the loading animation once, when the planner is ready. A tap skips it.
export function Welcome() {
  const { data, now, ready } = useStore()
  const [stage, setStage] = useState('waiting')
  useEffect(() => {
    if (!ready || !splashIsUp()) return
    const start = Math.max(0, SHORTEST - performance.now())
    const timers = [['open', 0], ['leaving', 2100], ['gone', 2450]].map(([s, ms]) => setTimeout(() => setStage((old) => (old === 'gone' ? old : s)), start + ms))
    return () => timers.forEach(clearTimeout)
  }, [ready])
  if (stage === 'waiting' || stage === 'gone') return null

  const name = data.settings.profile?.name
  const { rows, carried } = todayTasks(data, now)
  const left = rows.filter((t) => !isTaskDone(t, now)).length + carried.length
  return (
    <div
      role="status"
      onClick={() => setStage('gone')}
      className={`welcome fixed inset-0 z-60 grid place-content-center overflow-hidden bg-daily p-6 text-center text-on transition-[opacity,translate] duration-300 ease-in ${stage === 'leaving' ? 'pointer-events-none -translate-y-8 opacity-0' : ''}`}
    >
      <span className="absolute -top-20 -right-16 size-64 rounded-full bg-[#ff9d2e]" aria-hidden="true" />
      <p className="welcome-line relative text-xl font-semibold">{greeting(new Date().getHours())}{name && ','}</p>
      <p className="welcome-line relative font-head text-[clamp(48px,15vw,96px)] leading-none font-bold wrap-anywhere [animation-delay:.28s]">{name || 'Welcome back'}</p>
      <p className="welcome-line relative mt-3 text-lg [animation-delay:.42s]">
        {left ? `${left} thing${left > 1 ? 's' : ''} to do today` : 'Nothing waiting today'}
      </p>
    </div>
  )
}
