// Turning phone alerts on and off for this device.
import { supabase } from './backend.js'

const key = import.meta.env.VITE_VAPID_PUBLIC_KEY
const check = ({ error }) => {
  if (error) throw error
}
const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()

async function store(sub) {
  const { endpoint, keys } = sub.toJSON()
  check(await supabase.from('push_subscriptions').upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'user_id,endpoint' }))
}

// 'on', 'off', 'blocked', 'install' (iPhone, not on the home screen yet) or 'unsupported'
export async function alertStatus() {
  if (!supabase || !key) return 'unsupported'
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window))
    return /iPhone|iPad/.test(navigator.userAgent) ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const sub = Notification.permission === 'granted' && (await current())
  if (!sub) return 'off'
  await store(sub) // puts it back if the server dropped it
  return 'on'
}

export async function turnOn() {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off'
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  try {
    await store(sub)
  } catch (e) {
    await sub.unsubscribe()
    throw e
  }
  return 'on'
}

export async function turnOff() {
  const sub = 'serviceWorker' in navigator && (await current())
  if (!sub) return 'off'
  await sub.unsubscribe()
  check(await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint))
  return 'off'
}

export async function sendTest() {
  const { data } = await supabase.auth.getSession()
  const r = await fetch('/api/test-alert', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` } })
  if (!r.ok) throw new Error('test failed')
  return (await r.json()).sent
}
