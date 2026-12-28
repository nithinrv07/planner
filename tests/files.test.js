import { strToU8, zipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { MAX_FILE, isShaky, pageText, readFile, wordText } from '../src/lib/files.js'

vi.mock('../src/lib/pdf.js', async () => await import('pdfjs-dist/legacy/build/pdf.mjs')) // without the address of the worker

const file = (bytes, name = 'plan') => new File([bytes], name)
const P = (text, props = '') => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const docx = (body, name = 'word/document.xml') => file(zipSync({ '[Content_Types].xml': strToU8('<x/>'), [name]: strToU8(`<w:document><w:body>${body}</w:body></w:document>`) }))
// A small PDF with one line of text on each page, or none.
function pdf(...lines) {
  const kids = lines.map((_, i) => `${4 + i * 2} 0 R`).join(' ')
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${kids}]/Count ${lines.length}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  for (const [i, line] of lines.entries()) {
    const draw = line && `BT /F1 12 Tf 50 700 Td (${line}) Tj ET`
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${draw.length}>>stream\n${draw}\nendstream`)
  }
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return start })
  const table = out.length
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`
  return file(out)
}

test('Word: headings, lists, tables, line breaks and other letters', async () => {
  const cell = (text) => `<w:tc>${P(text)}</w:tc>`
  const body = [
    P('My plan', '<w:pStyle w:val="Title"/>'), P('Setup', '<w:pStyle w:val="Heading2"/>'),
    P('Login &amp; &#x201C;reset&#8221;', '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/></w:numPr>'),
    `<w:tbl><w:tr>${cell('Task')}${cell('Hours')}</w:tr><w:tr>${cell('Database')}${cell('4')}</w:tr></w:tbl>`,
    '<w:p><w:r><w:t>One</w:t><w:br/><w:t>Two</w:t><w:tab/><w:t>தமிழ்</w:t></w:r></w:p>',
  ].join('')
  expect(await readFile(docx(body))).toBe('# My plan\n## Setup\n- Login & “reset”\nTask | Hours\nDatabase | 4\n\nOne\nTwo தமிழ்')
})
test('Word: deleted text, field codes and second versions of a drawing are left out', () => {
  expect(wordText('<w:p><w:del><w:r><w:delText>old</w:delText></w:r></w:del><w:ins><w:r><w:t>new</w:t></w:r></w:ins><w:r><w:instrText>PAGE</w:instrText></w:r><mc:AlternateContent><mc:Choice><w:r><w:t> box</w:t></w:r></mc:Choice><mc:Fallback><w:r><w:t> box</w:t></w:r></mc:Fallback></mc:AlternateContent></w:p>')).toBe('new box')
})
test('PDF: every page is read, in order', async () => {
  expect(await readFile(pdf('Setup by 8 Jan 2027 with login', 'Final on 20 Jan 2027'))).toBe('Setup by 8 Jan 2027 with login\n\nFinal on 20 Jan 2027')
})
test('PDF: lines, words and columns are kept apart', () => {
  const at = (str, x, y, width) => ({ str, width, height: 10, transform: [10, 0, 0, 10, x, y] })
  expect(pageText([at('Log', 0, 100, 20), at('in', 20, 100, 10), at('form', 33, 100, 20), at('4 h', 200, 100, 20), at('Next', 0, 88, 20), at('Part', 0, 50, 20)])).toBe('Login form | 4 h\nNext\n\nPart')
})
test('bullets become list items, and signs without a letter go', async () => {
  expect(await readFile(file('\uf0b7 One\n  \u2022\tTwo\nA\u000eB\ue123C - \u2022 D'))).toBe('- One\n- Two\nABC - \u2022 D')
  expect([isShaky({ name: 'a.PDF' }, 'தமிழ்'), isShaky({ name: 'a.docx' }, 'தமிழ்'), isShaky({ name: 'a.pdf' }, 'x')]).toEqual([true, false, false])
})
test('files that cannot be used say why', async () => {
  const why = (f) => readFile(f).then(() => 'read', (e) => e.message)
  expect(await why(pdf(''))).toBe('file_scan')
  expect(await why(file('%PDF-1.4 nonsense'))).toBe('file_broken')
  expect(await why(file(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9])))).toBe('file_broken')
  expect(await why(docx('', 'xl/workbook.xml'))).toBe('file_kind')
  expect(await why(docx(P(' ')))).toBe('file_empty')
  expect(await why(file(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1])))).toBe('file_doc')
  expect(await why(file(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0])))).toBe('file_kind')
  expect(await why(file('  \n '))).toBe('file_empty')
  expect(await why({ size: MAX_FILE + 1 })).toBe('file_big')
})
test('plain text is read whatever its name is, also from old Windows programs', async () => {
  expect(await readFile(file('\ufeffOne\r\nTwo  \r\n\r\n\r\n\r\nThree', 'plan.docx'))).toBe('One\nTwo\n\nThree')
  expect(await readFile(file(new Uint8Array([0xff, 0xfe, 0x41, 0, 0x42, 0])))).toBe('AB')
})
