// The Check button. A check runs in short steps, each a request of its own, so no time limit
// cuts it off. Its row in `checks` holds the state. Results are saved together at the very end,
// so a check that fails leaves everything as it was.
import { createClient } from '@supabase/supabase-js'
import { AiError, MODELS, askJson } from '../server/ai.js'
import { JUDGE, JUDGE_SCHEMA, PICK, PICK_SCHEMA, WHOLE, applyResults, batches, clean, isReadable, judgeText, needsFull, outline, pickText, readJudgement, readPick, toJudge } from '../server/check.js'
import { GitError, changes, latest, parseRepo, readFile, repoInfo, testResult, tree } from '../server/github.js'
import { CHECK_LIMIT } from '../src/lib/check.js'
import { doNext, isDropped, projectNumbers } from '../src/lib/progress.js'
import { indianDay } from '../src/lib/reminders.js'

const STEP_TIME = 150e3 // vercel.json allows this function 180 seconds
const TRIES = 4 // how often a step may meet a busy AI service

class Stop extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

function store(client, userId) {
  const cols = 'collection,id,data,rev'
  const ok = ({ data, error }) => {
    if (error) throw Object.assign(new Error(error.message), { code: error.code })
    return data
  }
  const mine = () => client.from('docs').select(cols).eq('user_id', userId)
  return {
    get: async (c, id) => ok(await mine().eq('collection', c).eq('id', id))[0],
    of: async (c, project) => ok(await mine().eq('collection', c).eq('data->>project', project)),
    insert: async (c, id, data) => ok(await client.from('docs').insert({ user_id: userId, collection: c, id, data }).select(cols))[0],
    // Only if nobody changed the row in the meantime.
    update: async (row, data) =>
      ok(await client.from('docs').update({ data }).eq('user_id', userId).eq('collection', row.collection).eq('id', row.id).eq('rev', row.rev).select(cols))[0],
    saveAll: async (rows) => ok(await client.from('docs').upsert(rows.map((r) => ({ user_id: userId, collection: r.collection, id: r.id, data: r.data }))).select(cols)),
  }
}

async function inTurns(items, size, work) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work))
}
const withId = (rows) => rows.map((r) => ({ ...r.data, id: r.id }))

