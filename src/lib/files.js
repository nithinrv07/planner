// Takes the text out of a plan file, on this device. The file itself is never sent or saved.
// The readers for PDF and Word are large, so they are loaded only when they are needed.
export const MAX_FILE = 15e6 // bytes
const MAX_XML = 30e6
const MAX_PAGES = 200

export const FILE_ERRORS = {
  file_big: 'That file is too large. Choose one below 15 MB, or paste the text.',
  file_doc: 'That is the old Word format. Save it as DOCX in Word or Google Docs, then choose it again.',
  file_kind: 'Only PDF, Word (DOCX), text and Markdown files can be read.',
  file_locked: 'That PDF has a password. Save a copy without one, or paste the text.',
  file_scan: 'That PDF has only pictures of pages, so there is no text to read. Paste the text instead.',
  file_empty: 'There is no text in that file.',
  file_broken: 'That file could not be opened. It may be damaged. Try another copy, or paste the text.',
  file_reader: 'The file reader did not load. Check your connection, refresh the page and try again.',
}
export class FileError extends Error {}
const load = (reader) => reader.catch(() => { throw new FileError('file_reader') })

// Bullets become "- ". Signs that no font can show, which PDFs often have, are left out.
const tidy = (s) => s.replace(/\r\n?/g, '\n').replace(/[\t\u00a0\u2007\u202f]/g, ' ').replace(/^ *[\u2022\u25cf\u25cb\u25aa\u25a0\u2023\u2043\uf0b7\uf0a7\uf0d8\uf0fc] */gm, '- ')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b\ue000-\uf8ff\ufeff\ufffd]/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()

// A PDF keeps Tamil as shapes, so its letters often come out in the wrong order.
export const isShaky = (file, text) => /\.pdf$/i.test(file.name) && /[\u0b80-\u0bff]/.test(text)

/* ---------- Word ---------- */
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (name ? ENTITY[name] ?? all : String.fromCodePoint(hex ? parseInt(hex, 16) : +dec)))

// Headings, lists and table rows keep their shape. Deleted text of tracked changes is left out.
export function wordText(xml) {
  const out = []
  const tables = [] // the rows that are open, as a table can stand in a cell of another one
  let line = ''
  let mark = ''
  let inText = false
  let skip = 0 // inside a second version of the same drawing
  const endLine = () => {
    const text = line.trim()
    const row = tables.at(-1)
    if (row) row[row.length - 1] = [row.at(-1), text].filter(Boolean).join(' ')
    else out.push(text && mark + text)
    line = mark = ''
  }
  for (const [, close, name, attrs, self, text] of xml.matchAll(/<(\/?)([\w:]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g)) {
    if (name === 'mc:Fallback' && !self) skip += close ? -1 : 1
    if (skip) continue
    if (text !== undefined) {
      if (inText) line += decode(text)
    } else if (name === 'w:t') inText = !close && !self
    else if (close) {
      if (name === 'w:p') endLine()
      else if (name === 'w:tr' && tables.length) {
        const row = tables.pop().filter(Boolean).join(' | ')
        if (tables.length) line += `${line && ' '}${row}`
        else out.push(row)
      } else if (name === 'w:tbl' && !tables.length) out.push('')
    } else if (name === 'w:tr' && !self) tables.push([''])
    else if (name === 'w:tc' && !self) {
      const row = tables.at(-1)
      if (row && row.at(-1)) row.push('')
    } else if (name === 'w:tab' && !/w:pos=/.test(attrs)) line += ' '
    else if (name === 'w:br' || name === 'w:cr') line += tables.length ? ' ' : '\n'
    else if (name === 'w:noBreakHyphen') line += '-'
    else if (name === 'w:numPr') mark ||= '- '
    else if (name === 'w:pStyle') {
      const level = attrs.match(/w:val="(?:heading\s*([1-6])|title)"/i)
      if (level) mark = `${'#'.repeat(+level[1] || 1)} `
    }
  }
  return tidy(out.join('\n'))
}

async function readWord(bytes) {
  const { strFromU8, unzip } = await load(import('fflate'))
  const files = await new Promise((done, stop) =>
    unzip(bytes, { filter: (f) => f.name === 'word/document.xml' && f.originalSize <= MAX_XML }, (e, found) => (e ? stop(new FileError('file_broken')) : done(found))),
  )
  const xml = files['word/document.xml']
  if (!xml) throw new FileError('file_kind') // a spreadsheet, a presentation or another zip file
  return wordText(strFromU8(xml))
}

/* ---------- PDF ---------- */
// Pieces of text at the same height are one line. A wide gap is a new column.
export function pageText(items) {
  let out = ''
  let last = null
  for (const i of items) {
    if (!i.str?.trim()) {
      if (i.str && last && !out.endsWith(' ')) out += ' '
      continue
    }
    const [x, y] = [i.transform[4], i.transform[5]]
    const size = i.height || Math.hypot(i.transform[2], i.transform[3]) || 10
    if (last) {
      const down = last.y - y
      if (Math.abs(down) > size * 0.5 || x < last.x) out = `${out.trimEnd()}${Math.abs(down) > size * 2 ? '\n\n' : '\n'}`
      else if (x - last.end > size * 1.5) out = `${out.trimEnd()} | `
      else if (x - last.end > size * 0.15 && !out.endsWith(' ')) out += ' '
    }
    out += i.str
    last = { x, y, end: x + i.width }
  }
  return out
}

async function readPdf(bytes) {
  const pdf = await load(import('./pdf.js'))
  const task = pdf.getDocument({ data: bytes, useSystemFonts: false, disableFontFace: true, verbosity: 0 })
  try {
    const doc = await task.promise
    if (doc.numPages > MAX_PAGES) throw new FileError('file_big')
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      pages.push(pageText((await page.getTextContent()).items))
      page.cleanup()
    }
    const text = tidy(pages.join('\n\n'))
    if (text.replace(/\W/g, '').length < 20 && !/\p{L}{3}/u.test(text)) throw new FileError('file_scan')
    return text
  } catch (e) {
    if (e instanceof FileError) throw e
    throw new FileError(e.name === 'PasswordException' ? 'file_locked' : 'file_broken')
  } finally {
    await task.destroy().catch(() => {})
  }
}

// What a file is comes from its first bytes, because names can be wrong.
export async function readFile(file) {
  if (file.size > MAX_FILE) throw new FileError('file_big')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const starts = (...b) => b.every((x, i) => bytes[i] === x)
  const head = String.fromCharCode(...bytes.subarray(0, 1024))
  let text
  if (head.includes('%PDF-')) text = await readPdf(bytes)
  else if (starts(0x50, 0x4b)) text = await readWord(bytes)
  else if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new FileError('file_doc')
  else {
    const utf16 = starts(0xff, 0xfe) ? 'utf-16le' : starts(0xfe, 0xff) ? 'utf-16be' : ''
    if (!utf16 && bytes.subarray(0, 4096).includes(0)) throw new FileError('file_kind')
    text = tidy(new TextDecoder(utf16 || 'utf-8').decode(bytes))
  }
  if (!text) throw new FileError('file_empty')
  return text
}
