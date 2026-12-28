import { useState } from 'react'
import { Alerts } from '../components/Alerts.jsx'
import { Archive } from '../components/Archive.jsx'
import { DataTools } from '../components/DataTools.jsx'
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

export default function Settings() {
  return (
    <div className="grid gap-10">
      <h1 className="-mb-4 text-[34px]">Settings</h1>
      <Appearance />
      <Alerts />
      <DataTools />
      <Archive />
    </div>
  )
}
