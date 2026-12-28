import { useEffect, useRef, useState } from 'react'
import { askCheck } from '../lib/ask.js'
import { supabase } from '../lib/backend.js'
import { STEPS, ago, checkError, checksOf } from '../lib/check.js'
import { useStore } from '../lib/store.jsx'
import { Button } from './ui.jsx'

const sleep = (s) => new Promise((done) => setTimeout(done, s * 1000))

function RepoForm({ project, close }) {
  const { patch, notify } = useStore()
  const { repo, link } = project
  const [name, setName] = useState(repo ? `${repo.owner}/${repo.name}` : /^https:\/\/github\.com\//.test(link || '') ? link : '')
  const [branch, setBranch] = useState(repo?.branch || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const found = (await askCheck({ action: 'repo', repo: name, branch })).repo
      const same = repo && ['owner', 'name', 'branch'].every((k) => repo[k] === found[k])
      // Another repo or branch starts from its own first check.
      if (await patch('projects', project.id, { repo: found, ...(!same && { checked: null }) })) {
        notify(`Connected ${found.owner}/${found.name}`)
        return close()
      }
    } catch (err) {
      setError(checkError(err.code))
    }
    setBusy(false)
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <label className="grid content-start gap-1 text-sm">GitHub repo
        <input className="field text-base" value={name} placeholder="owner/name" autoCapitalize="none" autoCorrect="off" onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="grid content-start gap-1 text-sm">Branch (empty for the main one)
        <input className="field text-base" value={branch} autoCapitalize="none" autoCorrect="off" onChange={(e) => setBranch(e.target.value)} />
      </label>
      <p className="text-sm text-mute sm:col-span-2">Only public repos. The code is only read, never run. Parts of it are sent to Google Gemini's free service, which may use it. Files with keys or passwords are left out.</p>
      <p role="alert" className="font-semibold sm:col-span-2">{error}</p>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" look="dark" disabled={busy || !name.trim()}>{busy ? 'Connecting' : 'Connect repo'}</Button>
        <Button look="card" disabled={busy} onClick={close}>Cancel</Button>
      </div>
    </form>
  )
}

function Steps({ check }) {
  const at = Object.keys(STEPS).indexOf(check.step)
  return (
    <ol className="grid gap-1" aria-label="Steps of the check">
      {Object.values(STEPS).map((text, i) => (
        <li key={text} aria-current={i === at ? 'step' : undefined} className={i === at ? 'font-semibold' : 'text-mute'}>
          {text}{i < at ? ', done' : i === at && check.step === 'comparing' && check.total > 1 ? `, part ${Math.min(check.done + 1, check.total)} of ${check.total}` : ''}
        </li>
      ))}
    </ol>
  )
}

// `news` is the number of commits since the last check, or null when GitHub cannot count them.
export function CheckPanel({ project, news, setNews }) {
  const { data, accept, notify } = useStore()
  const [active, setActive] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState(false)
  const alive = useRef(true)
  const { id, repo, checked } = project
  const checks = checksOf(data, id)
  const last = checks[0]
  const done = checks.find((c) => c.state === 'done')
  const running = last?.state === 'running'

  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  // Asks GitHub only, never the AI. If it does not answer, nothing is shown.
  const sha = checked?.sha
  useEffect(() => {
    let live = true
    setNews(0)
    if (supabase && sha) askCheck({ action: 'news', id }).then((r) => live && setNews(r.commits), () => {})
    return () => void (live = false)
  }, [id, sha, setNews])

  // Each step is a request of its own, until the check is done or has failed.
  async function run(options) {
    setActive(true)
    setError('')
    let misses = 0
    let checkId = running ? last.id : ''
    while (alive.current) {
      try {
        const r = await askCheck(checkId ? { action: 'step', id: checkId } : { action: 'start', id, ...options })
        misses = 0
        accept(r.rows)
        const row = r.rows.find((x) => x.collection === 'checks')
        checkId ||= row.id
        if (row && row.data.state !== 'running') {
          const c = row.data
          if (c.state === 'done') notify(c.percent === c.before ? 'Checked. No change in progress' : `Checked. ${c.percent > c.before ? '+' : ''}${c.percent - c.before}%`)
          break
        }
        if (r.wait) await sleep(r.wait)
      } catch (e) {
        // A lost connection is tried again. The server keeps what is done so far.
        if (e.code || ++misses > 3) {
          setError(checkError(e.code))
          break
        }
        await sleep(3)
      }
    }
    if (alive.current) setActive(false)
  }

  if (!supabase) return <p className="text-sm text-mute">Sign in to check this project against its code.</p>
  if (form || !repo)
    return form ? <RepoForm project={project} close={() => setForm(false)} /> : (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-mute">Connect the GitHub repo to check progress in the code.</p>
        <Button look="dark" onClick={() => setForm(true)}>Connect GitHub repo</Button>
      </div>
    )
  const failed = last?.state === 'failed'
  const gain = done ? done.percent - done.before : 0
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="status">
          {!running && (
            <p>{checked ? <>Last check {ago(checked.at)}{gain !== 0 && <strong className="font-semibold">, {gain > 0 ? '+' : ''}{gain}%</strong>}</> : 'Press Check to see your progress'}</p>
          )}
          {!running && news !== 0 && <p className="font-semibold">{news === null ? 'New commits since last check' : `${news} new commit${news === 1 ? '' : 's'} since last check`}</p>}
          {running && <Steps check={last} />}
        </div>
        <Button look="dark" disabled={active} onClick={() => run()}>{active ? 'Checking' : running ? 'Continue the check' : failed || error ? 'Try again' : 'Check'}</Button>
      </div>
      {active && <p className="text-sm text-mute">This can take a few minutes. Keep this page open.</p>}
      {!active && (failed || error) && <p role="alert"><strong className="font-semibold">The check failed.</strong> {error || checkError(last.error)}{checked && ' Your last result is still here.'}</p>}
      {!running && !active && (
        <div className="flex flex-wrap items-center gap-x-4 text-sm">
          <a className="py-2.5 underline wrap-anywhere" href={`https://github.com/${repo.owner}/${repo.name}`} target="_blank" rel="noopener">{repo.owner}/{repo.name}</a>
          <span className="text-mute wrap-anywhere">{repo.branch}</span>
          <button className="min-h-11 underline" onClick={() => setForm(true)}>Change repo</button>
          {checked && <button className="min-h-11 underline" onClick={() => run({ full: true })}>Check all code again</button>}
        </div>
      )}
      {done && !running && <p className="text-sm text-mute">{{ passed: "The repo's own tests passed.", failed: "The repo's own tests failed.", running: "The repo's own tests were still running. Check again later." }[done.tests] || 'The repo has no automatic tests on GitHub, so a task stays at 80% until you confirm it.'}</p>}
    </div>
  )
}
