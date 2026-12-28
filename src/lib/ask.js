// Calls the server for the signed-in person. An error carries the server's `code`.
import { supabase } from './backend.js'

export async function askServer(path, body) {
  const { data } = await supabase.auth.getSession()
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify(body),
  })
  const answer = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(answer.error || 'broken'), { code: answer.error || 'broken' })
  return answer
}
export const askCheck = (body) => askServer('/api/check', body)
