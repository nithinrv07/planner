import { useRef } from 'react'
import { turnOff } from '../lib/alerts.js'
import { supabase } from '../lib/backend.js'
import { list } from '../lib/calc.js'
import { iso } from '../lib/dates.js'
import { parseBackup } from '../lib/state.js'
import { useStore } from '../lib/store.jsx'
import { Button } from './ui.jsx'

const COUNTS = [['tasks', 'tasks and exams'], ['projects', 'projects'], ['ideas', 'ideas'], ['trips', 'trips'], ['spends', 'money entries'], ['diary', 'diary days'], ['classes', 'weekly classes']]

export function DataTools() {
  const { data, ready, save, notify } = useStore()
  const file = useRef(null)

  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
    a.download = `planner-${iso(new Date())}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  async function restore(e) {
    const picked = e.target.files[0]
    e.target.value = ''
    if (!picked) return
    let items
    try {
      items = parseBackup(await picked.text())
    } catch {
      return notify('That file is not a planner backup')
    }
    if (!items.length) return notify('That backup has nothing in it')
    if (!confirm(`Restore ${items.length} items? Items that are also in the backup will be replaced.`)) return
    let saved = 0
    for (let i = 0; i < items.length; i += 10)
      saved += (await Promise.all(items.slice(i, i + 10).map((x) => save(x.c, x.id, x.data)))).filter(Boolean).length
    notify(`${saved} of ${items.length} items restored`)
  }

  // The next person on this device should not get your alerts.
  async function signOut() {
    await turnOff().catch(() => {})
    for (const key of Object.keys(localStorage)) if (key.startsWith('planner:plan:')) localStorage.removeItem(key)
    await supabase.auth.signOut({ scope: 'local' })
  }

  return (
    <section>
      <h2>Your data</h2>
      <p className="mb-3 text-mute">
        {ready ? COUNTS.map(([c, word]) => `${list(data[c]).length} ${word}`).join(', ') : 'Loading'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={download} disabled={!ready}>Download backup</Button>
        <Button onClick={() => file.current.click()} disabled={!ready}>Restore backup</Button>
        <input ref={file} type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={restore} />
        {supabase ? (
          <Button onClick={signOut}>Sign out</Button>
        ) : (
          <p className="text-sm text-mute">Saved in this browser only.</p>
        )}
      </div>
    </section>
  )
}