async function start(db, projectId, full) {
  const project = await db.get('projects', projectId)
  if (!project) throw new Stop('gone')
  if (!project.data.repo) throw new Stop('no_repo')
  const running = (await db.of('checks', projectId)).find((c) => c.data.state === 'running')
  if (running) {
    if (Date.now() - Date.parse(running.data.started) < CHECK_LIMIT) return running
    await db.update(running, failed(running.data, 'stopped'))
  }
  const now = new Date().toISOString()
  try {
    return await db.insert('checks', `${projectId.slice(0, 80)}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, { project: projectId, state: 'running', step: 'reading', started: now, full: !!full })
  } catch (e) {
    if (e.code !== '23505') throw e
    const other = (await db.of('checks', projectId)).find((c) => c.data.state === 'running') // another device was faster
    if (!other) throw e
    return other
  }
}

const failed = ({ work: _, lock: __, ...c }, error) => ({ ...c, state: 'failed', error, ended: new Date().toISOString() })

async function read(check, project, tasks) {
  const repo = project.repo
  await repoInfo(repo) // still there, and still public
  const sha = await latest(repo)
  const old = !check.full && project.checked?.sha
  const base = { ...check, commit: sha, repo }
  if (old === sha && !needsFull(tasks)) return { ...base, same: true, step: 'updating', done: 0, total: 0, work: { results: {} } }
  const diff = old && !needsFull(tasks) ? await changes(repo, old, sha) : null
  const files = (await tree(repo, sha)).filter(isReadable)
  const sizes = new Map(files.map((f) => [f.path, f.size]))
  const changed = diff && new Set(diff.paths)
  const pool = changed ? files.filter((f) => changed.has(f.path)) : files
  const by = new Map(tasks.map((t) => [t.id, t]))
  // With no new code to look at, only what lost its proof is judged.
  const jobs = toJudge(tasks, changed)
    .map((j) => ({ ...j, items: j.items.filter((i) => pool.length || by.get(j.id).checklist[i].found) }))
    .filter((j) => j.items.length)
  const proofs = (id) => jobs.find((j) => j.id === id).items.map((i) => by.get(id).checklist[i].path).filter(Boolean)

  let picked = null
  const models = [...MODELS]
  const size = pool.reduce((a, f) => a + f.size, 0)
  if (jobs.length && size > WHOLE) {
    const outlines = {}
    // A very large repo is judged by its file names alone.
    if (size < 4e6 && pool.length <= 300) await inTurns(pool, 20, async (f) => (outlines[f.path] = outline(clean(f.path, await readFile(repo, sha, f.path)))))
    picked = readPick(await askJson({ system: PICK, text: pickText(jobs.map((j) => by.get(j.id)), pool, outlines), schema: PICK_SCHEMA, models, signal: AbortSignal.timeout(STEP_TIME), check: (v) => (Array.isArray(v?.tasks) ? [] : ['there is no list of tasks']) }), sizes)
  }
  const todo = batches(jobs, (id) => [...proofs(id), ...(picked ? picked[id] || [] : pool.map((f) => f.path))], sizes)
  return { ...base, full: !changed, step: todo.length ? 'comparing' : 'updating', done: 0, total: todo.length, work: { todo, results: {}, models } }
}

async function compare(check, tasks) {
  const { todo, results, models } = check.work
  const live = new Map(tasks.map((t) => [t.id, t]))
  // A task may have been changed or removed since the check began.
  const jobs = todo[0].jobs.map((j) => ({ ...j, items: j.items.filter((i) => live.get(j.id)?.checklist?.[i]) })).filter((j) => j.items.length)
  const files = {}
  await Promise.all(todo[0].files.map(async (p) => (files[p] = clean(p, await readFile(check.repo, check.commit, p)))))
  let answer = { items: jobs.flatMap((j, n) => j.items.map((i) => ({ id: `${n + 1}.${i + 1}`, found: false, note: 'No code for this yet.' }))) }
  let usable
  if (jobs.length && Object.values(files).some(Boolean))
    try {
      answer = await askJson({
        system: JUDGE, text: judgeText(jobs, tasks, files), schema: JUDGE_SCHEMA, models, signal: AbortSignal.timeout(STEP_TIME),
        check: (v, lastTry) => {
          if (!Array.isArray(v?.items)) return ['there is no list of items']
          usable = v
          return lastTry ? [] : readJudgement(v, jobs, tasks, files).faults
        },
      })
    } catch (e) {
      if (!usable || !(e instanceof AiError)) throw e
      answer = usable // the second try failed. What the first one could not prove counts as not found
    }
  const judged = readJudgement(answer, jobs, tasks, files).results
  return { ...check, step: todo.length > 1 ? 'comparing' : 'updating', done: check.done + 1, tries: 0, work: { todo: todo.slice(1), results: { ...results, ...judged }, models } }
}

async function finish(db, row) {
  const { work, lock: _, tries: __, ...check } = row.data
  const tests = await testResult(check.repo, check.commit)
  const [projectRow, taskRows] = await Promise.all([db.get('projects', check.project), db.of('tasks', check.project)])
  if (!projectRow) throw new Stop('gone')
  const project = projectRow.data
  if (JSON.stringify(project.repo) !== JSON.stringify(check.repo)) throw new Stop('repo_changed')
  const before = withId(taskRows)
  const today = indianDay(Date.now())
  const { tasks, problems, finished } = applyResults(before, work.results, { sha: check.commit, passed: tests === 'passed', full: check.full })
  const was = projectNumbers(project, before, today)
  const n = projectNumbers(project, tasks, today)
  const at = new Date().toISOString()
  const data = {
    ...check, state: 'done', step: 'done', ended: at, tests, before: was.percent, percent: n.percent, planned: n.plannedPercent, score: n.score, health: n.health,
    problems, finished, next: doNext(tasks, today).map(({ task, step }) => ({ task: task.id, step })),
  }
  const changed = tasks.filter((t, i) => t !== before[i] && !isDropped(t))
  // Together, so that progress and the last checked commit always belong to each other.
  return db.saveAll([
    { ...row, data },
    { ...projectRow, data: { ...project, checked: { sha: check.commit, at } } },
    ...changed.map(({ id, ...d }) => ({ collection: 'tasks', id, data: d })),
  ])
}

// Does the next step of a check. Returns the rows that changed.
async function step(db, id) {
  let row = await db.get('checks', id)
  if (!row) throw new Stop('gone')
  if (row.data.state !== 'running') return { rows: [row] }
  if (Date.now() - Date.parse(row.data.started) >= CHECK_LIMIT) return { rows: [(await db.update(row, failed(row.data, 'stopped'))) || row] }
  if (row.data.lock > Date.now()) return { rows: [row], wait: 3 } // another device is on it
  row = await db.update(row, { ...row.data, lock: Date.now() + 180e3 })
  if (!row) return { rows: [], wait: 3 }
  try {
    if (row.data.step === 'updating') return { rows: await finish(db, row) }
    const [project, taskRows] = await Promise.all([db.get('projects', row.data.project), db.of('tasks', row.data.project)])
    if (!project) throw new Stop('gone')
    const tasks = withId(taskRows)
    const next = row.data.step === 'reading' ? await read(row.data, project.data, tasks) : await compare(row.data, tasks)
    const { lock: _, ...data } = next
    return { rows: [await db.update(row, data)].filter(Boolean) }
  } catch (e) {
    const code = e instanceof Stop || e instanceof GitError || e instanceof AiError ? e.code : 'broken'
    if (code === 'broken') console.error('check failed', e)
    const { lock: _, ...data } = row.data
    const tries = (data.tries || 0) + 1
    if (['limit', 'unavailable'].includes(code) && tries < TRIES)
      return { rows: [await db.update(row, { ...data, tries })].filter(Boolean), wait: 15 }
    return { rows: [await db.update(row, failed(row.data, code))].filter(Boolean) }
  }
}

export async function POST(request) {
  const fail = (error, status) => Response.json({ error }, { status })
  const authorization = request.headers.get('authorization') || ''
  const token = authorization.replace(/^Bearer /, '')
  if (!token) return fail('signed_out', 401)
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: authorization } } })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data.user) return fail('signed_out', 401)
  const db = store(client, data.user.id)
  const body = (await request.json().catch(() => null)) || {}
  const id = typeof body.id === 'string' ? body.id : ''
  try {
    if (body.action === 'repo') {
      const wanted = parseRepo(body.repo)
      if (!wanted) return fail('repo_name', 400)
      const repo = await repoInfo(wanted)
      if (typeof body.branch === 'string' && body.branch.trim()) repo.branch = body.branch.trim().slice(0, 200)
      await latest(repo) // the branch exists
      return Response.json({ repo })
    }
    if (body.action === 'news') {
      const p = (await db.get('projects', id))?.data
      if (!p?.repo || !p.checked?.sha) return Response.json({ commits: 0 })
      await repoInfo(p.repo)
      const sha = await latest(p.repo)
      return Response.json({ commits: sha === p.checked.sha ? 0 : (await changes(p.repo, p.checked.sha, sha))?.commits ?? null })
    }
    if (body.action === 'start') return Response.json({ rows: [await start(db, id, body.full)] })
    if (body.action === 'step') return Response.json(await step(db, id))
    return fail('bad_request', 400)
  } catch (e) {
    if (e instanceof Stop || e instanceof GitError) return fail(e.code, 422)
    throw e
  }
}
