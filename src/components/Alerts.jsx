import { useEffect, useState } from 'react'
import { alertStatus, sendTest, turnOff, turnOn } from '../lib/alerts.js'
import { useStore } from '../lib/store.jsx'
import { Button } from './ui.jsx'

const TEXT = {
  on: 'On for this device. You get alerts for deadlines, ticket booking and tasks with a time.',
  off: 'Get deadlines, ticket booking and timed tasks on this device, even when the planner is closed.',
  blocked: "Alerts are blocked. Allow notifications for this site in your browser's settings, then reload.",
  install: 'On an iPhone or iPad, first add the planner to your home screen and open it from there.',
  error: 'The planner could not check alerts. Reload the page to try again.',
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
    <section className="mt-10 rounded-[28px] bg-soft p-5.5">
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
    </section>
  )
}
