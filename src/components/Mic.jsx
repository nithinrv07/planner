import { useEffect, useRef, useState } from 'react'
import { useStore } from '../lib/store.jsx'
import { Button } from './ui.jsx'

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
const LANGS = { 'ta-IN': 'தமிழ்', 'en-IN': 'English' }
const KEY = 'planner:mic'
export const canSpeak = !!Recognition

// Browsers listen for one language at a time, so the language is a choice.
export function Mic({ label, onText, look = 'dark' }) {
  const { notify } = useStore()
  const [on, setOn] = useState(false)
  const [heard, setHeard] = useState('')
  const [lang, setLang] = useState(() => localStorage.getItem(KEY) || 'ta-IN')
  const rec = useRef(null)
  const send = useRef(onText)
  useEffect(() => {
    send.current = onText
  })

  const stop = () => {
    const r = rec.current
    rec.current = null
    r?.stop()
    setOn(false)
    setHeard('')
  }
  useEffect(() => stop, [])

  function start() {
    const r = new Recognition()
    r.lang = lang
    r.interimResults = true
    r.onresult = (e) => {
      let partial = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript.trim()
        if (e.results[i].isFinal) text && send.current(text)
        else partial += text + ' '
      }
      if (rec.current === r) setHeard(partial)
    }
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return
      if (rec.current !== r) return
      stop()
      notify(e.error === 'not-allowed' ? 'The mic is not allowed here. You can keep typing' : 'The mic stopped. You can keep typing')
    }
    // It ends after each sentence, so carry on until Stop is pressed.
    r.onend = () => {
      if (rec.current !== r) return
      try {
        r.start()
      } catch {
        stop()
      }
    }
    rec.current = r
    try {
      r.start()
      setOn(true)
    } catch {
      stop()
      notify('The mic did not start. You can keep typing')
    }
  }

  if (!canSpeak) return null
  return (
    <span className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Language you will speak"
        className="field w-auto"
        value={lang}
        disabled={on}
        onChange={(e) => {
          setLang(e.target.value)
          localStorage.setItem(KEY, e.target.value)
        }}
      >
        {Object.entries(LANGS).map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </select>
      <Button look={look} className={on ? 'bg-trip! text-on!' : ''} onClick={on ? stop : start} aria-label={`${on ? 'Stop' : 'Speak'} ${label}`}>
        <svg viewBox="0 0 24 24" className="w-4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
        {on ? 'Stop' : 'Speak'}
      </Button>
      {heard && <span className="text-sm">{heard}</span>}
    </span>
  )
}
