import { useEffect, useState } from 'react'
import { googleIsOn, linkError, supabase } from '../lib/backend.js'
import { hideSplash } from '../lib/splash.js'
import { Button } from './ui.jsx'

export function SignIn() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState(linkError ? 'That sign-in link was already used or has expired. Send a new one and open the latest email.' : '')
  const [busy, setBusy] = useState(false)
  const [google, setGoogle] = useState(false)
  useEffect(() => {
    hideSplash()
    googleIsOn().then(setGoogle)
  }, [])
  const redirect = window.location.origin

  async function sendLink(e) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } })
    setBusy(false)
    setMessage(error ? `The link was not sent: ${error.message}` : 'Check your email and open the link on this device.')
  }
  async function withGoogle() {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect } })
    if (error) setMessage(`Google sign-in did not start: ${error.message}`)
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="grid w-full max-w-md gap-4 rounded-[28px] bg-daily p-6 text-on">
        <h1 className="text-[42px]">Your planner</h1>
        {google && <Button look="onDark" onClick={withGoogle}>Continue with Google</Button>}
        <form onSubmit={sendLink} className="grid gap-2">
          <label className="grid gap-1 font-semibold">
            {google ? 'Or get a sign-in link by email' : 'Get a sign-in link by email'}
            <input type="email" required autoComplete="email" className="field field-bright font-normal" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <Button type="submit" look={google ? 'glass' : 'onDark'} disabled={busy}>{busy ? 'Sending' : 'Send link'}</Button>
        </form>
        <p role="status">{message}</p>
      </div>
    </main>
  )
}
