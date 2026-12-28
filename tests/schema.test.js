// Runs the real schema in an in-memory Postgres, with stand-ins for the Supabase parts.
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, expect, test } from 'vitest'

const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
let db
const as = (role, user, sql, params) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [user || ''])
    await tx.exec(`set local role ${role}`)
    return (await tx.query(sql, params)).rows
  })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key);
    insert into auth.users values ('${A}'), ('${B}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create publication supabase_realtime;`)
  const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8')
  await db.exec(schema)
  await db.exec(schema) // safe to run twice
  // Supabase brings pg_cron and pg_net, so these only record the calls.
  await db.exec(`
    create schema cron; create schema net; create table net.calls (url text, headers jsonb);
    create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint';
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint
      language sql as 'insert into net.calls values (url, headers); select 1::bigint';`)
  const alerts = readFileSync(new URL('../supabase/reminders.sql', import.meta.url), 'utf8').replace(/create extension.*\n/g, '')
  await db.exec(alerts)
  await db.exec(alerts)
  await as('authenticated', A, `insert into docs (collection, id, data) values ('tasks', 't1', '{"title":"x","done":false}')`)
}, 30000)

test('the owner can read and patch, and rev grows', async () => {
  const [before] = await as('authenticated', A, 'select * from docs')
  const [after] = await as('authenticated', A, `select * from patch_doc('tasks', 't1', '{"done":true}')`)
  expect(after.data).toEqual({ title: 'x', done: true })
  expect(Number(after.rev)).toBeGreaterThan(Number(before.rev))
})

test('another signed-in user sees and changes nothing', async () => {
  expect(await as('authenticated', B, 'select * from docs')).toEqual([])
  expect(await as('authenticated', B, `select * from patch_doc('tasks', 't1', '{"done":false}')`)).toEqual([])
  expect(await as('authenticated', B, 'delete from docs returning id')).toEqual([])
  await expect(as('authenticated', B, `insert into docs (user_id, collection, id, data) values ('${A}', 'tasks', 'z', '{}')`)).rejects.toThrow(/row-level security/)
})

test('signed-out visitors are refused', async () => {
  await expect(as('anon', '', 'select * from docs')).rejects.toThrow(/permission denied/)
  await expect(as('anon', '', `select * from patch_doc('tasks', 't1', '{}')`)).rejects.toThrow(/permission denied/)
})

test('alerts: only the token opens the sender functions, and each alert is claimed once', async () => {
  await db.query('select planner_private.tick()')
  expect((await db.query('select * from net.calls')).rows).toEqual([])
  await as('authenticated', A, `insert into push_subscriptions (endpoint, p256dh, auth) values ('https://x/1', 'p', 'a')`)
  await as('authenticated', A, `insert into docs (collection, id, data) values ('diary', '2027-01-01', '{"text":"private"}'), ('tasks', 't2', '{"title":"open"}')`)
  await db.query('select planner_private.tick()')
  const token = (await db.query('select * from net.calls')).rows[0].headers['x-planner-token']
  expect(token).toMatch(/^[0-9a-f]{64}$/)

  await expect(as('anon', '', `select * from reminder_data('wrong')`)).rejects.toThrow(/not allowed/)
  await expect(as('anon', '', 'select * from reminder_data(null)')).rejects.toThrow(/not allowed/)
  await expect(as('anon', '', 'select * from planner_private.token')).rejects.toThrow(/permission denied/)
  await expect(as('anon', '', 'select * from push_subscriptions')).rejects.toThrow(/permission denied/)
  expect(await as('authenticated', B, 'select * from push_subscriptions')).toEqual([])

  const [row] = await as('anon', '', 'select * from reminder_data($1)', [token])
  expect(row.docs.map((d) => d.id)).toEqual(['t2']) // not the finished task, not the diary
  const claim = async (keys) => (await as('anon', '', 'select claim_reminders($1, $2, $3) k', [token, A, keys])).map((r) => r.k)
  expect(await claim(['a', 'b'])).toEqual(['a', 'b'])
  expect(await claim(['a', 'c'])).toEqual(['c'])
  await as('anon', '', 'select finish_reminders($1, $2, $3, $4)', [token, A, ['a'], ['https://x/1']])
  expect(await claim(['a', 'b'])).toEqual(['a'])
  expect(await as('authenticated', A, 'select * from push_subscriptions')).toEqual([])
})

test('check out: a key adds only to its own page, and known emails stay as they are', async () => {
  const sql = readFileSync(new URL('../supabase/mail.sql', import.meta.url), 'utf8')
  await db.exec(sql)
  await db.exec(sql)
  await expect(as('anon', '', 'select * from mail_link()')).rejects.toThrow(/permission denied/)
  const [{ token, last_at }] = await as('authenticated', A, 'select * from mail_link()')
  expect(last_at).toBe(null)
  expect((await as('authenticated', A, 'select * from mail_link()'))[0].token).toBe(token)
  expect((await as('authenticated', B, 'select * from mail_link()'))[0].token).not.toBe(token)

  const add = async (t, rows) => (await as('anon', '', 'select add_checkout($1, $2) n', [t, JSON.stringify(rows)]))[0].n
  await expect(add('wrong', [])).rejects.toThrow(/not allowed/)
  await expect(add(null, [])).rejects.toThrow(/not allowed/)
  await expect(as('authenticated', A, `select add_checkout('${token}', '[]')`)).rejects.toThrow(/permission denied/)
  expect(await add(token, [{ id: 'm1', data: { name: 'x', state: 'new' } }])).toBe(1)
  await as('authenticated', A, `select * from patch_doc('checkout', 'm1', '{"state":"skipped"}')`)
  expect(await add(token, [{ id: 'm1', data: { name: 'x', state: 'new' } }, { id: 'm2', data: { name: 'y' } }])).toBe(1)
  expect((await as('authenticated', A, `select data from docs where id = 'm1'`))[0].data.state).toBe('skipped')
  expect(await as('authenticated', B, `select * from docs where collection = 'checkout'`)).toEqual([])
  expect((await as('authenticated', A, 'select * from mail_link()'))[0].last_at).not.toBe(null)
})

