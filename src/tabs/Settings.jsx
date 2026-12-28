import { useState } from 'react'
import { Alerts } from '../components/Alerts.jsx'
import { Archive } from '../components/Archive.jsx'
import { PhoneWidget } from '../components/PhoneWidget.jsx'
import { DataTools } from '../components/DataTools.jsx'
import { Button } from '../components/ui.jsx'
import { useStore } from '../lib/store.jsx'
import { THEMES, savedTheme, setTheme } from '../lib/theme.js'

function Appearance() {
  const [theme, setChoice] = useState(savedTheme)
  const choose = (t) => {
    setTheme(t)
    setChoice(t)
  }
  return (
    <section>
      <h2>Light or dark</h2>
      <p className="mb-3 text-mute">Auto follows your phone or laptop. Your choice is kept on this device.</p>
      <div role="group" aria-label="Light or dark" className="grid max-w-md grid-cols-3 gap-1.5 rounded-3xl bg-soft p-1.5">
        {Object.entries(THEMES).map(([k, label]) => (
          <button key={k} aria-pressed={theme === k} onClick={() => choose(k)} className="min-h-12 rounded-[18px] px-1.5 font-semibold aria-pressed:bg-ink aria-pressed:text-bg">
            {label}
          </button>
        ))}
      </div>
    </section>
  )
}

function Name() {
  const { data, ready, save, notify } = useStore()
  const saved = data.settings.profile?.name || ''
  const [typed, setTyped] = useState(null) // null until it is changed here
  const submit = async (e) => {
    e.preventDefault()
    const name = (typed ?? saved).trim()
    if (await save('settings', 'profile', { ...data.settings.profile, name })) {
      setTyped(null)
      notify('Name saved')
    }
  }
  return (
    <form onSubmit={submit}>
      <label className="grid max-w-md gap-1">
        <span className="font-head text-2xl leading-tight font-bold">Your name</span>
        <span className="text-mute">Used in the welcome when the planner opens.</span>
        <span className="mt-2 flex gap-2">
          <input className="field" maxLength={30} autoComplete="given-name" disabled={!ready} value={typed ?? saved} onChange={(e) => setTyped(e.target.value)} />
          <Button type="submit" look="dark" disabled={!ready}>Save</Button>
        </span>
      </label>
    </form>
  )
}

export default function Settings() {
  return (
    <div className="grid grid-cols-1 gap-10">
      <h1 className="-mb-4 text-[34px]">Settings</h1>
      <Name />
      <Appearance />
      <Alerts />
      <PhoneWidget />
      <DataTools />
      <Archive />
    </div>
  )
}
