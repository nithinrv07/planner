// The planner's data of the person who sent a request. Their own sign-in is used, so the
// database's owner-only rule applies, and every query also names them.
import { createClient } from '@supabase/supabase-js'

function store(client, userId) {
  const cols = 'collection,id,data,rev'
  const ok = ({ data, error }) => {
    if (error) throw Object.assign(new Error(error.message), { code: error.code })
    return data
  }
  const mine = () => client.from('docs').select(cols).eq('user_id', userId)
  return {
    get: async (c, id) => ok(await mine().eq('collection', c).eq('id', id))[0],
    of: async (c, project) => ok(await mine().eq('collection', c).eq('data->>project', project)),
    insert: async (c, id, data) => ok(await client.from('docs').insert({ user_id: userId, collection: c, id, data }).select(cols))[0],
    // Only if nobody changed the row in the meantime.
    update: async (row, data) =>
      ok(await client.from('docs').update({ data }).eq('user_id', userId).eq('collection', row.collection).eq('id', row.id).eq('rev', row.rev).select(cols))[0],
    saveAll: async (rows) => ok(await client.from('docs').upsert(rows.map((r) => ({ user_id: userId, collection: r.collection, id: r.id, data: r.data }))).select(cols)),
  }
}

// null when nobody is signed in
export async function signedIn(request) {
  const authorization = request.headers.get('authorization') || ''
  const token = authorization.replace(/^Bearer /, '')
  if (!token) return null
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: authorization } } })
  const { data, error } = await client.auth.getUser(token)
  return error || !data.user ? null : store(client, data.user.id)
}
export const withId = (rows) => rows.map((r) => ({ ...r.data, id: r.id }))
