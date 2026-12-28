import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AiError, askJson, hideSecrets } from '../server/ai.js'
import { gaps, isWritten, planDocs, planOf, problem, readPlan, toDraft, withDeadline } from '../src/lib/plan.js'
import { projectNumbers } from '../src/lib/progress.js'

const TEXT = 'Clinic app. Deadline 20 Jan 2027. Login by 2027-01-08 takes 10 hours. Records, 7.5h. Slides.'
const items = ['Login form', 'Wrong password message', 'Write a login test'].map((t, i) => ({ t, kind: i === 2 ? 'test' : 'code' }))
const task = (o) => ({ id: 't1', title: 'Login', description: '', milestone: 'm1', effort: 10, due: '2027-01-08', after: [], code: true, checklist: items, ...o })
const raw = (o) => ({ name: 'Clinic', goal: 'Help a clinic', deadline: '2027-01-20', milestones: [{ id: 'm1', name: 'Start', due: '' }], tasks: [task(), task({ id: 't2', title: 'Slides', code: false, checklist: [], effort: 0, due: '', after: ['t1'] })], ...o })

test('dates count only when the text has them', () => {
  const has = (d, s) => isWritten(d, s)
  for (const s of ['by 20 Jan', '20th January 2027', 'January 20', 'Jan. 20th', '2027-01-20', '20/01/2027', '20-1-27', '18-20 Jan', '20 to 25 January', 'Jan 18 – 20'])
    expect([s, has('2027-01-20', s)]).toEqual([s, true])
  for (const s of ['120 January sales', 'January 2027', '20 hours in January', '20 Feb', 'version 1.20', 'Jan 201', '2 Jan'])
    expect([s, has('2027-01-20', s)]).toEqual([s, false])
})

test('invented dates and hours are emptied, and the review points them out', () => {
  const { plan, errors } = readPlan(raw({ deadline: '2027-02-15', tasks: [task({ due: '2027-01-09', effort: 6 }), task({ id: 't2', effort: 7.5, due: '2027-02-31' })] }), TEXT)
  expect(errors).toEqual([])
  expect(plan.deadline).toBe('')
  expect(plan.tasks.map((t) => [t.due, t.effort])).toEqual([['', ''], ['', 7.5]])
  expect(gaps(plan)).toEqual({ deadline: true, dates: 2, effort: 1, checklist: 0 })
})

test('answers that make no sense are refused', () => {
  const errors = (o) => readPlan(raw(o), TEXT).errors.join()
  expect(errors({})).toBe('')
  for (const bad of [null, 'text', [], { tasks: [] }]) expect(readPlan(bad, TEXT).errors).toHaveLength(1)
  expect(errors({ tasks: [] })).toMatch(/no tasks/)
  expect(errors({ tasks: [task(), task()] })).toMatch(/own id/)
  expect(errors({ tasks: [task({ title: ' ' })] })).toMatch(/no title/)
  expect(errors({ tasks: [task({ milestone: 'm9' })] })).toMatch(/milestone that does not exist/)
  expect(errors({ tasks: [task({ after: ['t9'] })] })).toMatch(/task that does not exist/)
  expect(errors({ tasks: [task({ after: ['t2'] }), task({ id: 't2', after: ['t1'] })] })).toMatch(/circle/)
  expect(readPlan(raw({ tasks: [task({ checklist: items.slice(1) })] }), TEXT).thin).toEqual(['t1'])
})

test('approving saves the project, version 1 and linked tasks, and keeps the project as it was', () => {
  let n = 0
  const draft = toDraft(readPlan(raw(), TEXT).plan, () => `id${++n}`)
  const project = { name: 'Clinic', kind: 'college', status: 'active', notes: 'mine', checklist: [{ t: 'x', d: true }], dates: [{ label: 'Review', date: '2027-01-02' }] }
  const docs = planDocs({ draft, source: TEXT, project, projectId: 'p', now: '2027-01-01' })
  expect(docs.map((d) => d.c)).toEqual(['projects', 'plans', 'tasks', 'tasks'])
  expect(docs[0].data).toMatchObject({ notes: 'mine', checklist: project.checklist, kind: 'college', dates: [project.dates[0], { label: 'Deadline', date: '2027-01-20' }] })
  expect(docs[1].data).toMatchObject({ project: 'p', version: 1, text: TEXT })
  expect(docs[3].data).toMatchObject({ project: 'p', type: 'project', date: '', status: 'not_started', after: [docs[2].id], milestone: docs[0].data.milestones[0].id })
  expect(docs[2].data.checklist[0]).toEqual({ t: 'Login form', kind: 'code', found: false })
  expect(projectNumbers(docs[0].data, docs.slice(2).map((d) => d.data), '2027-01-01')).toMatchObject({ total: 12, percent: 0, health: 'on_track', estimated: true })
  expect(planOf({ plans: { a: { project: 'p', version: 1 }, b: { project: 'p', version: 2 }, c: { project: 'q', version: 9 } } }, 'p').version).toBe(2)
})

