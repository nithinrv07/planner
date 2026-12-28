import { expect, test } from 'vitest'
import { parseMail } from '../server/mail.js'
import { archive, checkout, checkoutProject } from '../src/lib/calc.js'
import { mailScript } from '../src/lib/mail-script.js'
import { emptyDocs } from '../src/lib/state.js'

const mail = (subject, body, id = 'a1') => parseMail({ id, subject, date: '2026-12-24T05:00:00Z', body })?.data

test('a circular with a date table', () => {
  expect(mail('Hill Hacks 2027', `Dear Students,\r\n\r\nGreetings from CoE\r\n\r\nHill Hacks 2027\r\n\r\nBuild through the night.\r\n\r\nPrize Amount: ₹85,000+\r\n\r\nTeam Size: 2 - 4\r\n\r\nOrganizer : Some Institute\r\n\r\nEvent mode: Offline\r\n\r\nEligible: I, II, III, IV\r\n\r\nEvent Website & Registration Link: https://hill.example.com/\r\n\r\nEvent Schedule:\r\nPeriod Begins Ends\r\nRegistration Deadline Open 10/01/2027\r\nEvent 16/01/2027- 17/01/2027\r\nInterested Register here - <https://forms.gle/x>`)).toEqual({
    name: 'Hill Hacks 2027', about: 'Build through the night.', link: 'https://hill.example.com/', prize: '₹85,000+',
    deadline: '2027-01-10', submit: '', event: '2027-01-16', eventEnd: '2027-01-17', sent: '2026-12-24',
    team: '2 - 4', by: 'Some Institute', mode: 'offline', years: 'I, II, III, IV', kind: 'hackathon', state: 'new',
  })
  // The table can also come with each cell on its own line and a start date.
  expect(mail('X', 'Registration Deadline\n15/12/2026\n10/01/2027\nEvent\n16/01/2027')).toMatchObject({ deadline: '2027-01-10', event: '2027-01-16' })
})

test('dates in words, bold text and long subjects', () => {
  expect(mail('Guess It 2027 | Global ML Competition | $50,000 Prize Pool', '*Total Cash Prize Pool: $50,000*\n*Important Dates:*\n*Competition Started: Wednesday, 14 October 2026*\n*Registration & Team Merger Deadline: Thursday, 7\nJanuary 2027 (5:29 AM IST)*\n*Final Submission Deadline: Thursday, 14 January 2027*\n*Official Event Website & Registration Link:*\nhttps://contest.example.com/guess')).toMatchObject({
    name: 'Guess It 2027', prize: '$50,000', deadline: '2027-01-07', submit: '2027-01-14', kind: 'contest', link: 'https://contest.example.com/guess',
  })
  expect(mail('State Hackathon', 'Important Dates:\n*Abstract Submission Deadline:* Sunday, 27 December 2026\n*Hackathon Date:* Friday, 29 January 2027')).toMatchObject({ deadline: '2026-12-27', submit: '', event: '2027-01-29' })
  expect(mail('Exciting Announcement! Green Hackathon 2027 – Win Up to ₹3 Lakhs!', '· *Dates:* 11th & 12th February 2027\n· *Grant Prize:* Up to ₹3 Lakhs!\nDeadline for Regsitration:*9 Jan 2027*')).toMatchObject({
    name: 'Green Hackathon 2027', deadline: '2027-01-09', event: '2027-02-11', eventEnd: '2027-02-12', prize: '₹3 Lakhs',
  })
  expect(mail('International Hackathon | Cloud Ideas 2027', 'Register by 5 Jan. https://x.example.com')).toMatchObject({ name: 'Cloud Ideas 2027', deadline: '2027-01-05' })
  expect(mail('Fwd: Code Cup', '- Date: 31 January 2027 (IST)\nGrand Finals, 9 to 12 April 2027')).toMatchObject({ name: 'Code Cup', deadline: '', event: '2027-01-31' })
})

test('mail that is not something to enter is left out', () => {
  expect(mail('Contest Results: shortlisted students', 'https://x.example.com')).toBeUndefined()
  expect(mail('Hackathon chat', 'Are you coming to the hackathon?')).toBeUndefined()
  expect(mail('X', 'http://plain.example.com javascript:alert(1) deadline 31/02/2027')).toBeUndefined()
  expect(mail('X', 'https://x.example.com', '../x')).toBeUndefined()
})

test('check out hides closed, handled and repeated ones', () => {
  const x = (o) => ({ name: 'N', link: '', sent: '2026-12-20', deadline: '', event: '', state: 'new', ...o })
  const data = { ...emptyDocs(), checkout: {
    a: x({ name: 'A', deadline: '2027-01-09', link: 'https://a.example.com/' }),
    a2: x({ name: 'A again', deadline: '2027-01-09', link: 'https://a.example.com?ref=1', sent: '2026-12-18' }),
    b: x({ name: 'B', deadline: '2026-12-28' }),
    old: x({ name: 'Old', deadline: '2026-12-27' }),
    s: x({ name: 'S', state: 'skipped', skippedOn: '2026-12-28', link: 'https://s.example.com' }),
    s2: x({ name: 'S two', link: 'https://s.example.com', deadline: '2027-02-01' }),
    none: x({ name: 'None' }),
  } }
  expect(checkout(data, '2026-12-28').map((i) => i.id)).toEqual(['b', 'a', 'none'])
  expect(archive(data, '2026-12-28')).toMatchObject([{ group: 'checkout', id: 's', back: { state: 'new' } }])
  expect(checkoutProject(data.checkout.a, '2026-12-28')).toMatchObject({ kind: 'hackathon', status: 'found', dates: [{ label: 'Registration closes', date: '2027-01-09' }] })
})

test('the Google script sends contest mail and remembers where it stopped', () => {
  const sent = [], made = [], props = {}, queries = []
  let code = 200
  const message = (id, from) => ({ getId: () => id, getFrom: () => from, getSubject: () => 'S', getDate: () => new Date(0), getPlainBody: () => 'B' })
  const pages = { 0: [[message('1', 'Desk <desk@c.example>')], [message('2', 'Me <me@c.example>')]] }
  const fakes = {
    ScriptApp: { getProjectTriggers: () => [], newTrigger: (f) => ({ timeBased: () => ({ everyHours: (h) => ({ create: () => made.push([f, h]) }) }) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => (props[k] = v), deleteProperty: (k) => delete props[k] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'me@c.example' }) },
    GmailApp: { search: (q, from) => (queries.push(q), pages[from] || []), getMessagesForThreads: (t) => t },
    UrlFetchApp: { fetch: (url, o) => (sent.push([url, JSON.parse(o.payload)]), { getResponseCode: () => code, getContentText: () => '{"added":1}' }) },
    console: { log() {} },
  }
  const { connect, check } = new Function(...Object.keys(fakes), `${mailScript('https://p.example', 'k')}; return { connect, check }`)(...Object.values(fakes))
  connect()
  expect(made).toEqual([['check', 1]])
  expect(sent).toEqual([['https://p.example/api/mail', { token: 'k', mails: [{ id: '1', subject: 'S', date: '1970-01-01T00:00:00.000Z', body: 'B' }] }]])
  expect(queries[0]).toMatch(/^from:c\.example -from:me after:\d+ \{hackathon /)
  const last = props.last
  code = 500
  props.last = '5'
  expect(check).toThrow(/did not accept/)
  expect(props.last).toBe('5') // so the next run tries those emails again
  expect(Number(last)).toBeGreaterThan(1e9)
})
