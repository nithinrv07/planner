import { digests, reminders } from '../src/lib/reminders.js'
import { emptyDocs } from '../src/lib/state.js'
import { toMessage } from './push.js'

// Looks back half an hour, so a missed run is made up without sending old news.
const LOOK_BACK = 30 * 60e3

// `rpc(name, args)` talks to the database, `send(sub, message)` to one device.
export async function deliver({ rpc, send, now = Date.now() }) {
  let sent = 0
  for (const { user_id, docs, subs } of await rpc('reminder_data', {})) {
    const data = emptyDocs()
    for (const d of docs) if (data[d.collection]) data[d.collection][d.id] = d.data
    const due = [...reminders(data, now - LOOK_BACK, now), ...digests(data, now - LOOK_BACK, now)]
    if (!due.length) continue

    // Claiming first means two overlapping runs cannot send the same alert twice.
    const claimed = new Set(await rpc('claim_reminders', { p_user: user_id, p_keys: due.map((r) => r.key) }))
    const gone = new Set()
    const retry = []
    for (const r of due.filter((x) => claimed.has(x.key))) {
      const live = subs.filter((s) => !gone.has(s.endpoint))
      const results = await Promise.all(live.map((s) => send(s, toMessage(r))))
      results.forEach((x, i) => x === 'gone' && gone.add(live[i].endpoint))
      if (results.includes('sent')) sent++
      else if (results.includes('failed')) retry.push(r.key)
    }
    if (retry.length || gone.size) await rpc('finish_reminders', { p_user: user_id, p_retry: retry, p_gone: [...gone] })
  }
  return sent
}
