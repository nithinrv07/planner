import { expect, test } from 'vitest'
import { isNews, markSeen, newSince, unseen } from '../src/lib/news.js'
import news from '../src/news.json'

const store = (o = {}) => ({ getItem: (k) => o[k] ?? null, setItem: (k, v) => void (o[k] = v), get length() { return Object.keys(o).length } })
const list = [{ id: 3, items: ['c'] }, { id: 2, items: ['b', 'b2'] }, { id: 1, items: ['a'] }]

test('the list of changes is well formed, newest first', () => {
  expect(isNews(news)).toBe(true)
  const ids = news.map((n) => n.id)
  expect(ids).toEqual([...new Set(ids)].sort((a, b) => b - a))
  expect([isNews('<html>'), isNews([{ id: 1 }]), isNews([{ id: 'x', items: [] }])]).toEqual([false, false, false])
})
test('changes are shown once, and everything that was missed together', () => {
  const s = store({ 'planner:seen': '1' })
  expect(unseen(s, list)).toEqual(['c', 'b', 'b2'])
  expect(unseen(s, list)).toHaveLength(3) // until it is closed
  markSeen(s, list)
  expect(unseen(s, list)).toEqual([])
  expect(newSince([{ id: 5, items: Array(9).fill('x') }], 0)).toHaveLength(5)
})
test('a first visit shows nothing, a device from before this list does', () => {
  const first = store()
  expect([unseen(first, list), unseen(first, list)]).toEqual([[], []])
  expect(unseen(store({ other: 'x' }), list)).toHaveLength(4)
  expect(unseen({ getItem() { throw new Error('blocked') } }, list)).toEqual([])
})
