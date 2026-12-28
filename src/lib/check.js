// What the page needs to show a check. The work itself is in api/check.js.
import { list } from './calc.js'
import { daysBetween, isDate } from './dates.js'
import { isBuilt, waitsFor } from './progress.js'
import { indianDay } from './reminders.js'

export const CHECK_LIMIT = 10 * 60e3 // a check that takes longer has failed
export const STEPS = { reading: 'Reading code', comparing: 'Comparing with plan', updating: 'Updating progress', done: 'Choosing next tasks' }

export const CHECK_ERRORS = {
  signed_out: 'You are signed out. Sign in and try again.',
  gone: 'This project is not here any more.',
  no_repo: 'Connect a GitHub repo first.',
  repo_name: 'Write the repo as owner/name, or paste its GitHub link.',
  repo_missing: 'GitHub has no public repo or branch with that name.',
  repo_private: 'That repo is private. Only public repos can be checked.',
  repo_empty: 'That repo has no code yet.',
  repo_big: 'That repo has too many files to check.',
  repo_changed: 'The connected repo was changed during the check.',
  github_token: 'GitHub refused the token. Check GITHUB_TOKEN in Vercel.',
  github_limit: "GitHub's hourly limit is used up. Try again in an hour, or add GITHUB_TOKEN in Vercel.",
  github: 'GitHub did not answer. Try again in a minute.',
  no_key: 'The AI key is missing or not accepted. Check AI_API_KEY in Vercel.',
  limit: "Google's free limit is used up for now. Try again in a while.",
  invalid: 'The AI gave no usable answer. Try again.',
  unavailable: 'The AI did not answer. Try again in a minute.',
  stopped: 'The check stopped before it was finished.',
}
export const checkError = (code) => CHECK_ERRORS[code] || 'Something went wrong. Try again.'

const isOld = (c, time) => c.state === 'running' && time - Date.parse(c.started) >= CHECK_LIMIT
export const checksOf = (data, projectId, time = Date.now()) =>
  list(data.checks)
    .filter((c) => c.project === projectId)
    .map((c) => (isOld(c, time) ? { ...c, state: 'failed', error: 'stopped' } : c))
    .sort((a, b) => b.started.localeCompare(a.started))

// Problems of the last check that still stand.
export function openProblems(check, tasks) {
  return (check?.problems || []).flatMap((p) => {
    if (p.kind === 'extra') return []
    const t = tasks.find((x) => x.id === p.task)
    if (!t) return []
    const items = p.items.filter((i) => !t.okay?.includes(i) && (p.kind === 'found' || t.checklist?.some((c) => c.t === i && !c.found)))
    const stands = items.length && (p.kind === 'gone' || (p.kind === 'missing') === isBuilt(t)) && (p.kind !== 'found' || t.override)
    return stands ? [{ ...p, items, title: t.title }] : []
  })
}

// The last day on which anything happened: a commit, an update or a word from you.
export function lastActivity({ project, tasks, updates, plans }) {
  const day = (time) => (time ? indianDay(Date.parse(time)) : '')
  return [
    day(project.checked?.pushed), ...updates.map((u) => day(u.created)), ...plans.map((p) => p.created),
    ...tasks.flatMap((t) => [t.confirmed, t.said, t.began, t.override]),
  ].filter(isDate).sort().at(-1) || ''
}
const QUIET = 5 // days

// Everything the page asks or warns about. `news` is the number of new commits, if GitHub has told.
export function questions({ project, tasks, check, updates, plans, now, news, finished }) {
  const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  const out = openProblems(check, tasks).map((p) => ({
    ...p, key: p.kind + p.task,
    text: {
      missing: `You said "${p.title}" is done, but some of it is not in the code. Is it on another branch?`,
      gone: `"${p.title}" was moved back. This was in the code before and is gone now.`,
      found: `You corrected "${p.title}", but the code now has everything on its checklist. Is it finished?`,
    }[p.kind],
    note: p.kind === 'found' ? '' : p.items.join(', '),
  }))
  for (const t of tasks) {
    const held = tasks.filter((o) => waitsFor(o, tasks).includes(t)).length
    if (t.blocked && !isBuilt(t) && held) out.push({ kind: 'blocks', key: `blocks${t.id}`, task: t.id, title: t.title, text: `"${t.title}" is blocked and holds up ${s(held, 'task')}.`, note: t.blockedWhy || '' })
  }
  const known = new Set(project.known || [])
  for (const p of check?.problems || [])
    if (p.kind === 'extra' && !p.files.every((f) => known.has(f))) out.push({ ...p, key: `extra${p.files[0]}`, text: `This code matches no task: ${p.name}. Is it part of this project?`, note: p.files.join(', ') })
  const last = lastActivity({ project, tasks, updates, plans })
  const quiet = last ? daysBetween(last, now) : 0
  if (project.status === 'active' && !finished && !news && quiet >= QUIET) out.push({ kind: 'quiet', key: 'quiet', text: `No commits or updates for ${s(quiet, 'day')}. Are you blocked?`, note: '' })
  return out
}

export function ago(time, now = Date.now()) {
  const m = Math.max(0, Math.round((now - Date.parse(time)) / 60e3))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`
  return `${Math.round(m / 1440)} days ago`
}

export const proofLink = (repo, i) => `https://github.com/${repo.owner}/${repo.name}/blob/${i.commit}/${i.path.split('/').map(encodeURIComponent).join('/')}${i.line ? `#L${i.line}` : ''}`
