// Turns a contest email into what the Check out page shows.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]{0,6}'
const DATES = new RegExp(
  [
    '\\b(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4})\\b', // 10/01/2027
    // 27 December 2026, 11th & 12th February 2027
    `\\b(?:(\\d{1,2})(?:st|nd|rd|th)?\\s?(?:&|and|to|-|–)\\s?)?(\\d{1,2})(?:st|nd|rd|th)?\\s${MONTH}\\b,?(?:\\s(\\d{4}))?`,
    `\\b${MONTH}\\s(\\d{1,2})(?:st|nd|rd|th)?\\b,?(?:\\s(\\d{4}))?`, // January 10, 2027
  ].join('|'),
  'gi',
)
const pad = (n) => String(n).padStart(2, '0')

function toIso(y, m, d, sent) {
  const make = (year) => `${year}-${pad(m)}-${pad(d)}`
  let s = make(y || sent.slice(0, 4))
  if (!y && s < sent) s = make(+sent.slice(0, 4) + 1) // "by 5 Jan" in a December email
  const date = new Date(`${s}T00:00:00Z`)
  return !isNaN(date) && date.toISOString().startsWith(s) ? s : ''
}

function findDates(text, sent) {
  const out = []
  for (const m of text.matchAll(DATES)) {
    const month = MONTHS.indexOf((m[6] || m[8] || '').slice(0, 3).toLowerCase()) + 1
    const to = m[1] ? toIso(m[3], +m[2], +m[1], sent) : m[5] ? toIso(m[7], month, +m[5], sent) : toIso(m[10], month, +m[9], sent)
    if (!to) continue
    const from = (m[4] && toIso(to.slice(0, 4), month, +m[4], sent)) || to
    const last = out.at(-1)
    // Two dates with only a dash or "to" between them are one period.
    if (last && /^\s?(?:-|–|to)?\s?$/i.test(text.slice(last.stop, m.index)) && last.to < from) Object.assign(last, { to, stop: m.index + m[0].length })
    else out.push({ at: m.index, stop: m.index + m[0].length, from: from < to ? from : to, to })
  }
  return out
}

const HACKATHON = /hackathon|ideathon|buildathon|datathon|codefest|\bhack|hacks?\b/i
const NOT_NEW = /\b(results?|shortlisted|winners?|congratulations|attendance|postponed|cancelled)\b/i
const GENERIC = /^(?:exciting |important )?(?:(?:inter)?national )?(?:hackathon|competition|announcement)?(?: opportunity)?$/i
const INTERNAL = /forms\.gle|docs\.google|drive\.google|google\.com\/forms|avg\.com|chat\.whatsapp/i

function nameOf(subject) {
  const clean = subject.replace(/^(?:(?:fwd?|re):\s*)+/i, '').replace(/^[^!]{0,40}announcement!\s*/i, '').trim()
  const part = clean.split(/\s*\|\s*/).find((s) => !GENERIC.test(s)) || clean
  return part.replace(/\s*[:–-]\s*(?:invitation|call for|registration)\b.*$/i, '').replace(/\s[–-]\s(?:win|up to|register|apply)\b.*$/i, '').slice(0, 120)
}

// `mail` is { id, subject, date (ISO), body }. Returns null when it is not something to enter.
export function parseMail({ id, subject = '', date = '', body = '' }) {
  if (!/^[\w-]{1,80}$/.test(id) || !/^\d{4}-\d\d-\d\d/.test(date) || NOT_NEW.test(subject)) return null
  const sent = date.slice(0, 10)
  const lines = body.slice(0, 8000).replace(/\r/g, '').replace(/[*\u200b\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : ''))
  const text = lines.replace(/\s+/g, ' ')
  const dates = findDates(text, sent)
  const near = (labels, gap) => {
    for (const label of labels)
      for (const m of text.matchAll(label)) {
        const stop = m.index + m[0].length
        const d = dates.find((x) => x.at >= stop && x.at <= stop + gap)
        if (d) return d
      }
  }
  const deadline =
    near([/\breg\w*tion[^.:]{0,30}?deadline/gi, /deadline for reg\w*/gi, /last date/gi, /\bregist\w*\s(?:by|before|closes|ends)/gi, /\bdeadline/gi], 45)?.to || ''
  const submit = near([/\bsubmission(?: deadline)?/gi], 25)?.to || ''
  const event = near([/\bHackathon Dates?/g, /\bEvent Dates?/g, /\bEvent\b/g, /\bDates?\b/g, /\bGrand Final\w*/g], 25)

  const links = [...text.matchAll(/https:\/\/[^\s<>"')\]]+/g)].map((m) => ({ at: m.index, url: m[0].replace(/[.,;]+$/, '') })).filter((l) => !INTERNAL.test(l.url))
  const sign = text.search(/(?:registration|website|official)[^.]{0,30}link/i)
  const link = (links.find((l) => sign >= 0 && l.at > sign) || links[0])?.url || ''
  if (!link && !deadline && !event) return null

  const name = nameOf(subject)
  const line = (re) => (lines.match(re)?.[1] || '').trim().slice(0, 80)
  const prize = text.match(/(?:prize|grant)[^₹$]{0,60}((?:₹|\$)\s?\d[\d,.]*(?:\s?(?:lakhs?|crores?|million|k)\b)?\+?)/i)?.[1] || ''
  let about = text.replace(/^\s*dear (?:students|all),?\s*/i, '').replace(/^greetings from (?:coe|[^,.]{0,50},)\s*/i, '').trim()
  if (about.toLowerCase().startsWith(name.toLowerCase())) about = about.slice(name.length).replace(/^[\s|:–-]+/, '')
  about = about.split(/\s(?:[·-]\s?)?(?:tracks|domains|themes|challenge|key highlights|event highlights|total cash prize pool|prize amount|team size|organi[sz]er|event mode|event schedule|important dates)\s*:/i)[0]
  if (about.length > 220) about = about.slice(0, 220).replace(/\s\S*$/, '') + '…'

  return {
    id,
    data: {
      name, about, link, prize, deadline, sent,
      submit: submit > deadline ? submit : '',
      event: event && event.from >= deadline ? event.from : '',
      eventEnd: event && event.from >= deadline && event.to > event.from ? event.to : '',
      team: line(/team size\s*:?\s*([^\n]+)/i),
      by: line(/organi[sz]er\s*:\s*([^\n]+)/i),
      mode: (lines.match(/(?:event )?(?:mode|format)\s*:[^\n]{0,20}?\b(online|offline|hybrid)\b/i)?.[1] || '').toLowerCase(),
      years: line(/[Ee]ligible\s*:\s*([IV, ]+)/),
      kind: HACKATHON.test(`${subject} ${text}`) ? 'hackathon' : 'contest',
      state: 'new',
    },
  }
}
