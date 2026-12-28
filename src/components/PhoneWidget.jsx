import { useState } from 'react'
import { supabase } from '../lib/backend.js'
import { useStore } from '../lib/store.jsx'
import { Button } from './ui.jsx'

export function PhoneWidget() {
  const { notify } = useStore()
  const [busy, setBusy] = useState(false)
  if (!supabase) return null
  const link = async (fresh) => {
    if (fresh && !confirm('Make a new link? The old one stops working, so you will need to add the new one to Google Calendar.')) return
    setBusy(true)
    const { data, error } = await supabase.rpc('calendar_link', { p_new: fresh })
    setBusy(false)
    if (error) return notify('The link could not be made. Try again')
    try {
      await navigator.clipboard.writeText(`${location.origin}/api/calendar?key=${data}`)
      notify(fresh ? 'New link copied' : 'Link copied')
    } catch {
      notify('Your browser did not allow copying. Press the button again')
    }
  }
  return (
    <section>
      <h2>Home screen widget</h2>
      <p className="text-mute">Shows your tasks, exams, deadlines and trips in Google Calendar's widget.</p>
      <ol className="my-3 list-decimal space-y-2 pl-5">
        <li><Button look="dark" disabled={busy} onClick={() => link(false)}>Copy my calendar link</Button></li>
        <li>On a laptop, open <a className="font-semibold underline" href="https://calendar.google.com/calendar/r/settings/addbyurl" target="_blank" rel="noopener noreferrer">Google Calendar, From URL</a>, paste the link and press "Add calendar".</li>
        <li>On your phone, open Google Calendar and tick "Planner" in its menu. If it is missing, open its Settings, tap Planner and turn on Sync.</li>
        <li>Hold an empty spot on the Home screen, tap Widgets, and add Google Calendar's Schedule widget.</li>
      </ol>
      <p className="text-sm text-mute">
        Google decides when to refresh, so a change can take up to a day to show. Anyone with the link can see these titles and dates, so keep it private. Notes, money and diary are never in it.{' '}
        <button className="block min-h-11 underline" disabled={busy} onClick={() => link(true)}>Make a new link</button>
      </p>
    </section>
  )
}
