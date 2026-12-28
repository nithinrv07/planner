import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { lastActivity, questions } from '../src/lib/check.js'
import { plansOf } from '../src/lib/plan.js'
import { correctTask, finishTask, projectNumbers, statusOf, unconfirmTask } from '../src/lib/progress.js'
import { direction } from '../src/lib/swipe.js'
import { describe, readUpdate, updateDocs, updateText } from '../src/lib/update.js'
import { applyResults, isLogic, readExtra } from '../server/check.js'
import { fakeClient, fakeFetch } from './fakes.js'

let db, git, ask
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient(db) }))
const { POST } = await import('../api/update.js')
const today = '2027-01-04' // a Monday
const T = (id, title, o = {}) => ({ id, project: 'p', type: 'project', title, status: 'not_started', code: true, milestone: 'm1', effort: 10, after: [], checklist: [{ t: 'a', kind: 'code', found: false }, { t: 'b', kind: 'code', found: false }], ...o })
const tasks = [T('l', 'Login'), T('u', 'Upload API', { blocked: false }), T('c', 'Chatbot'), T('s', 'Slides', { code: false, checklist: [] }), T('d', 'Done one', { status: 'verified' })]
const about = { tasks, milestones: [{ id: 'm1', name: 'One' }], words: 'Login is done, API is stuck on the server, dropping the chatbot. Slides due 20 Jan, 6 hours. Tests by Friday, not tomorrow.', today }
const read = (...changes) => readUpdate({ changes }, about)
const item = (t, kind = 'code') => ({ t, kind })
const date = (d) => d

test('only sensible changes survive', () => {
  expect(read({ kind: 'done', task: 'T1' }, { kind: 'blocked', task: 'T2', why: 'server' }, { kind: 'drop', task: 'T3' }, { kind: 'due', task: 'T4', due: '2027-01-20' }, { kind: 'effort', task: 'T4', effort: 6 })).toEqual({
    faults: [],
    changes: [{ kind: 'done', task: 'l' }, { kind: 'blocked', task: 'u', why: 'server' }, { kind: 'drop', task: 'c' }, { kind: 'due', task: 's', due: '2027-01-20' }, { kind: 'effort', task: 's', effort: 6 }],
  })
  // Made-up tasks, dates and hours, repeats, and what is already so
  const bad = read({ kind: 'done', task: 'T9' }, { kind: 'done', task: 'l' }, { kind: 'due', task: 'T1', due: '2027-03-01' }, { kind: 'effort', task: 'T1', effort: 99 }, { kind: 'done', task: 'T5' }, { kind: 'unblocked', task: 'T1' }, { kind: 'hack', task: 'T1' }, null)
  expect(bad.changes).toEqual([])
  expect(bad.faults).toHaveLength(2)
  expect(read({ kind: 'done', task: 'T1' }, { kind: 'drop', task: 'T1' }).changes).toHaveLength(1)
  expect(readUpdate({}, about).faults).toHaveLength(1)
  // Weekdays count, but only the right day
  expect(read({ kind: 'due', task: 'T1', due: '2027-01-08' }).changes).toHaveLength(1)
  expect(read({ kind: 'due', task: 'T1', due: '2027-01-07' }).changes).toHaveLength(0)
})

test('new tasks', () => {
  const good = { kind: 'add', title: 'Export', code: true, milestone: 'M1', due: '2027-05-05', effort: 77, checklist: [item('a'), item('b'), item('c', 'test')] }
  expect(read(good, good, { kind: 'add', title: ' login!' })).toEqual({ faults: [], changes: [{ kind: 'add', title: 'Export', code: true, milestone: 'm1', due: '', effort: '', checklist: [item('a'), item('b'), item('c', 'test')] }] })
  expect(read({ kind: 'add', title: 'Thin', checklist: [] }).faults).toHaveLength(1)
  expect(updateText(tasks, about.milestones, 'x')).toMatch('T1: Login (Not started, M1)')
})

test('saving: only ticked changes, and a new version only when the plan changes', () => {
  let n = 0
  const save = (changes, words = 'w') => updateDocs({ changes, tasks, plan: { version: 1, text: 'orig', plan: { tasks: [{ id: 'l' }, { id: 'c' }] } }, projectId: 'p', words, now: today, time: 'T', newId: () => `n${++n}`, date })
  expect(save([])).toEqual([{ c: 'updates', id: 'n1', data: { project: 'p', text: 'w', changes: [], created: 'T' } }])
  const docs = save([{ kind: 'done', task: 'l' }, { kind: 'effort', task: 'l', effort: 4 }, { kind: 'done', task: 's' }])
  expect(docs.map((d) => d.c)).toEqual(['updates', 'tasks', 'tasks'])
  expect(docs[1]).toMatchObject({ id: 'l', data: { status: 'code_complete', said: today, effort: 4, title: 'Login' } })
  expect(docs[1].data.id).toBeUndefined()
  expect(docs[2].data).toMatchObject({ status: 'verified', confirmed: today })
  const plan = save([{ kind: 'drop', task: 'c' }, { kind: 'add', title: 'Export', code: true, checklist: [item('a')], milestone: '', due: '', effort: '' }]).at(-1)
  expect(plan).toMatchObject({ c: 'plans', id: 'p-2', data: { version: 2, project: 'p', summary: ['Drop: Chatbot', 'New task: Export'] } })
  expect(plan.data.plan.tasks.map((t) => t.title || t.id)).toEqual(['l', 'Export'])
  expect(plansOf({ plans: { b: { project: 'p', version: 2 }, a: { project: 'p', version: 1 }, x: { project: 'q', version: 1 } } }, 'p').map((p) => p.id)).toEqual(['a', 'b'])
  expect(describe({ kind: 'due', due: '2027-01-20' }, 'X', date)).toBe('X: due 2027-01-20')
})

