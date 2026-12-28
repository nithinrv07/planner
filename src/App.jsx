import { useEffect, useMemo, useState } from 'react'
import { DialogProvider, useDialog } from './components/ItemDialog.jsx'
import { SignIn } from './components/SignIn.jsx'
import { UpdatePopup } from './components/UpdatePopup.jsx'
import { Welcome } from './components/Welcome.jsx'
import { localBackend, supabase, supabaseBackend } from './lib/backend.js'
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
  <button className={`min-h-11 items-center gap-2 rounded-full px-3.5 font-semibold md:px-2 lg:px-3.5 aria-[current=page]:bg-ink aria-[current=page]:text-bg ${className}`} {...p}>
    <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M3 7h9M20 7h1M3 17h1M12 17h9" />
      <circle cx="16" cy="7" r="3.2" />
      <circle cx="8" cy="17" r="3.2" />
    </svg>
    Settings
  </button>
)

const StudyButton = ({ className, ...p }) => (
  <button className={`min-h-11 items-center gap-2 rounded-full px-3.5 font-semibold md:px-2 lg:px-3.5 aria-[current=page]:bg-ink aria-[current=page]:text-bg ${className}`} {...p}>
    <svg viewBox="0 0 24 24" className="w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 6C9.500 4.500 6.500 4 3 4v14c3.500 0 6.500.5 9 2 2.500-1.500 5.500-2 9-2V4c-3.500 0-6.500.5-9 2zM12 6v14" />
    </svg>
    Study
  </button>
)

// On a phone the plus button steps aside while you scroll down, so it never sits on what you are reading.
function useScrollingDown() {
  const [down, setDown] = useState(false)
  useEffect(() => {
    let last = scrollY
    const onScroll = () => {
      if (scrollY > 40 && Math.abs(scrollY - last) < 8) return
      setDown(scrollY > 40 && scrollY > last)
      last = scrollY
    }
    addEventListener('scroll', onScroll, { passive: true })
    return () => removeEventListener('scroll', onScroll)
  }, [])
  return down
}

function Planner() {
  const [tab, setTab] = useState(tabFromUrl)
  const { pick } = useDialog()
  const away = useScrollingDown()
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
        className="fixed inset-x-0 bottom-0 z-5 flex justify-center border-t-[1.5px] border-line bg-bg px-1 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom,0px))] md:sticky md:top-0 md:bottom-auto md:gap-1 md:border-t-0 md:border-b-[1.5px] md:p-2 md:pr-18 lg:pr-2"
      >
        {Object.entries(TABS).map(([id, [label, tone]]) => (
          <button
            key={id}
            onClick={() => go(id)}
            aria-current={current === id ? 'page' : undefined}
            className={`group tone-${tone} flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 py-1.5 text-sm font-semibold aria-[current=page]:bg-(--c) aria-[current=page]:text-(--t) md:flex-none md:flex-row md:gap-2 md:rounded-full md:px-2 md:text-base lg:px-3.5`}
          >
            <span className="size-3 rounded-full md:hidden lg:block bg-(--c) group-aria-[current=page]:bg-(--t)" />
            {label}
          </button>
        ))}
        <StudyButton className="hidden md:flex" aria-current={tab === 'study' ? 'page' : undefined} onClick={() => go('study')} />
        <SettingsButton className="hidden md:flex" aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')} />
      </nav>
      <main className="mx-auto max-w-[1160px] p-4 pb-44 md:pb-28">
        <div className="-mt-1 mb-2 flex justify-end md:hidden">
          <StudyButton className="flex" aria-current={tab === 'study' ? 'page' : undefined} onClick={() => go('study')} />
          <SettingsButton className="flex" aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')} />
        </div>
        <View key={tab} go={go} id={itemId} part={part} />
      </main>
      <button
        onClick={pick}
        aria-label="Add something"
        className={`fixed right-4 bottom-[calc(84px+env(safe-area-inset-bottom,0px))] z-6 grid size-14 place-items-center rounded-full bg-ink text-bg shadow-lg shadow-black/30 transition-transform duration-200 focus-visible:translate-y-0 md:top-2 md:right-4 md:bottom-auto md:size-11 md:translate-y-0 md:shadow-none ${away ? 'max-md:translate-y-44' : ''}`}
      >
        <svg viewBox="0 0 24 24" className="w-6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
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

export default function App() {
  return (
    <>
      <UpdatePopup />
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
