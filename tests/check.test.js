import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hideSecrets } from '../server/ai.js'
import { applyResults, batches, clean, isReadable, outline, readJudgement } from '../server/check.js'
import { parseRepo } from '../server/github.js'
import { ago, checksOf, openProblems } from '../src/lib/check.js'
import { fakeClient, fakeFetch } from './fakes.js'

let db, git, ask, asked
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient(db) }))
const { POST } = await import('../api/check.js')

const items = (...t) => t.map((x) => ({ t: x, kind: /test/.test(x) ? 'test' : 'code', found: false }))
const row = (collection, id, data, user_id = 'me') => ({ collection, id, data, user_id, rev: 1 })
const task = (o) => ({ project: 'p', type: 'project', title: 'Login', status: 'not_started', code: true, milestone: '', effort: 10, after: [], date: '', checklist: items('Login form', 'Wrong password message', 'Login test'), ...o })
// The AI finds an item when a file has "ITEM: name". `lie` answers with made-up proof.
const robot = (lie) => (body) => {
  const text = body.contents[0].parts[0].text
  asked.push(text)
  const files = text.split('===== FILE ').slice(1).map((f) => [f.slice(0, f.indexOf('\n')), f.slice(f.indexOf('\n') + 1)])
  return {
    items: [...text.split('CODE\n')[0].matchAll(/^(\d+\.\d+) (?:\[test\] )?(.+)$/gm)].map(([, id, t]) => {
      const hit = files.find(([, b]) => b.includes(`ITEM: ${t}`))
      if (lie) return { id, found: true, ...lie, note: 'yes' }
      return { id, found: !!hit, path: hit?.[0] || '', quote: hit ? `ITEM: ${t}` : '', note: hit ? 'there' : 'missing' }
    }),
  }
}
const call = async (body, user = 'me') => {
  const r = await POST(new Request('https://x/api/check', { method: 'POST', headers: { authorization: `Bearer ${user}` }, body: JSON.stringify(body) }))
  return { status: r.status, ...(await r.json()) }
}
async function check(options) {
  let c = (await call({ action: 'start', id: 'p', ...options })).rows[0]
  for (let i = 0; c.data.state === 'running' && i < 20; i++) c = (await call({ action: 'step', id: c.id })).rows.find((r) => r.collection === 'checks')
  return c.data
}
const get = (c, id) => db.rows.find((r) => r.collection === c && r.id === id).data
const LOGIN = { 'src/login.js': 'const a = 1\n// ITEM: Login form\n', '.env': 'KEY=ITEM: Wrong password message', 'package-lock.json': '{}', 'PLAN.md': 'ITEM: Login test' }
const FULL = { ...LOGIN, 'src/errors.js': 'ITEM: Wrong password message', 'src/login.test.js': 'ITEM: Login test' }

