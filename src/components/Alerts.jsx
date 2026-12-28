import { useEffect, useState } from 'react'
import { alertStatus, sendTest, turnOff, turnOn } from '../lib/alerts.js'
import { MORNING_AT } from '../lib/reminders.js'
import { useStore } from '../lib/store.jsx'
import { Button } from './ui.jsx'

const TEXT = {
  on: 'On for this device. You get alerts for deadlines, ticket booking and tasks with a time.',
  off: 'Get deadlines, ticket booking and timed tasks on this device, even when the planner is closed.',
  blocked: "Alerts are blocked. Allow notifications for this site in your browser's settings, then reload.",
  install: 'On an iPhone or iPad, first add the planner to your home screen and open it from there.',
  error: 'The planner could not check alerts. Reload the page to try again.',
}

function Choices() {
  const { data, ready, save } = useStore()
  const now = { morning: MORNING_AT, contests: true, ...data.settings.alerts }
  const set = (fields) => save('settings', 'alerts', { ...now, ...fields })
  const box = 'flex min-h-11 cursor-pointer items-center gap-3'
  return (
    <fieldset disabled={!ready} className="mt-4 grid gap-1 border-t-[1.5px] border-line pt-3">
      <legend className="sr-only">What to send</legend>
      <label className={box}>
        <input type="checkbox" className="size-5.5 accent-ink" checked={!!now.morning} onChange={() => set({ morning: now.morning ? '' : MORNING_AT })} />
        Morning summary
      </label>
      {now.morning && (
        <label className="flex items-center gap-3 pl-8.5">
          Send it at
          <input type="time" className="field w-auto" value={now.morning} onChange={(e) => e.target.value && set({ morning: e.target.value })} />
        </label>
      )}
      <label className={box}>
        <input type="checkbox" className="size-5.5 accent-ink" checked={!!now.contests} onChange={() => set({ contests: !now.contests })} />
        New contests, and 2 days before they close
      </label>
    </fieldset>
  )
}

export function Alerts() {
  const { notify } = useStore()
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    alertStatus().then(setStatus, () => setStatus('error'))
  }, [])

  const run = async (action, failed) => {
    setBusy(true)
    try {
      await action()
    } catch {
      notify(failed)
    }
    setBusy(false)
  }
  const test = async () => notify((await sendTest()) ? 'Test alert sent' : 'No alert was sent. Turn alerts off and on again')

  if (!status || status === 'unsupported') return null
  return (
    <section className="rounded-[28px] bg-soft p-5.5">
      <h2>Phone alerts</h2>
      <p className="mt-1 text-mute">{TEXT[status]}</p>
      <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
        {status === 'off' && (
          <Button look="dark" disabled={busy} onClick={() => run(async () => setStatus(await turnOn()), 'Alerts did not turn on. Try again')}>
            {busy ? 'Turning on' : 'Turn on alerts'}
          </Button>
        )}
        {status === 'on' && (
          <>
            <Button look="card" disabled={busy} onClick={() => run(test, 'The test alert was not sent. Try again')}>Send a test alert</Button>
            <Button look="card" disabled={busy} onClick={() => run(async () => setStatus(await turnOff()), 'Alerts did not turn off. Try again')}>Turn off</Button>
          </>
        )}
      </div>
      {status === 'on' && <Choices />}
    </section>
  )
}
