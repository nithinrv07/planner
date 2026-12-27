// Sends one alert to the signed-in person's own devices.
import { createClient } from '@supabase/supabase-js'
import { sendPush } from '../server/push.js'

export async function POST(request) {
  const authorization = request.headers.get('authorization')
  if (!authorization) return Response.json({ error: 'not allowed' }, { status: 401 })
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const { data, error } = await client.from('push_subscriptions').select('endpoint,p256dh,auth').limit(10)
  if (error) return Response.json({ error: 'not allowed' }, { status: 401 })
  const message = { title: 'Alerts are working', body: 'Your planner can reach this device.', tag: 'test', url: '/#today' }
  const results = await Promise.all(data.map((s) => sendPush(s, message)))
  return Response.json({ sent: results.filter((r) => r === 'sent').length })
}
