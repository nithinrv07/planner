// Takes contest emails from the person's own Google script (see src/lib/mail-script.js).
// The emails are read here and not kept. The database checks the token.
import { createClient } from '@supabase/supabase-js'
import { parseMail } from '../server/mail.js'

export async function POST(request) {
  const { token, mails } = await request.json().catch(() => ({}))
  if (typeof token !== 'string' || !Array.isArray(mails)) return Response.json({ error: 'not allowed' }, { status: 401 })
  const text = (x) => (typeof x === 'string' ? x : '')
  const now = Date.now()
  const rows = mails
    .slice(0, 50)
    .map((m) => parseMail({ id: text(m?.id), subject: text(m?.subject).slice(0, 300), date: text(m?.date), body: text(m?.body) }))
    .filter(Boolean)
    .map((r) => ({ ...r, data: { ...r.data, found: now } })) // for the "new contests" alert
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY, { auth: { persistSession: false } })
  const { data, error } = await client.rpc('add_checkout', { p_token: token, p_rows: rows })
  if (error?.code === '28000') return Response.json({ error: 'not allowed' }, { status: 401 })
  if (error) {
    console.error('mail failed', error.code, error.message)
    return Response.json({ error: 'failed' }, { status: 500 })
  }
  return Response.json({ added: data })
}
