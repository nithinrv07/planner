// Saves show at once and roll back if the server refuses them.
// `docs` is what the server has confirmed, `pending` is what is still being sent.
export const COLLECTIONS = ['tasks', 'projects', 'ideas', 'trips', 'spends', 'diary', 'settings', 'checkout', 'classes', 'plans', 'checks', 'updates']
export const emptyDocs = () => Object.fromEntries(COLLECTIONS.map((c) => [c, {}]))
export const initial = { docs: emptyDocs(), revs: {}, touched: {}, pending: [], ready: false }

export function applyOp(docs, { type, c, id, data }) {
  const col = { ...docs[c] }
  if (type === 'del') delete col[id]
  else if (type === 'patch') {
    if (!col[id]) return docs
    col[id] = { ...col[id], ...data }
  } else col[id] = data
  return { ...docs, [c]: col }
}

export const view = (state) => state.pending.reduce(applyOp, state.docs)

export function reducer(state, a) {
  switch (a.type) {
    case 'loading':
      return { ...state, touched: {} }
    case 'loaded': {
      const docs = emptyDocs()
      const revs = {}
      for (const r of a.rows) {
        if (docs[r.collection]) docs[r.collection][r.id] = r.data
        revs[`${r.collection}/${r.id}`] = r.rev
      }
      // Anything that changed while this load was on its way is newer than the load.
      for (const path of Object.keys(state.touched)) {
        const [c, id] = path.split('/')
        if (!state.docs[c][id]) delete docs[c][id]
        else if (state.revs[path] >= (revs[path] || 0)) {
          docs[c][id] = state.docs[c][id]
          revs[path] = state.revs[path]
        }
      }
      return { ...state, docs, revs, ready: true }
    }
    case 'row': {
      const { collection: c, id, data, rev } = a.row
      const path = `${c}/${id}`
      if (!state.docs[c] || rev < (state.revs[path] || 0)) return state
      return { ...state, docs: applyOp(state.docs, { type: 'set', c, id, data }), revs: { ...state.revs, [path]: rev }, touched: { ...state.touched, [path]: true } }
    }
    case 'gone':
      if (!state.docs[a.c]) return state
      return { ...state, docs: applyOp(state.docs, { type: 'del', c: a.c, id: a.id }), touched: { ...state.touched, [`${a.c}/${a.id}`]: true } }
    case 'send':
      return { ...state, pending: [...state.pending, a.op] }
    case 'sent': {
      const next = { ...state, pending: state.pending.filter((o) => o.n !== a.op.n) }
      return a.row ? reducer(next, { type: 'row', row: a.row }) : reducer(next, { type: 'gone', c: a.op.c, id: a.op.id })
    }
    case 'failed':
      return { ...state, pending: state.pending.filter((o) => o.n !== a.op.n) }
    default:
      return state
  }
}

// Accepts the JSON made by "Copy a backup", here or in the Claude version.
export function parseBackup(text) {
  const raw = JSON.parse(text)
  const isMap = (x) => x && typeof x === 'object' && !Array.isArray(x)
  if (!isMap(raw)) throw new Error('not a backup')
  const out = []
  for (const c of COLLECTIONS)
    if (isMap(raw[c])) for (const [id, data] of Object.entries(raw[c])) if (isMap(data)) out.push({ c, id, data })
  return out
}
