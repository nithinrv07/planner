import { useEffect, useState } from 'react'
import { markSeen, unseen, waiting } from '../lib/news.js'
import { watchVersion } from '../lib/newVersion.js'

const before = unseen(localStorage) // read before anything else is stored

// Tells about a new version that is ready, and once about what the current one added.
// It does not take the focus, so it cannot swallow what is being typed.
export function UpdatePopup() {
  const [items, setItems] = useState(before)
  const [state, setState] = useState(before.length ? 'updated' : '') // '', 'updated' or 'ready'
  useEffect(
    () =>
      watchVersion(async () => {
        setItems(await waiting())
        setState('ready')
      }),
    [],
  )
  const ready = state === 'ready'
  function close() {
    if (!ready) markSeen(localStorage)
    setState('')
  }
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 top-[calc(16px+env(safe-area-inset-top,0px))] z-30 flex justify-center sm:top-20 sm:justify-end">
      {state && (
        <div key={state} className="popup pointer-events-auto grid max-h-[calc(100dvh-140px)] w-full max-w-96 gap-3 overflow-y-auto rounded-3xl bg-ink p-5 text-bg shadow-xl shadow-black/30">
          <h2 className="font-head text-2xl leading-tight font-bold">{ready ? 'Update ready' : 'The planner was updated'}</h2>
          {items.length > 0 && (
            <ul className="grid list-disc gap-1 pl-5">
              {items.map((x) => <li key={x}>{x}</li>)}
            </ul>
          )}
          {ready && <p className="text-sm">Finish what you are typing first. The page opens again after the update.</p>}
          <div className="flex flex-wrap gap-2">
            {ready && <button type="button" className="min-h-11 rounded-full bg-daily px-4 font-semibold text-on" onClick={() => location.reload()}>Update now</button>}
            {ready ? <button type="button" className="min-h-11 rounded-full border-[1.5px] border-current px-4 font-semibold" onClick={close}>Later</button> : <button type="button" className="min-h-11 rounded-full bg-daily px-4 font-semibold text-on" onClick={close}>Got it</button>}
          </div>
        </div>
      )}
    </div>
  )
}
