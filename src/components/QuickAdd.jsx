import { useState } from 'react'
import { Mic } from './Mic.jsx'
import { Button } from './ui.jsx'

// `onAdd(text)` resolves to true once saved. The text stays put if saving fails.
export function QuickAdd({ label, placeholder, action, short, onAdd, mic }) {
  const [text, setText] = useState('')
  async function submit(e) {
    e.preventDefault()
    const sent = text
    if (sent.trim() && (await onAdd(sent.trim()))) setText((t) => (t === sent ? '' : t))
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <input
        className={`field field-bright flex-1 ${mic ? 'basis-full sm:basis-60' : ''}`}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {mic && <Mic label={label} look="glass" onText={(t) => setText((old) => `${old.trimEnd()} ${t}`.trim())} />}
      <Button type="submit" look="onDark" aria-label={short && action}>
        {short || action}
      </Button>
    </form>
  )
}