test('calendar link: private, replaceable, and without notes', async () => {
  const sql = readFileSync(new URL('../supabase/calendar.sql', import.meta.url), 'utf8')
  await db.exec(sql)
  await db.exec(sql)
  const link = async (user, fresh) => (await as('authenticated', user, 'select calendar_link($1) t', [fresh]))[0].t
  const read = (t) => as('anon', '', 'select * from calendar_data($1)', [t])
  await expect(as('anon', '', 'select calendar_link()')).rejects.toThrow(/permission denied/)
  await as('authenticated', A, `insert into docs (collection, id, data) values ('tasks', 'cal', '{"title":"Shown","note":"hidden"}'), ('classes', 'k', '{"name":"C"}')`)
  const token = await link(A, false)
  expect(await link(A, false)).toBe(token)
  expect((await read(token)).find((r) => r.id === 'cal').data).toEqual({ title: 'Shown' })
  expect((await read(token)).every((r) => ['tasks', 'projects', 'trips'].includes(r.collection))).toBe(true)
  expect(await read(await link(B, false))).toEqual([])
  const fresh = await link(A, true)
  await expect(read(token)).rejects.toThrow(/not allowed/)
  await expect(read('')).rejects.toThrow(/not allowed/)
  expect((await read(fresh)).length).toBeGreaterThan(0)
})

test('project plans, checks and updates: private, never rewritten, one running check', async () => {
  const sql = readFileSync(new URL('../supabase/projects.sql', import.meta.url), 'utf8')
  await db.exec(sql)
  await db.exec(sql)
  const add = (user, c, id, data) => as('authenticated', user, 'insert into docs (collection, id, data) values ($1, $2, $3) returning id', [c, id, data])
  await add(A, 'projects', 'p', { name: 'P' })
  await add(A, 'plans', 'v1', { project: 'p', version: 1, text: 'original' })
  await add(A, 'updates', 'u1', { project: 'p', text: 'Login is done' })

  // The original stays as it was, through every way of writing.
  await expect(as('authenticated', A, `select * from patch_doc('plans', 'v1', '{"text":"new"}')`)).rejects.toThrow(/cannot change/)
  await expect(as('authenticated', A, `update docs set collection = 'ideas' where id = 'v1'`)).rejects.toThrow(/cannot change/)
  await expect(as('authenticated', A, `delete from docs where id = 'v1'`)).rejects.toThrow(/cannot be deleted/)
  await as('authenticated', A, `update docs set data = data where id = 'v1'`) // restoring the same backup
  await expect(add(A, 'plans', 'v1b', { project: 'p', version: 1 })).rejects.toThrow(/duplicate key/)
  await add(A, 'plans', 'v2', { project: 'p', version: 2 })

  await expect(add(A, 'plans', 'x', { project: 'p' })).rejects.toThrow(/project_parts/)
  await expect(add(A, 'updates', 'x', { text: 'no project' })).rejects.toThrow(/project_parts/)
  await expect(add(A, 'checks', 'x', { project: 'p', state: 'odd' })).rejects.toThrow(/project_parts/)

  await add(A, 'checks', 'c1', { project: 'p', state: 'running' })
  await expect(add(A, 'checks', 'c2', { project: 'p', state: 'running' })).rejects.toThrow(/duplicate key/)
  await add(A, 'checks', 'c3', { project: 'other', state: 'running' })
  await as('authenticated', A, `select * from patch_doc('checks', 'c1', '{"state":"done"}')`)
  await add(A, 'checks', 'c2', { project: 'p', state: 'running' })

  // Another person sees none of it, and can use the same names for their own.
  expect(await as('authenticated', B, `select * from docs where collection in ('projects', 'plans', 'checks', 'updates')`)).toEqual([])
  expect(await as('authenticated', B, `delete from docs where id = 'v1' returning id`)).toEqual([])
  await add(B, 'plans', 'v1', { project: 'p', version: 1 })
  await add(B, 'checks', 'c2', { project: 'p', state: 'running' })

  // Plans can go once their project is gone, and with the account.
  await as('authenticated', A, `delete from docs where collection = 'projects' and id = 'p'`)
  expect(await as('authenticated', A, `delete from docs where id = 'v1' returning id`)).toHaveLength(1)
  await add(B, 'projects', 'p', { name: 'P' })
  await db.query('delete from auth.users where id = $1', [B])
  expect((await db.query('select 1 from docs where user_id = $1', [B])).rows).toEqual([])
})
