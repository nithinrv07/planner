// The script a person pastes into script.google.com. It runs in their own Google account.
export const mailScript = (origin, token) => `// Sends hackathon emails from your college to your planner. It only reads mail.
// Keep this private: the key below lets it add to your Check out page.
const PLANNER = '${origin}/api/mail'
const KEY = '${token}'

// Run this once. It checks the last 30 days, then checks again every hour.
function connect() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t))
  PropertiesService.getScriptProperties().deleteProperty('last')
  check()
  ScriptApp.newTrigger('check').timeBased().everyHours(1).create()
}

function check() {
  const props = PropertiesService.getScriptProperties()
  const start = Math.floor(Date.now() / 1000)
  const since = (Number(props.getProperty('last')) || start - 29 * 86400) - 86400
  const me = Session.getEffectiveUser().getEmail()
  const query = 'from:' + me.split('@')[1] + ' -from:me after:' + since +
    ' {hackathon ideathon buildathon codefest competition challenge contest}'
  let added = 0
  for (let from = 0; ; from += 40) {
    const threads = GmailApp.search(query, from, 40)
    if (!threads.length) break
    const mails = GmailApp.getMessagesForThreads(threads)
      .map((messages) => messages[0])
      .filter((m) => !m.getFrom().includes(me))
      .map((m) => ({ id: m.getId(), subject: m.getSubject(), date: m.getDate().toISOString(), body: m.getPlainBody().slice(0, 8000) }))
    const reply = UrlFetchApp.fetch(PLANNER, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify({ token: KEY, mails }), muteHttpExceptions: true,
    })
    if (reply.getResponseCode() !== 200) throw new Error('The planner did not accept the emails: ' + reply.getContentText().slice(0, 200))
    added += JSON.parse(reply.getContentText()).added
  }
  props.setProperty('last', String(start))
  console.log('Done. New on your Check out page: ' + added)
}
`
