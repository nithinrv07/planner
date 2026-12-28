// Stand-ins for the database, GitHub and the AI service.
export function fakeClient(db) {
  const at = (r, col) => (col === 'data->>project' ? r.data.project : r[col])
  const copy = (r) => structuredClone(r)
  const clash = (r) => r.collection === 'checks' && r.data.state === 'running' && db.rows.some((o) => o !== r && o.id !== r.id && o.user_id === r.user_id && o.collection === 'checks' && o.data.project === r.data.project && o.data.state === 'running')
  const from = () => {
    const filters = []
    let run = (hit) => hit
    const q = {
      select: () => q,
      eq: (col, v) => (filters.push((r) => at(r, col) === v), q),
      insert: (row) => ((run = () => {
        if (clash(row)) throw { code: '23505', message: 'taken' }
        const r = { ...copy(row), rev: ++db.rev }
        db.rows.push(r)
        return [r]
      }), q),
      update: ({ data }) => ((run = (hit) => hit.map((r) => Object.assign(r, { data: copy(data), rev: ++db.rev }))), q),
      upsert: (rows) => ((run = () => {
        if (db.failSave) throw { code: 'x', message: 'down' }
        return rows.map((n) => {
          const old = db.rows.find((r) => r.user_id === n.user_id && r.collection === n.collection && r.id === n.id)
          const r = Object.assign(old || {}, copy(n), { rev: ++db.rev })
          if (!old) db.rows.push(r)
          return r
        })
      }), q),
      then: (done, fail) => {
        try {
          // Row-level security: other people's rows do not exist.
          const hit = db.rows.filter((r) => r.user_id === db.user && filters.every((f) => f(r)))
          return Promise.resolve({ data: run(hit).map(copy) }).then(done, fail)
        } catch (error) {
          return Promise.resolve({ data: null, error }).then(done, fail)
        }
      },
    }
    return q
  }
  return { from, auth: { getUser: async (t) => (t === 'none' ? { data: {}, error: 'x' } : { data: { user: { id: (db.user = t) } } }) } }
}

// `git.commits` maps a commit to { path: text }. `ask(body)` answers for the AI.
export const fakeFetch = (git, ask) => async (url, options) => {
  const json = (x, status = 200) => new Response(JSON.stringify(x), { status })
  const u = decodeURIComponent(url)
  git.calls.push(u)
  if (u.includes('googleapis')) {
    const answer = await ask(JSON.parse(options.body))
    return answer instanceof Response ? answer : json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(answer) }] } }] })
  }
  if (git.down) return json({}, git.down)
  const raw = u.match(/raw\.githubusercontent\.com\/me\/app\/(\w+)\/(.+)/)
  if (raw) return new Response(git.commits[raw[1]][raw[2]])
  const path = u.replace('https://api.github.com/repos/', '')
  if (path === 'me/hidden') return json({ private: true })
  if (!path.startsWith('me/app')) return json({}, 404)
  if (path === 'me/app') return json({ private: !!git.private, owner: { login: 'me' }, name: 'app', default_branch: 'main' })
  if (path === 'me/app/commits/main') return json({ sha: git.head })
  if (path.includes('/check-runs')) return json({ check_runs: git.runs || [] })
  if (path.includes('/status')) return json({ statuses: git.statuses || [] })
  if (path.includes('/git/trees/')) return json({ tree: Object.entries(git.commits[path.split('/')[4].split('?')[0]]).map(([p, t]) => ({ path: p, size: t.length, type: 'blob', mode: '100644' })) })
  const cmp = path.match(/compare\/(\w+)\.\.\.(\w+)/)
  if (cmp) {
    const [a, b] = [git.commits[cmp[1]], git.commits[cmp[2]]]
    if (!a) return json({}, 404)
    return json({ status: git.compare || 'ahead', ahead_by: 2, files: Object.keys({ ...a, ...b }).filter((p) => a[p] !== b[p]).map((filename) => ({ filename })) })
  }
  return json({}, 404)
}