test('a check never overwrites what you said, it asks', () => {
  const found = (n) => ({ l: Object.fromEntries(['a', 'b'].map((t, i) => [t, { found: i < n, path: 'x.js', quote: 'q', note: '' }])) })
  const run = (t, n) => {
    const r = applyResults([t], found(n), { sha: 'c', passed: false })
    const q = questions({ project: { status: 'active' }, tasks: r.tasks, check: { problems: r.problems }, updates: [], plans: [], now: today, news: 0 })
    return [statusOf(r.tasks[0]), r.tasks[0].said, q.map((x) => x.kind)]
  }
  const said = { ...tasks[0], ...finishTask(tasks[0], today) }
  expect(run(said, 1)).toEqual(['code_complete', today, ['missing']])
  expect(run({ ...said, okay: ['b'] }, 1)[2]).toEqual([])
  expect(run(said, 2)).toEqual(['code_complete', '', []])
  const low = { ...tasks[0], ...correctTask('in_progress', 'crashes', today) }
  expect(run(low, 2)).toEqual(['in_progress', '', ['found']])
  expect(run(low, 1)).toEqual(['in_progress', '', []])
  expect(run({ ...tasks[0], ...correctTask('verified', '', today) }, 0)).toEqual(['verified', '', ['missing']])
  expect(run({ ...low, ...unconfirmTask(low) }, 2)[0]).toBe('code_complete')
  expect(run({ ...tasks[0], status: 'in_progress', began: today }, 0)[0]).toBe('in_progress')
  expect(projectNumbers({}, [said], today).percent).toBe(80)
})

test('questions: blocked tasks, silence and code without a task', () => {
  const base = { project: { status: 'active', checked: { pushed: '2026-12-30T10:00:00Z' } }, tasks: [T('a', 'API', { blocked: true, blockedWhy: 'key' }), T('b', 'B', { after: ['a'] })], updates: [], plans: [], now: today, news: 0 }
  expect(questions(base).map((q) => q.text)).toEqual(['"API" is blocked and holds up 1 task.', 'No commits or updates for 5 days. Are you blocked?'])
  expect(lastActivity(base)).toBe('2026-12-30')
  for (const quiet of [{ news: 2 }, { finished: true }, { updates: [{ created: '2027-01-03T10:00:00Z' }] }, { project: { ...base.project, status: 'paused' } }]) expect(questions({ ...base, ...quiet })).toHaveLength(1)
  const check = { problems: [{ kind: 'extra', name: 'Chat', files: ['a.js'] }] }
  expect(questions({ ...base, check }).some((q) => q.kind === 'extra')).toBe(true)
  expect(questions({ ...base, check, project: { ...base.project, known: ['a.js'] } }).some((q) => q.kind === 'extra')).toBe(false)
  const sizes = { 'a.js': 5000, 'b.js': 100 }
  expect(readExtra({ features: [{ name: 'Chat', files: ['a.js', 'ghost.js'] }, { name: 'Small', files: ['b.js'] }, { name: 'Again', files: ['a.js'] }, { name: 'Ghost', files: ['ghost.js'] }] }, sizes)).toEqual([{ name: 'Chat', files: ['a.js'] }])
  expect(['src/a.js', 'a.test.js', 'tests/a.js', 'vite.config.js', 'a.css'].map(isLogic)).toEqual([true, false, false, false, false])
})

test('swipes', () => {
  const go = (x, y) => direction({ x: 200, y: 200 }, { x, y })
  expect([go(100, 210), go(300, 190), go(190, 200), go(140, 100), go(200, 20)]).toEqual([1, -1, 0, 0, 0])
})

beforeEach(() => {
  db = { rev: 1, rows: [{ collection: 'projects', id: 'p', user_id: 'me', data: { milestones: [] } }, ...tasks.map(({ id, ...data }) => ({ collection: 'tasks', id, user_id: 'me', data }))] }
  git = { calls: [], commits: {} }
  vi.stubEnv('AI_API_KEY', 'k')
  vi.stubGlobal('fetch', fakeFetch(git, (b) => ask(b)))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const call = async (body, user = 'me') => {
  const r = await POST(new Request('https://x', { method: 'POST', headers: { authorization: `Bearer ${user}` }, body: JSON.stringify(body) }))
  return { status: r.status, ...(await r.json()) }
}
test('the server proposes, and saves nothing', async () => {
  const before = structuredClone(db.rows)
  let n = 0
  ask = (body) => (n++, expect(body.contents[0].parts[0].text).toMatch('Login'), { changes: [{ kind: 'done', task: 'T1' }, { kind: 'done', task: 'T44' }] })
  expect(await call({ id: 'p', text: 'Login is done' })).toEqual({ status: 200, changes: [{ kind: 'done', task: 'l' }] })
  expect(n).toBe(2) // the made-up task was sent back once
  expect(db.rows).toEqual(before)
  expect((await call({ id: 'p', text: 'x' }, 'other')).status).toBe(404)
  expect((await call({ id: 'p', text: 'x' }, 'none')).status).toBe(401)
  expect((await call({ id: 'p', text: '  ' })).error).toBe('empty')
  ask = () => new Response('{}', { status: 403 })
  expect((await call({ id: 'p', text: 'x' })).error).toBe('no_key')
})
