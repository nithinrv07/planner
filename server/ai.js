// The only place that talks to an AI service. To change the service, replace `ask`.
// Asked in this order when one is busy, slow or over its limit. The last one gets a second chance.
export const MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-flash-lite-latest']
const PATIENCE = 45e3 // how long a model may take before the next is asked
const ADDRESS = 'https://generativelanguage.googleapis.com/v1beta/models'

export class AiError extends Error {
  constructor(code) {
    super(code)
    this.code = code // 'no_key', 'limit', 'unavailable' or 'invalid'
  }
}

// Passwords and keys that slipped into a text are hidden before it leaves the server.
// In program code a password counts only when it is written out in quotes, so `token = getToken()` stays readable.
export const hideSecrets = (text, isCode = false) =>
  text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[hidden]')
    .replace(/\b(?:sk|pk|rk|sb_secret|sb_publishable|ghp|gho|ghs|github_pat|glpat|xox[abpr])[-_][A-Za-z0-9_-]{16,}/g, '[hidden]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bAIza[\w-]{30,}|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+/g, '[hidden]')
    .replace(/(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g, '$1[hidden]@')
    .replace(isCode ? /((?:password|passwd|secret|token|api[_-]?key)["']?[ \t]*[:=][ \t]*["'`])[^\s"'`]{6,}/gi : /((?:password|passwd|secret|token|api[_-]?key)["']?[ \t]*[:=][ \t]*["']?)[^\s"',]{6,}/gi, '$1[hidden]')

// `models` loses each one that fails, so a retry does not wait for it again.
async function ask({ system, text, file, schema, signal, models, pause }) {
  const key = process.env.AI_API_KEY
  if (!key) throw new AiError('no_key')
  let last = 'unavailable'
  while (models.length) {
    const model = models[0]
    const limits = [signal, models.length > 1 && AbortSignal.timeout(PATIENCE)].filter(Boolean)
    let r
    try {
      r = await fetch(`${ADDRESS}/${model}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.any(limits),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [...(file ? [{ inlineData: { mimeType: file.type, data: file.data } }] : []), { text }] }],
          generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, thinkingConfig: { thinkingLevel: 'LOW' } },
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
    models.shift()
    if (models[0] === model) await new Promise((done) => setTimeout(done, pause))
    last = r?.status === 429 ? 'limit' : 'unavailable'
  }
  throw new AiError(last)
}

// Asks for JSON and checks it. `check(value, isLastTry)` returns a list of faults.
// A faulty answer is asked for once more, with the faults named.
// `file` is a photo or PDF as { type, data }, with the data in base64.
// Give `models` to remember over several questions which model did not answer.
export async function askJson({ system, text, file, schema, check, signal, pause = 3000, models = [...MODELS] }) {
  let faults = []
  if (!models.length) models.push(MODELS.at(-1))
  for (const lastTry of [false, true]) {
    const again = faults.length ? `\n\nYour previous answer was refused: ${faults.slice(0, 10).join('; ')}. Put that right.` : ''
    const answer = await ask({ system: system + again, text, file, schema, signal, models, pause })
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
