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
