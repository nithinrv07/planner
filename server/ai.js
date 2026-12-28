// The only place that talks to an AI service. To change the service, replace `ask`.
const MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'] // the second is used when the first is busy or over its limit
const ADDRESS = 'https://generativelanguage.googleapis.com/v1beta/models'

export class AiError extends Error {
  constructor(code) {
    super(code)
    this.code = code // 'no_key', 'limit', 'unavailable' or 'invalid'
  }
}

// Passwords and keys that slipped into a text are hidden before it leaves the server.
export const hideSecrets = (text) =>
  text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[hidden]')
    .replace(/\b(?:sk|pk|rk|sb_secret|sb_publishable|ghp|gho|ghs|github_pat|glpat|xox[abpr])[-_][A-Za-z0-9_-]{16,}/g, '[hidden]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[\w-]{30,}|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+/g, '[hidden]')
    .replace(/(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g, '$1[hidden]@')
    .replace(/((?:password|passwd|secret|token|api[_-]?key)["']?[ \t]*[:=][ \t]*["']?)[^\s"',]{6,}/gi, '$1[hidden]')

async function ask({ system, text, schema, signal }) {
  const key = process.env.AI_API_KEY
  if (!key) throw new AiError('no_key')
  let last = 'unavailable'
  for (const model of MODELS) {
    let r
    try {
      r = await fetch(`${ADDRESS}/${model}:generateContent`, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema },
        }),
      })
      const body = await r.json()
      if (r.ok) {
        const answer = body.candidates?.[0]
        const out = (answer?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('')
        return answer?.finishReason === 'STOP' ? out : ''
      }
      console.error('ai failed', model, r.status, body.error?.status)
      if (body.error?.details?.some((d) => d.reason === 'API_KEY_INVALID') || r.status === 401 || r.status === 403) throw new AiError('no_key')
    } catch (e) {
      if (e instanceof AiError) throw e
      console.error('ai failed', model, e.name)
      if (signal?.aborted) throw new AiError('unavailable')
    }
    last = r?.status === 429 ? 'limit' : 'unavailable'
  }
  throw new AiError(last)
}

// Asks for JSON and checks it. `check(value, isLastTry)` returns a list of faults.
// A faulty answer is asked for once more, with the faults named.
export async function askJson({ system, text, schema, check, signal }) {
  let faults = []
  for (const lastTry of [false, true]) {
    const again = faults.length ? `\n\nYour previous answer was refused: ${faults.slice(0, 10).join('; ')}. Put that right.` : ''
    const answer = await ask({ system: system + again, text, schema, signal })
    let value
    try {
      value = JSON.parse(answer)
    } catch {
      faults = ['it was not complete JSON']
      continue
    }
    faults = check(value, lastTry)
    if (!faults.length) return value
  }
  console.error('ai answer refused', faults.length)
  throw new AiError('invalid')
}
