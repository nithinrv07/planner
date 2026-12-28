// What is new in each version, newest first, from src/news.json. Add an entry with the next id
// to every change that people will notice. The popup shows it once on each device.
import news from '../news.json'

const KEY = 'planner:seen'
const MOST = 5
export const newest = (list) => Math.max(0, ...list.map((n) => n.id))
export const newSince = (list, id) => list.filter((n) => n.id > id).flatMap((n) => n.items).slice(0, MOST)

export function isNews(list) {
  return Array.isArray(list) && list.every((n) => Number.isInteger(n?.id) && Array.isArray(n.items) && n.items.every((x) => typeof x === 'string'))
}

// Someone who opens the planner for the very first time has no use for a list of changes.
export function unseen(storage, list = news) {
  try {
    const seen = storage.getItem(KEY)
    if (seen !== null) return newSince(list, +seen || 0)
    if (storage.length) return newSince(list, 0)
    markSeen(storage, list)
  } catch {
    // Storage is blocked, so it could never be marked as seen.
  }
  return []
}
export function markSeen(storage, list = news) {
  try {
    storage.setItem(KEY, String(newest(list)))
  } catch {
    // Storage is full or blocked.
  }
}

// What the version that is waiting on the server adds to this one.
export async function waiting() {
  try {
    const r = await fetch('/news.json', { cache: 'no-store' })
    const list = r.ok && (await r.json())
    return isNews(list) ? newSince(list, newest(news)) : []
  } catch {
    return []
  }
}
