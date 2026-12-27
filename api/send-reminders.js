// Called by the database every 5 minutes (see supabase/reminders.sql).
// The database checks the token itself, so no database password is kept here.
import { createClient } from '@supabase/supabase-js'
import { deliver } from '../server/deliver.js'
import { sendPush } from '../server/push.js'

export async function POST(request) {
  const token = request.headers.get('x-planner-token')
  if (!token) return Response.json({ error: 'not allowed' }, { status: 401 })
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY, { auth: { persistSession: false } })
  const rpc = async (name, args) => {
    const { data, error } = await client.rpc(name, { p_token: token, ...args })
    if (error) throw error
    return data
  }
  try {
    return Response.json({ sent: await deliver({ rpc, send: sendPush }) })
  } catch (e) {
    if (e.code === '28000') return Response.json({ error: 'not allowed' }, { status: 401 })
    console.error('reminders failed', e.code, e.message)
    return Response.json({ error: 'failed' }, { status: 500 })
  }
}
