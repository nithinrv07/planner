// The Check button. A check runs in short steps, each a request of its own, so no time limit
// cuts it off. Its row in `checks` holds the state. Results are saved together at the very end,
// so a check that fails leaves everything as it was.
import { AiError, MODELS, askJson } from '../server/ai.js'
import { EXTRA, EXTRA_SCHEMA, JUDGE, JUDGE_SCHEMA, PICK, PICK_SCHEMA, WHOLE, applyResults, batches, clean, isLogic, isReadable, isSubstantial, judgeText, needsFull, outline, pickText, readExtra, readJudgement, readPick, toJudge } from '../server/check.js'
import { signedIn, withId } from '../server/db.js'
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

async function inTurns(items, size, work) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work))
}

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

async function read(check, project, tasks, last) {
  const repo = project.repo
  await repoInfo(repo) // still there, and still public
  const { sha, at: pushed } = await latest(repo)
  const old = !check.full && project.checked?.sha
  const base = { ...check, commit: sha, pushed, repo }
  const before = (last?.problems || []).filter((p) => p.kind === 'extra')
  if (old === sha && !needsFull(tasks)) return { ...base, same: true, step: 'updating', done: 0, total: 0, work: { results: {}, extra: before } }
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

  // Code that no task explains is looked for in files that are new since the last check.
  const known = new Set([...(project.known || []), ...(changed ? before.flatMap((p) => p.files) : [])])
  const loose = Object.fromEntries(pool.filter((f) => isLogic(f.path) && !known.has(f.path)).slice(0, 300).map((f) => [f.path, f.size]))
  const extra = changed ? before.filter((p) => p.files.some((f) => sizes.has(f))) : []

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
  const look = isSubstantial(Object.keys(loose), loose)
  const total = todo.length + (look ? 1 : 0)
  return { ...base, full: !changed, step: total ? 'comparing' : 'updating', done: 0, total, work: { todo, results: {}, extra, ...(look && { loose }), models } }
}

async function compare(check, tasks) {
  const { todo, results, models } = check.work
  if (!todo.length) return lookForExtra(check, tasks)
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
  return { ...check, step: todo.length > 1 || check.work.loose ? 'comparing' : 'updating', done: check.done + 1, tries: 0, work: { ...check.work, todo: todo.slice(1), results: { ...results, ...judged }, models } }
}

// Asks which features belong to no task. The check does not depend on it, so a missing answer does not fail it.
async function lookForExtra(check, tasks) {
  const { loose, results, models, extra } = check.work
  const next = { ...check, step: 'updating', done: check.done + 1, tries: 0 }
  const proofs = new Set([...tasks.flatMap((t) => t.checklist || []), ...Object.values(results).flatMap((r) => Object.values(r))].filter((i) => i.found).map((i) => i.path))
  const sizes = Object.fromEntries(Object.entries(loose).filter(([p]) => !proofs.has(p)))
  const paths = Object.keys(sizes)
  let found = []
  if (isSubstantial(paths, sizes))
    try {
      const outlines = {}
      await inTurns(paths, 20, async (p) => (outlines[p] = outline(clean(p, await readFile(check.repo, check.commit, p)))))
      const live = tasks.filter((t) => !isDropped(t)).map((t) => ({ ...t, checklist: t.checklist || [] }))
      const answer = await askJson({ system: EXTRA, text: pickText(live, paths.map((path) => ({ path })), outlines), schema: EXTRA_SCHEMA, models, signal: AbortSignal.timeout(STEP_TIME), check: (v) => (Array.isArray(v?.features) ? [] : ['there is no list of features']) })
      found = readExtra(answer, sizes).map((f) => ({ kind: 'extra', ...f }))
    } catch (e) {
      if (!(e instanceof AiError || e instanceof GitError)) throw e
      console.error('looking for extra code failed', e.code)
    }
  return { ...next, work: { ...check.work, loose: null, extra: [...extra, ...found] } }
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
    problems: [...problems, ...work.extra], finished, next: doNext(tasks, today).map(({ task, step }) => ({ task: task.id, step })),
  }
  const changed = tasks.filter((t, i) => t !== before[i] && !isDropped(t))
  // Together, so that progress and the last checked commit always belong to each other.
  return db.saveAll([
    { ...row, data },
    { ...projectRow, data: { ...project, checked: { sha: check.commit, at, pushed: check.pushed || '' } } },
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
    const last = async () => (await db.of('checks', row.data.project)).filter((c) => c.data.state === 'done').sort((a, b) => b.data.started.localeCompare(a.data.started))[0]?.data
    const next = row.data.step === 'reading' ? await read(row.data, project.data, tasks, await last()) : await compare(row.data, tasks)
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
  const db = await signedIn(request)
  if (!db) return fail('signed_out', 401)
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
      const { sha } = await latest(p.repo)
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
