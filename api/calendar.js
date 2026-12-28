// The private calendar link from Settings. Google Calendar reads it with the key in the address.
import { createClient } from '@supabase/supabase-js'
import { calendarFeed } from '../server/calendar.js'
import { indianDay } from '../src/lib/reminders.js'
import { emptyDocs } from '../src/lib/state.js'

export async function GET(request) {
  const key = new URL(request.url).searchParams.get('key') || ''
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY, { auth: { persistSession: false } })
  const { data: docs, error } = await client.rpc('calendar_data', { p_token: key })
  if (error?.code === '28000') return new Response('This calendar link does not work any more.', { status: 404 })
  if (error) {
    console.error('calendar failed', error.code, error.message)
    return new Response('Try again later.', { status: 503 })
  }
  const data = emptyDocs()
  for (const d of docs) data[d.collection][d.id] = d.data
  return new Response(calendarFeed(data, indianDay(Date.now())), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' },
  })
}