beforeEach(() => {
  asked = []
  db = { rev: 1, rows: [row('projects', 'p', { name: 'App', repo: { owner: 'me', name: 'app', branch: 'main' }, milestones: [], dates: [] }), row('tasks', 't', task())] }
  git = { head: 'c1', calls: [], commits: { c1: LOGIN, c2: FULL } }
  ask = robot()
  vi.stubEnv('AI_API_KEY', 'k')
  vi.stubGlobal('fetch', fakeFetch(git, (b) => ask(b)))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('first check: evidence is saved, secrets and plans are never read', async () => {
  const c = await check()
  expect(c).toMatchObject({ state: 'done', commit: 'c1', full: true, before: 0, percent: 27, tests: 'none', next: [{ task: 't', step: 'Wrong password message' }] })
  expect(c.work).toBeUndefined()
  expect(get('tasks', 't')).toMatchObject({ status: 'in_progress', seen: 'c1', title: 'Login' })
  expect(get('tasks', 't').checklist[0]).toEqual({ t: 'Login form', kind: 'code', found: true, path: 'src/login.js', line: 2, quote: 'ITEM: Login form', note: 'there', commit: 'c1' })
  expect(get('projects', 'p').checked.sha).toBe('c1')
  expect(git.calls.filter((u) => u.includes('raw.'))).toEqual([expect.stringContaining('/c1/src/login.js')])
})

test('later checks read only what changed, and nothing at all without new commits', async () => {
  await check()
  asked = []
  expect(await check()).toMatchObject({ state: 'done', same: true, percent: 27 })
  expect(asked).toEqual([])
  git.head = 'c2'
  const c = await check()
  expect(c).toMatchObject({ full: false, before: 27, percent: 80, finished: ['t'] })
  expect(asked.join()).not.toMatch(/FILE src\/login\.js/)
  expect(get('tasks', 't')).toMatchObject({ status: 'code_complete' })
  // Real tests make it 100. A finished deployment does not.
  git.statuses = [{ context: 'Vercel', state: 'success' }]
  expect(await check()).toMatchObject({ tests: 'none', percent: 80 })
  git.runs = [{ name: 'unit tests', app: { slug: 'github-actions' }, status: 'completed', conclusion: 'success' }]
  expect(await check()).toMatchObject({ tests: 'passed', percent: 100, same: true })
  git.runs[0].conclusion = 'failure'
  expect(await check()).toMatchObject({ tests: 'failed', percent: 80 })
})

test('code that disappears moves the task back and says why; rewritten history is read in full', async () => {
  git.head = 'c2'
  await check()
  git.commits.c3 = LOGIN
  git.head = 'c3'
  const c = await check()
  expect(c.problems).toEqual([{ kind: 'gone', task: 't', items: ['Wrong password message', 'Login test'] }])
  expect(get('tasks', 't').status).toBe('in_progress')
  git.head = 'c2'
  git.compare = 'diverged'
  expect(await check()).toMatchObject({ full: true, percent: 80 })
  expect(await check({ full: true })).toMatchObject({ full: true, percent: 80 })
})

test('your own word wins: a check only asks', async () => {
  Object.assign(get('tasks', 't'), { status: 'verified', confirmed: '2027-01-01' })
  const c = await check()
  expect(get('tasks', 't')).toMatchObject({ status: 'verified', confirmed: '2027-01-01' })
  expect(c).toMatchObject({ percent: 100, problems: [{ kind: 'missing', task: 't', items: ['Wrong password message'] }] })
  const tasks = [{ ...get('tasks', 't'), id: 't' }]
  expect(openProblems(c, tasks)).toHaveLength(1)
  expect(openProblems(c, [{ ...tasks[0], status: 'in_progress' }])).toEqual([])
})

test('made-up evidence is refused', async () => {
  for (const lie of [{ path: 'src/ghost.js', quote: 'ITEM: Login form' }, { path: 'src/login.js', quote: 'function login() {}' }, { path: '.env', quote: 'KEY=ITEM: Wrong' }, { path: 'src/login.js', quote: '' }]) {
    ask = robot(lie)
    asked = []
    expect(await check({ full: true })).toMatchObject({ state: 'done', percent: 0 })
    expect(asked).toHaveLength(2) // asked once more, then refused
  }
})

test('substantial code without a task is asked about, once', async () => {
  const chat = 'export function chat() {}\n'.repeat(300)
  git.commits.c1 = { ...LOGIN, 'src/chat.js': chat }
  const judge = robot()
  let answer = () => ({ features: [{ name: 'Chat', files: ['src/chat.js', 'src/ghost.js'] }] })
  ask = (body) => (/belong to none of the tasks/.test(body.systemInstruction.parts[0].text) ? answer() : judge(body))
  const extra = { kind: 'extra', name: 'Chat', files: ['src/chat.js'] }
  expect((await check()).problems).toEqual([extra])
  expect((await check()).problems).toEqual([extra]) // still open without new commits
  git.commits.c2 = { ...FULL, 'src/chat.js': `${chat}//` }
  git.head = 'c2'
  expect((await check()).problems).toEqual([extra]) // and not doubled
  get('projects', 'p').known = ['src/chat.js']
  expect((await check({ full: true })).problems).toEqual([])
  // The check does not depend on this answer
  get('projects', 'p').known = []
  answer = () => new Response('{}', { status: 403 })
  expect(await check({ full: true })).toMatchObject({ state: 'done', percent: 80, problems: [] })
})

test('a failed check keeps the old progress and commit', async () => {
  await check()
  const before = structuredClone([get('tasks', 't'), get('projects', 'p')])
  const same = () => expect([get('tasks', 't'), get('projects', 'p')]).toEqual(before)
  git.head = 'c2'
  ask = () => new Response('{}', { status: 403 })
  expect(await check()).toMatchObject({ state: 'failed', error: 'no_key' })
  same()
  ask = robot()
  db.failSave = true
  expect(await check()).toMatchObject({ state: 'failed', error: 'broken' })
  same()
  db.failSave = false
  git.down = 500
  expect(await check()).toMatchObject({ state: 'failed', error: 'github' })
  git.down = 401
  expect(await check()).toMatchObject({ error: 'github_token' })
  git.down = 0
  git.private = true
  expect(await check()).toMatchObject({ error: 'repo_private' })
  same()
  git.private = false
  expect(await check()).toMatchObject({ state: 'done', percent: 80 })
})

test('one check at a time; an old one is given up', async () => {
  const a = (await call({ action: 'start', id: 'p' })).rows[0]
  expect((await call({ action: 'start', id: 'p' })).rows[0].id).toBe(a.id)
  get('checks', a.id).lock = Date.now() + 1000
  expect(await call({ action: 'step', id: a.id })).toMatchObject({ wait: 3 })
  get('checks', a.id).started = new Date(Date.now() - 11 * 60e3).toISOString()
  expect(checksOf({ checks: { [a.id]: get('checks', a.id) } }, 'p')[0]).toMatchObject({ state: 'failed', error: 'stopped' })
  await new Promise((done) => setTimeout(done, 2))
  expect((await call({ action: 'start', id: 'p' })).rows[0].id).not.toBe(a.id)
  expect(get('checks', a.id)).toMatchObject({ state: 'failed', error: 'stopped' })
})

test('only your own projects, only public repos', async () => {
  expect((await call({ action: 'start', id: 'p' }, 'none')).status).toBe(401)
  expect(await call({ action: 'start', id: 'p' }, 'other')).toEqual({ status: 422, error: 'gone' })
  const c = (await call({ action: 'start', id: 'p' })).rows[0]
  expect(await call({ action: 'step', id: c.id }, 'other')).toEqual({ status: 422, error: 'gone' })
  expect(await call({ action: 'news', id: 'p' }, 'other')).toMatchObject({ commits: 0 })
  expect(await call({ action: 'repo', repo: 'me/hidden' })).toMatchObject({ error: 'repo_private' })
  expect(await call({ action: 'repo', repo: 'me/none' })).toMatchObject({ error: 'repo_missing' })
  expect(await call({ action: 'repo', repo: 'me/app', branch: 'nope' })).toMatchObject({ error: 'repo_missing' })
  expect(await call({ action: 'repo', repo: 'https://github.com/me/app' })).toMatchObject({ repo: { owner: 'me', name: 'app', branch: 'main' } })
})

test('repo names, readable files and hidden secrets', () => {
  expect(parseRepo('https://github.com/me/my.app.git')).toEqual({ owner: 'me', name: 'my.app' })
  expect(parseRepo(' me/app/tree/main ')).toEqual({ owner: 'me', name: 'app' })
  for (const bad of ['', 'app', 'https://evil.com/me/app', 'me/..', 'a b/c']) expect(parseRepo(bad)).toBe(null)
  const can = (path, size = 100) => isReadable({ path, size })
  for (const p of ['src/a.js', 'api/x.py', '.github/workflows/test.yml', 'package.json', 'n.ipynb', 'Dockerfile', 'src/secrets/list.js']) expect([p, can(p)]).toEqual([p, true])
  for (const p of ['.env', '.env.local', 'a/.env.example', 'prod.env', 'key.pem', 'my-credentials.json', 'service-account.json', 'yarn.lock', 'package-lock.json', 'node_modules/a.js', 'x/dist/a.js', 'a.min.js', 'logo.png', 'README.md', '.git/config', '.aws/credentials']) expect([p, can(p)]).toEqual([p, false])
  expect(can('big.js', 3e5)).toBe(false)
  expect(hideSecrets("const token = request.headers.get('x')", true)).toMatch(/request\.headers/)
  expect(hideSecrets("password: 'hunter2222'", true)).not.toMatch(/hunter/)
  expect(clean('n.ipynb', JSON.stringify({ cells: [{ cell_type: 'code', source: ['x = 1\n', 'y'], outputs: ['big'] }, { cell_type: 'markdown', source: 'no' }] }))).toBe('x = 1\ny')
})

test('groups stay small; a moved line keeps its proof', () => {
  const sizes = new Map([['a', 50000], ['b', 50000], ['c', 50000], ['d', 50000]])
  const jobs = [1, 2, 3].map((id) => ({ id, items: [0] }))
  const groups = batches(jobs, (id) => ({ 1: ['a', 'b'], 2: ['b', 'c'], 3: ['d'] })[id], sizes)
  expect(groups.map((g) => [g.jobs.length, g.files])).toEqual([[2, ['a', 'b', 'c']], [1, ['d']]])
  const t = [{ id: 't', checklist: [{ t: 'x', found: true, path: 'a.js', quote: 'const login = 1' }] }]
  const { results } = readJudgement({ items: [{ id: '1.1', found: false, note: 'no' }] }, [{ id: 't', items: [0] }], t, { 'a.js': '\n\n  const  login = 1' })
  expect(results.t.x).toMatchObject({ found: true, line: 3 })
  expect(applyResults([{ id: 's', code: false, status: 'in_progress', checklist: [] }], {}, { sha: 'c' }).tasks[0].status).toBe('in_progress')
})

test('outlines name functions and tests', () => {
  expect(outline("import x from 'y'\nexport const add = 1\nasync function go() {\n  const inner = 2\n}\ntest('adds two', () => {})\nclass A:\n    def run(self):")).toBe('add, go, adds two, A, run')
})
test('a big repo: files are chosen first, and only real ones count', async () => {
  git.commits.c1 = { ...LOGIN, 'src/big.js': 'const big = 1\n'.repeat(9000) }
  const judge = robot()
  ask = (body) => (/files of a code repository/.test(body.systemInstruction.parts[0].text) ? { tasks: [{ id: 't', files: ['src/ghost.js', '.env', 'src/login.js'] }] } : judge(body))
  expect(await check()).toMatchObject({ state: 'done', percent: 27 })
  expect(asked[0]).not.toMatch(/ghost|big|FILE \.env/)
})
test('how long ago', () => {
  const now = Date.parse('2027-01-04T12:00:00Z')
  expect(['2027-01-04T11:59:50Z', '2027-01-04T11:30:00Z', '2027-01-04T10:00:00Z', '2027-01-01T12:00:00Z'].map((t) => ago(t, now))).toEqual(['just now', '30 min ago', '2 h ago', '3 days ago'])
})
