import { useEffect, useMemo, useState } from 'react'
import { DialogProvider, useDialog } from './components/ItemDialog.jsx'
import { SignIn } from './components/SignIn.jsx'
import { Welcome } from './components/Welcome.jsx'
import { localBackend, supabase, supabaseBackend } from './lib/backend.js'
import { watchVersion } from './lib/newVersion.js'
import { StoreProvider } from './lib/store.jsx'
import Calendar from './tabs/Calendar.jsx'
import CheckOut from './tabs/CheckOut.jsx'
import Ideas from './tabs/Ideas.jsx'
import Money from './tabs/Money.jsx'
import Plan from './tabs/Plan.jsx'
import Projects from './tabs/Projects.jsx'
import Study from './tabs/Study.jsx'
import Settings from './tabs/Settings.jsx'
import Today from './tabs/Today.jsx'

const TABS = {
  today: ['Today', 'daily', Today],
  calendar: ['Calendar', 'trip', Calendar],
  checkout: ['Check out', 'acad', CheckOut],
  projects: ['Projects', 'proj', Projects],
  ideas: ['Ideas', 'idea', Ideas],
  money: ['Money', 'money', Money],
}
const VIEWS = { ...Object.fromEntries(Object.entries(TABS).map(([k, t]) => [k, t[2]])), settings: Settings, study: Study, plan: Plan }
// The address is #view, or #view/id for a page about one item.
const tabFromUrl = () => (VIEWS[location.hash.slice(1).split('/')[0]] ? location.hash.slice(1) : 'today')

const SettingsButton = ({ className, ...p }) => (
  <button className={`min-h-11 items-center gap-2 rounded-full px-3.5 font-semibold aria-[current=page]:bg-ink aria-[current=page]:text-bg ${className}`} {...p}>
    <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M3 7h9M20 7h1M3 17h1M12 17h9" />
      <circle cx="16" cy="7" r="3.2" />
      <circle cx="8" cy="17" r="3.2" />
    </svg>
    Settings
  </button>
)

const StudyButton = ({ className, ...p }) => (
  <button className={`min-h-11 items-center gap-2 rounded-full px-3.5 font-semibold aria-[current=page]:bg-ink aria-[current=page]:text-bg ${className}`} {...p}>
    <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 6C9.500 4.500 6.500 4 3 4v14c3.500 0 6.500.5 9 2 2.500-1.500 5.500-2 9-2V4c-3.500 0-6.500.5-9 2zM12 6v14" />
    </svg>
    Study
  </button>
)

function Planner() {
  const [tab, setTab] = useState(tabFromUrl)
  const { pick } = useDialog()
  const [view, itemId, part] = tab.split('/')
  const View = VIEWS[view]
  const current = view === 'plan' ? 'projects' : view
  useEffect(() => {
    const sync = () => setTab(tabFromUrl())
    addEventListener('hashchange', sync)
    // Sent when an alert is tapped while the planner is already open
    const open = (e) => e.data?.hash && (location.hash = e.data.hash)
    navigator.serviceWorker?.addEventListener('message', open)
    return () => {
      removeEventListener('hashchange', sync)
      navigator.serviceWorker?.removeEventListener('message', open)
    }
  }, [])
  const go = (t, part) => {
    const finds = t.split('/').length > 2 // that page moves to the part itself
    location.hash = t
    setTab(t)
    // Wait for the new page before looking for a part of it
    requestAnimationFrame(() => (part ? document.getElementById(part)?.scrollIntoView() : finds || scrollTo(0, 0)))
  }

  return (
    <>
      <nav
        aria-label="Planner sections"
        className="fixed inset-x-0 bottom-0 z-5 flex justify-center border-t-[1.5px] border-line bg-bg px-1 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom,0px))] sm:sticky sm:top-0 sm:bottom-auto sm:gap-1 sm:border-t-0 sm:border-b-[1.5px] sm:p-2"
      >
        {Object.entries(TABS).map(([id, [label, tone]]) => (
          <button
            key={id}
            onClick={() => go(id)}
            aria-current={current === id ? 'page' : undefined}
            className={`group tone-${tone} flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 py-1.5 text-sm font-semibold aria-[current=page]:bg-(--c) aria-[current=page]:text-(--t) sm:flex-none sm:flex-row sm:gap-2 sm:rounded-full sm:px-3.5 sm:text-base`}
          >
            <span className="size-3 rounded-full bg-(--c) group-aria-[current=page]:bg-(--t)" />
            {label}
          </button>
        ))}
        <StudyButton className="hidden sm:flex" aria-current={tab === 'study' ? 'page' : undefined} onClick={() => go('study')} />
        <SettingsButton className="hidden sm:flex" aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')} />
      </nav>
      <main className="mx-auto max-w-[1160px] p-4 pb-44 sm:pb-28">
        <div className="-mt-1 mb-2 flex justify-end sm:hidden">
          <StudyButton className="flex" aria-current={tab === 'study' ? 'page' : undefined} onClick={() => go('study')} />
          <SettingsButton className="flex" aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')} />
        </div>
        <View key={tab} go={go} id={itemId} part={part} />
      </main>
      <button
        onClick={pick}
        aria-label="Add something"
        className="fixed right-4 bottom-[calc(86px+env(safe-area-inset-bottom,0px))] z-6 grid size-16 place-items-center rounded-full bg-ink text-bg shadow-lg shadow-black/30 sm:right-[max(20px,calc(50vw-560px))] sm:bottom-6"
      >
        <svg viewBox="0 0 24 24" className="w-7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
          <path d="M12 4v16M4 12h16" />
        </svg>
      </button>
    </>
  )
}

function useUserId() {
  const [id, setId] = useState(undefined) // undefined while checking, null when signed out
  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setId(session?.user.id ?? null))
    return () => data.subscription.unsubscribe()
  }, [])
  return id
}

function NewVersion() {
  const [ready, setReady] = useState(false)
  useEffect(() => watchVersion(() => setReady(true)), [])
  return (
    <div role="status">
      {ready && (
        <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-daily px-4 py-2 font-semibold text-on">
          A new version of the planner is ready.
          <button className="min-h-11 rounded-full bg-on px-4 text-white" onClick={() => location.reload()}>Update now</button>
        </p>
      )}
    </div>
  )
}

export default function App() {
  return (
    <>
      <NewVersion />
      <Account />
    </>
  )
}

function Account() {
  const userId = useUserId()
  const backend = useMemo(() => {
    if (!supabase) return localBackend()
    return userId ? supabaseBackend(supabase, userId) : null
  }, [userId])

  if (supabase && userId === undefined) return <p className="p-6 text-mute">Loading your planner</p>
  if (!backend) return <SignIn />
  return (
    <StoreProvider key={userId || 'local'} backend={backend}>
      <Welcome />
      <DialogProvider>
        <Planner />
      </DialogProvider>
    </StoreProvider>
  )
}
