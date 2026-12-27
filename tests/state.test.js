import { expect, test } from 'vitest'
import { localBackend } from '../src/lib/backend.js'
import { initial, parseBackup, reducer, view } from '../src/lib/state.js'

const run = (...actions) => actions.reduce(reducer, initial)
const row = (id, data, rev, collection = 'tasks') => ({ collection, id, data, rev })
const op = (n, type, data) => ({ n, type, c: 'tasks', id: 'a', data })

test('a change shows at once and rolls back when it fails', () => {
  const sending = run({ type: 'loaded', rows: [row('a', { done: false }, 1)] }, { type: 'send', op: op(1, 'patch', { done: true }) })
  expect(view(sending).tasks.a.done).toBe(true)
  expect(view(reducer(sending, { type: 'failed', op: op(1) })).tasks.a.done).toBe(false)
})
test('late, older updates are ignored', () => {
  const s = run({ type: 'loaded', rows: [row('a', { v: 1 }, 1)] }, { type: 'row', row: row('a', { v: 3 }, 3) }, { type: 'row', row: row('a', { v: 2 }, 2) })
  expect(view(s).tasks.a.v).toBe(3)
})
test('a load drops items deleted elsewhere, even the newest one', () => {
  const s = run({ type: 'loaded', rows: [row('a', {}, 1)] }, { type: 'row', row: row('b', {}, 5) }, { type: 'loading' }, { type: 'loaded', rows: [row('a', {}, 1)] })
  expect(Object.keys(view(s).tasks)).toEqual(['a'])
})
test('changes made during a load survive it', () => {
  const s = run({ type: 'loaded', rows: [row('a', {}, 1)] }, { type: 'loading' }, { type: 'row', row: row('b', {}, 5) }, { type: 'gone', c: 'tasks', id: 'a' }, { type: 'loaded', rows: [row('a', {}, 1)] })
  expect(Object.keys(view(s).tasks)).toEqual(['b'])
})
test('deleting', () => {
  const s = run({ type: 'loaded', rows: [row('a', {}, 1)] }, { type: 'send', op: op(1, 'del') }, { type: 'sent', op: op(1, 'del') })
  expect(view(s).tasks).toEqual({})
  expect(s.pending).toEqual([])
})
test('local storage saves, patches and deletes', async () => {
  const m = new Map()
  const b = localBackend({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) })
  await b.save('tasks', 'a', { title: 'x' })
  expect((await b.patch('tasks', 'a', { done: true })).data).toEqual({ title: 'x', done: true })
  await b.del('tasks', 'a')
  await expect(b.patch('tasks', 'a', {})).rejects.toThrow()
})
test('backups', () => {
  expect(parseBackup('{"tasks":{"a":{"title":"x"}},"other":{"b":{}},"ideas":[]}')).toEqual([{ c: 'tasks', id: 'a', data: { title: 'x' } }])
  expect(() => parseBackup('[]')).toThrow()
  expect(() => parseBackup('hello')).toThrow()
})
