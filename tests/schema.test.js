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
