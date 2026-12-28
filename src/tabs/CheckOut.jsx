import { useEffect, useState } from 'react'
import { Button, DaysLeft, Empty, Heading, Item, List } from '../components/ui.jsx'
import { supabase } from '../lib/backend.js'
import { checkout, checkoutProject } from '../lib/calc.js'
import { fmtFull } from '../lib/dates.js'
import { mailScript } from '../lib/mail-script.js'
import { useStore } from '../lib/store.jsx'

const linkLook = 'inline-flex min-h-11 items-center rounded-full bg-soft px-4 py-1.5 font-semibold'
const FILTERS = { all: 'All', hackathon: 'Hackathons', contest: 'Other contests' }

function Find({ find: x }) {
  const { now, save, patch, del, notify } = useStore()
  const add = async () => {
    const id = `mail-${x.id}`
    if (!(await save('projects', id, checkoutProject(x, now)))) return
    await patch('checkout', x.id, { state: 'added' })
    notify('Added to your hackathons', async () => {
      if (await patch('checkout', x.id, { state: 'new' })) del('projects', id)
    })
  }
  const skip = async () => {
    if (await patch('checkout', x.id, { state: 'skipped', skippedOn: now })) notify('Skipped', () => patch('checkout', x.id, { state: 'new', skippedOn: '' }))
  }
  const date = x.deadline || x.event
  const facts = [x.prize && `Prize ${x.prize}`, x.team && `Team ${x.team.replace(/^individual or team\s*/i, '')}`, x.mode && x.mode[0].toUpperCase() + x.mode.slice(1), x.years && `Years ${x.years}`, x.by && `By ${x.by}`]
  return (
    <Item className="flex-wrap items-start">
      {date ? (
        <DaysLeft now={now} date={date} tone="hack" />
      ) : (
        <span className="min-w-16 shrink-0 rounded-2xl bg-soft px-1.5 py-3 text-center text-sm leading-tight font-semibold">No<br />date</span>
      )}
      <div className="min-w-50 flex-1">
        <h3 className="text-lg wrap-anywhere">{x.name}</h3>
        <p className="font-semibold">
          {x.deadline ? `Register by ${fmtFull(x.deadline)}` : x.event ? 'No deadline in the email' : 'No dates in the email, so check the website'}
          {x.event && `. Event ${fmtFull(x.event)}${x.eventEnd ? ` to ${fmtFull(x.eventEnd)}` : ''}`}
        </p>
        <p className="text-sm text-mute">{facts.filter(Boolean).join(' · ')}</p>
        {x.about && (
          <details>
            <summary className="min-h-8">Read more</summary>
            <p className="wrap-anywhere">{x.about}</p>
          </details>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button look="dark" onClick={add} aria-label={`Add ${x.name} to my planner`}>Add to planner</Button>
          <Button onClick={skip} aria-label={`Skip ${x.name}`}>Skip</Button>
          {x.link?.startsWith('https://') && <a className={linkLook} href={x.link} target="_blank" rel="noopener noreferrer" aria-label={`Website of ${x.name}`}>Website</a>}
          <a className={linkLook} href={`https://mail.google.com/mail/#all/${x.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Email about ${x.name}`}>Email</a>
        </div>
      </div>
    </Item>
  )
}

function Connect() {
  const { notify } = useStore()
  const [link, setLink] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!supabase) return
    supabase.rpc('mail_link').single().then(({ data, error }) => (error ? setFailed(true) : setLink(data)))
  }, [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(mailScript(location.origin, link.token))
      notify('Script copied')
    } catch {
      notify('Your browser did not allow copying. Try another browser')
    }
  }
  if (!supabase) return <p className="mb-4 rounded-[28px] bg-soft p-5.5">Gmail can be connected once the planner is signed in to Supabase.</p>
  if (failed) return <p className="mb-4 rounded-[28px] bg-soft p-5.5">The planner could not check the Gmail connection. Reload the page to try again.</p>
  if (!link) return null
  const on = !!link.last_at
  return (
    <details open={!on} className="mb-4 rounded-[28px] bg-soft p-5.5">
      <summary className="min-h-8 font-semibold">
        {on ? `Gmail last checked ${new Date(link.last_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Connect Gmail'}
      </summary>
      <p className="mt-2">Do this once, on a laptop, signed in to the Google account that gets your college mail.</p>
      <ol className="my-3 list-decimal space-y-2 pl-5">
        <li><Button look="dark" onClick={copy}>Copy the script</Button></li>
        <li>Open <a className="font-semibold underline" href="https://script.google.com/create" target="_blank" rel="noopener noreferrer">a new Google script</a>, delete what is there, paste, and save.</li>
        <li>Press Run, then allow access. When the log says "Done", come back here.</li>
      </ol>
      <p className="text-sm text-mute">
        It checks every hour for contest emails sent from your college's addresses. Google will ask for full Gmail access because it has no smaller choice here. The script only reads. The planner keeps the name, dates, prize and link, not the email. Do not share the script, because it holds your key. To stop, delete it at script.google.com.
      </p>
    </details>
  )
}

export default function CheckOut() {
  const { data, now, ready } = useStore()
  const [show, setShow] = useState('all')
  const all = checkout(data, now)
  const of = (k) => (k === 'all' ? all : all.filter((x) => x.kind === k))
  const shown = of(show)
  return (
    <div className="grid gap-8">
      <section>
        <Heading title={<h1 className="text-[34px]">Check out</h1>} />
        <p className="mb-3 text-mute">Hackathons and contests from your college mail, closing soonest first. Closed ones leave by themselves.</p>
        <Connect />
        <div className="mb-3.5 flex flex-wrap gap-2">
          {Object.entries(FILTERS).map(([k, label]) => (
            <button key={k} aria-pressed={show === k} onClick={() => setShow(k)} className="min-h-11 rounded-full bg-soft px-3.5 font-semibold aria-pressed:bg-ink aria-pressed:text-bg">
              {label} {of(k).length}
            </button>
          ))}
        </div>
        {shown.length ? <List>{shown.map((x) => <Find key={x.id} find={x} />)}</List> : <Empty ready={ready}>Nothing to check out right now.</Empty>}
      </section>
    </div>
  )
}