test('deadline moves instead of doubling; the review stops unusable plans', () => {
  const dates = [{ label: 'Submission', date: '2027-01-10', time: '17:00' }]
  expect(withDeadline(dates, '2027-01-12')).toEqual([{ label: 'Submission', date: '2027-01-12', time: '17:00' }])
  expect(withDeadline(dates, '')).toBe(dates)
  const { plan } = readPlan(raw(), TEXT)
  expect(problem(plan)).toBe('')
  expect(problem({ ...plan, name: ' ' })).toMatch(/name/)
  expect(problem({ ...plan, tasks: [task({ after: ['t1'] })] })).toMatch(/wait for each other/)
})

test('secrets are hidden before a text is sent', () => {
  const s = hideSecrets('key sk-abcdefghijklmnopqrstuv, password: hunter22 and postgres://me:pa55word@host/db. Token refresh by 20 Jan.')
  expect(s).not.toMatch(/abcdefgh|hunter22|pa55word/)
  expect(s).toMatch(/Token refresh by 20 Jan/)
})

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { getUser: async (t) => (t === 'good' ? { data: { user: { id: 'u' } } } : { data: {}, error: 'x' }) } }) }))

/* The AI service is always a stand-in here. */
const reply = (text, status = 200, finishReason = 'STOP') => new Response(JSON.stringify(status === 200 ? { candidates: [{ finishReason, content: { parts: [{ text }] } }] } : { error: { status: 'X' } }), { status })
const run = (check = () => []) => askJson({ system: 's', text: 't', schema: {}, check, pause: 0 })
beforeEach(() => {
  vi.stubEnv('AI_API_KEY', 'k')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const code = (p) => p.then(() => 'ok', (e) => (e instanceof AiError ? e.code : e))

test('AI: a faulty answer is asked for once more, then refused', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(reply('{"half":')).mockResolvedValueOnce(reply('{"a":1}'))
  vi.stubGlobal('fetch', fetch)
  expect(await run()).toEqual({ a: 1 })
  expect(fetch.mock.calls[1][1].body).toMatch(/not complete JSON/)
  fetch.mockReset().mockImplementation(async () => reply('{"a":1}'))
  expect(await code(run(() => ['bad']))).toBe('invalid')
  expect(fetch).toHaveBeenCalledTimes(2)
  fetch.mockReset().mockImplementation(async () => reply('{"a":1}', 200, 'MAX_TOKENS'))
  expect(await code(run())).toBe('invalid')
})
test('AI: limits, outages and a missing key', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(reply('', 429)).mockResolvedValueOnce(reply('{"b":2}'))
  vi.stubGlobal('fetch', fetch)
  expect(await run()).toEqual({ b: 2 })
  fetch.mockReset().mockImplementation(async (url) => (/lite/.test(url) ? reply('{"b":') : reply('', 503)))
  expect(await code(run())).toBe('invalid')
  expect(fetch.mock.calls.map(([url]) => /lite/.test(url))).toEqual([false, true, true]) // the failed one is not asked again
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
  fetch.mockReset().mockImplementation(async (url, { signal }) => (signal.aborted ? Promise.reject(signal.reason) : reply('{"c":3}')))
  expect(await run()).toEqual({ c: 3 }) // a model that hangs is given up
  fetch.mockReset().mockImplementation(async () => reply('', 429))
  expect(await code(run())).toBe('limit')
  fetch.mockReset().mockRejectedValue(new TypeError('network'))
  expect(await code(run())).toBe('unavailable')
  fetch.mockReset().mockImplementation(async () => reply('', 403))
  expect(await code(run())).toBe('no_key')
  vi.stubEnv('AI_API_KEY', '')
  expect(await code(run())).toBe('no_key')
})

test('the plan service: signed-in only, and a usable first answer survives a failed second try', async () => {
  const { POST } = await import('../api/plan.js')
  const call = (token, text) => POST(new Request('https://x/api/plan', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ text }) }))
  const thin = JSON.stringify(raw({ tasks: [task({ checklist: items.slice(1) })] }))
  const fetch = vi.fn().mockResolvedValueOnce(reply(thin)).mockImplementation(async () => reply('', 403))
  vi.stubGlobal('fetch', fetch)
  expect((await call('bad', TEXT)).status).toBe(401)
  expect((await call('good', 'short')).status).toBe(400)
  expect((await call('good', 'x'.repeat(100001))).status).toBe(413)
  expect(fetch).not.toHaveBeenCalled()
  const r = await call('good', TEXT)
  expect(r.status).toBe(200)
  expect((await r.json()).plan.tasks[0].checklist).toHaveLength(2)
  expect((await call('good', TEXT)).status).toBe(503)
})
