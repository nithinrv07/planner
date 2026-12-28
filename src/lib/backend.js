// Two places to keep documents, with the same functions:
//   listen({ onLoading, onLoad, onRow, onGone, onError }) -> stop
//   saveMany([{ c, id, data }]) -> rows, all or nothing
//   save(collection, id, data) -> row,  patch(collection, id, fields) -> row,  del(collection, id)
// A row is { collection, id, data, rev }. `rev` grows with every write.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_KEY
// Set when someone arrives from an email link that was already used or is too old.
export const linkError = new URLSearchParams(globalThis.location?.hash.slice(1)).get('error_description')
export const supabase = url && key ? createClient(url, key) : null

// Google sign-in only works once it is turned on in the Supabase project.
export const googleIsOn = () =>
  fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
    .then((r) => r.json())
    .then((s) => !!s.external?.google)
    .catch(() => false)

const KEY = 'planner:v1'

export function localBackend(storage = localStorage) {
  const read = () => JSON.parse(storage.getItem(KEY) || '{"rev":0,"rows":{}}')
  const write = (c, id, change) => {
    const s = read()
    const path = `${c}/${id}`
    const data = change(s.rows[path]?.data)
    s.rev += 1
    if (data) s.rows[path] = { collection: c, id, data, rev: s.rev }
    else delete s.rows[path]
    storage.setItem(KEY, JSON.stringify(s))
    return s.rows[path]
  }
  return {
    listen({ onLoading, onLoad }) {
      const load = () => {
        onLoading()
        onLoad(Object.values(read().rows))
      }
      const other = (e) => e.key === KEY && load()
      load()
      addEventListener('storage', other)
      return () => removeEventListener('storage', other)
    },
    save: async (c, id, data) => write(c, id, () => data),
    patch: async (c, id, fields) =>
      write(c, id, (old) => {
        if (!old) throw new Error('missing')
        return { ...old, ...fields }
      }),
    saveMany: async (items) => items.map((x) => write(x.c, x.id, () => x.data)),
    del: async (c, id) => void write(c, id, () => null),
  }
}

export function supabaseBackend(client, userId) {
  const cols = 'collection,id,data,rev'
  const check = ({ data, error }) => {
    if (error) throw error
    return data
  }
  const PAGE = 1000
  async function loadAll() {
    const rows = []
    for (;;) {
      const page = check(
        await client.from('docs').select(cols).order('collection').order('id').range(rows.length, rows.length + PAGE - 1),
      )
      rows.push(...page)
      if (page.length < PAGE) return rows
    }
  }
  return {
    listen({ onLoading, onLoad, onRow, onGone, onError }) {
      let live = true
      let running = false
      let again = false
      // One load at a time. A request made during a load runs right after it.
      const load = async () => {
        if (running) return void (again = true)
        running = true
        onLoading()
        try {
          const rows = await loadAll()
          if (live) onLoad(rows)
        } catch {
          if (live) onError()
        }
        running = false
        if (again && live) {
          again = false
          load()
        }
      }
      const back = () => document.visibilityState === 'visible' && load()
      load()
      const channel = client
        .channel('docs')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, (p) => {
          if (p.eventType !== 'DELETE') onRow(p.new)
          else if (p.old.user_id === userId) onGone(p.old.collection, p.old.id)
        })
        .subscribe((status) => status === 'SUBSCRIBED' && load())
      document.addEventListener('visibilitychange', back)
      addEventListener('online', load)
      return () => {
        live = false
        document.removeEventListener('visibilitychange', back)
        removeEventListener('online', load)
        client.removeChannel(channel)
      }
    },
    save: async (c, id, data) =>
      check(await client.from('docs').upsert({ user_id: userId, collection: c, id, data }).select(cols).single()),
    // One statement, so either everything is saved or nothing.
    saveMany: async (items) =>
      check(await client.from('docs').upsert(items.map((x) => ({ user_id: userId, collection: x.c, id: x.id, data: x.data }))).select(cols)),
    patch: async (c, id, fields) => {
      const rows = check(await client.rpc('patch_doc', { p_collection: c, p_id: id, p_fields: fields }))
      if (!rows.length) throw new Error('missing')
      return rows[0]
    },
    del: async (c, id) =>
      void check(await client.from('docs').delete().eq('user_id', userId).eq('collection', c).eq('id', id)),
  }
}
