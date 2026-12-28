import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { iso } from './dates.js'
import { initial, reducer, view } from './state.js'
import { hideSplash } from './splash.js'

const Store = createContext(null)
export const useStore = () => useContext(Store)
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

function useToday() {
  const [now, setNow] = useState(() => iso(new Date()))
  useEffect(() => {
    const check = () => setNow(iso(new Date()))
    const t = setInterval(check, 30000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return now
}

export function StoreProvider({ backend, children }) {
  const [state, dispatch] = useReducer(reducer, initial)
  const [offline, setOffline] = useState(false)
  const [toast, setToast] = useState(null)
  const now = useToday()
  const count = useRef(0)
  const chains = useRef({})
  const data = useMemo(() => view(state), [state])

  const notify = useCallback((text, undo) => setToast({ text, undo, key: Math.random() }), [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(
    () =>
      backend.listen({
        onLoading: () => dispatch({ type: 'loading' }),
        onLoad: (rows) => {
          setOffline(false)
          dispatch({ type: 'loaded', rows })
        },
        onRow: (row) => dispatch({ type: 'row', row }),
        onGone: (c, id) => dispatch({ type: 'gone', c, id }),
        onError: () => setOffline(true),
      }),
    [backend],
  )

  // Offline still opens, so the message about it can be read.
  useEffect(() => {
    if (state.ready || offline) hideSplash(state.ready ? 500 : 0)
  }, [state.ready, offline])

  const actions = useMemo(() => {
    // Writes to one item go out in order. Each resolves to true or false.
    const send = (op, call) => {
      op.n = ++count.current
      dispatch({ type: 'send', op })
      const path = `${op.c}/${op.id}`
      const run = (chains.current[path] || Promise.resolve()).then(call).then(
        (row) => {
          dispatch({ type: 'sent', op, row })
          return true
        },
        () => {
          dispatch({ type: 'failed', op })
          notify('Could not save. Check your connection and try again')
          return false
        },
      )
      chains.current[path] = run
      return run
    }
    const save = (c, id, { id: _, ...doc }) => send({ type: 'set', c, id, data: doc }, () => backend.save(c, id, doc))
    const patch = (c, id, fields) => send({ type: 'patch', c, id, data: fields }, () => backend.patch(c, id, fields))
    const del = (c, id) => send({ type: 'del', c, id }, () => backend.del(c, id))
    // Saves several items together: all of them, or none.
    const saveMany = async (items) => {
      const ops = items.map(({ c, id, data }) => ({ type: 'set', c, id, data, n: ++count.current }))
      const paths = ops.map((op) => `${op.c}/${op.id}`)
      ops.forEach((op) => dispatch({ type: 'send', op }))
      const run = Promise.all(paths.map((p) => chains.current[p]))
        .then(() => backend.saveMany(items))
        .then(
          (rows) => {
            const byPath = Object.fromEntries(rows.map((row) => [`${row.collection}/${row.id}`, row]))
            ops.forEach((op, i) => dispatch({ type: 'sent', op, row: byPath[paths[i]] }))
            return true
          },
          () => {
            ops.forEach((op) => dispatch({ type: 'failed', op }))
            notify('Could not save. Check your connection and try again')
            return false
          },
        )
      paths.forEach((p) => (chains.current[p] = run))
      return run
    }
    // `item` is the document being removed, so Undo can put it back.
    const remove = async (c, item, text = 'Deleted') => {
      if (await del(c, item.id)) notify(text, () => save(c, item.id, item))
    }
    // Rows that the server has already saved
    const accept = (rows) => rows.forEach((row) => dispatch({ type: 'row', row }))
    return { save, saveMany, patch, del, remove, accept }
  }, [backend, notify])

  const value = useMemo(
    () => ({ data, now, ready: state.ready, notify, ...actions }),
    [data, now, state.ready, notify, actions],
  )
  return (
    <Store value={value}>
      {offline && (
        <p role="status" className="bg-daily px-4 py-2.5 text-center font-semibold text-on">
          The planner cannot reach its storage. What you see may be out of date.
        </p>
      )}
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-40 z-20 flex justify-center sm:bottom-8">
        {toast && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-ink p-2 pl-4 text-bg">
            <span className="py-2 pr-2">{toast.text}</span>
            {toast.undo && (
              <button
                className="min-h-11 rounded-full bg-daily px-4 font-semibold text-on"
                onClick={() => {
                  toast.undo()
                  setToast(null)
                }}
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </Store>
  )
}
