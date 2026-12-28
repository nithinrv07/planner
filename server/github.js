// Reads public GitHub repos. Nothing here writes to GitHub or runs a repo's code.
const API = 'https://api.github.com'
const TIME = 20e3

export class GitError extends Error {
  constructor(code) {
    super(code)
    this.code = code // 'repo_missing', 'repo_private', 'repo_empty', 'repo_big', 'github_token', 'github_limit' or 'github'
  }
}

async function api(path) {
  const token = process.env.GITHUB_TOKEN // optional: raises GitHub's hourly limit
  let r
  try {
    r = await fetch(`${API}/${path}`, {
      signal: AbortSignal.timeout(TIME),
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'planner', ...(token && { authorization: `Bearer ${token}` }) },
    })
    if (r.ok) return await r.json()
  } catch (e) {
    console.error('github failed', e.name)
    throw new GitError('github')
  }
  console.error('github failed', r.status)
  if (r.status === 401) throw new GitError('github_token')
  if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw new GitError('github_limit')
  if (r.status === 409) throw new GitError('repo_empty')
  throw new GitError([404, 422].includes(r.status) ? 'repo_missing' : 'github')
}

// "https://github.com/owner/name/..." or "owner/name"
export function parseRepo(text) {
  const m = String(text || '').trim().match(/^(?:https?:\/\/(?:www\.)?github\.com\/)?([A-Za-z0-9-]{1,39})\/([\w.-]{1,100}?)(?:\.git)?(?:[/?#].*)?$/)
  return m && !/^\.+$/.test(m[2]) ? { owner: m[1], name: m[2] } : null
}
const base = (r) => `repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`

// Private repos are refused: anyone who signs in could name one that the token can read,
// and the free AI service may use what it is sent.
export async function repoInfo(repo) {
  const info = await api(base(repo))
  if (info.private) throw new GitError('repo_private')
  return { owner: info.owner.login, name: info.name, branch: info.default_branch }
}
export async function latest(repo) {
  const c = await api(`${base(repo)}/commits/${encodeURIComponent(repo.branch)}`)
  return { sha: c.sha, at: c.commit?.committer?.date || '' }
}

// [{ path, size }] of a commit
export async function tree(repo, sha) {
  const all = await api(`${base(repo)}/git/trees/${sha}?recursive=1`)
  if (all.truncated) throw new GitError('repo_big')
  return all.tree.filter((f) => f.type === 'blob' && f.mode !== '120000').map((f) => ({ path: f.path, size: f.size }))
}

// What changed since an older commit, or null when that cannot be told for sure.
export async function changes(repo, from, to) {
  try {
    const d = await api(`${base(repo)}/compare/${from}...${to}`)
    if (d.status !== 'ahead' && d.status !== 'identical') return null
    if (!d.files || d.files.length >= 300) return null
    return { commits: d.ahead_by, paths: d.files.flatMap((f) => [f.filename, f.previous_filename]).filter(Boolean) }
  } catch (e) {
    if (e.code === 'repo_missing') return null // the old commit is gone
    throw e
  }
}

// A hosting service that reports a finished deployment has not tested anything.
const HOST = /vercel|netlify|cloudflare|render|railway|heroku|github-pages|pages.build|deploy/i
export async function testResult(repo, sha) {
  const [runs, status] = await Promise.all([api(`${base(repo)}/commits/${sha}/check-runs?per_page=100`), api(`${base(repo)}/commits/${sha}/status?per_page=100`)])
  const all = [
    ...runs.check_runs.filter((r) => !HOST.test(`${r.app?.slug} ${r.name}`)).map((r) => (r.status !== 'completed' ? 'pending' : r.conclusion)),
    ...status.statuses.filter((s) => !HOST.test(s.context)).map((s) => s.state),
  ]
  if (!all.length) return 'none'
  if (all.some((s) => !['success', 'neutral', 'skipped', 'pending'].includes(s))) return 'failed'
  if (all.includes('pending')) return 'running'
  return all.includes('success') ? 'passed' : 'none'
}

export async function readFile(repo, sha, path) {
  const url = `https://raw.githubusercontent.com/${base(repo).slice(6)}/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(TIME) })
    if (r.ok) return await r.text()
    console.error('github file failed', r.status)
    throw new GitError(r.status === 429 ? 'github_limit' : 'github')
  } catch (e) {
    throw e instanceof GitError ? e : new GitError('github')
  }
}
