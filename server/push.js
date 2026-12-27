import { sendNotification } from 'web-push'

// Subscriptions come from browsers, so only post to real push services.
const SERVICES = /(^|\.)(googleapis\.com|google\.com|push\.apple\.com|notify\.windows\.com|push\.services\.mozilla\.com)$/

export function isPushService(endpoint) {
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && SERVICES.test(u.hostname)
  } catch {
    return false
  }
}

// Resolves to 'sent', 'gone' (this device no longer listens) or 'failed'.
export async function sendPush(sub, message) {
  if (!isPushService(sub.endpoint)) return 'gone'
  try {
    await sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(message), {
      TTL: 6 * 3600,
      urgency: 'high',
      timeout: 5000,
      vapidDetails: {
        subject: `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'example.com'}`,
        publicKey: process.env.VITE_VAPID_PUBLIC_KEY,
        privateKey: process.env.VAPID_PRIVATE_KEY,
      },
    })
    return 'sent'
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) return 'gone'
    console.error('push failed', e.statusCode || e.message)
    return 'failed'
  }
}

export const toMessage = (r) => ({ title: r.title, body: r.body, tag: r.key, url: `/#${r.tab}` })
