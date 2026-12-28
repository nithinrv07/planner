// Calls api/check.js for the signed-in person.
import { supabase } from './backend.js'

export async function askCheck(body) {
  const { data } = await supabase.auth.getSession()
  const r = await fetch('/api/check', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify(body),
  })
  const answer = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(answer.error || 'broken'), { code: answer.error || 'broken' })
  return answer
}
