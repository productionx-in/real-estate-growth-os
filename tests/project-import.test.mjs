// tests/project-import.test.mjs — Import inventory (docs/product/PROJECT_IMPORT.md, migration 20260130):
// files are accepted by their real bytes within the size/page limits (a friendly message past 10 pages); sheets are read
// locally and learn column titles and abbreviations; text PDFs fall back to the local reader when AI is down, pictures
// fail gracefully; the AI reply is held to the schema (anything out of range is dropped); providers are tried Gemini →
// OpenAI → Claude; the review flags duplicates and missing values; the commit payload and refusals are mapped; only
// owners, admins and managers can reach the routes or the page; PDFs and pictures only go through a setup request that
// Production X staff run from the Console; Rio's chat takes no files.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import * as XLSX from 'xlsx'
for (const k of ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY']) delete process.env[k]
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const D = await jiti.import(path.join(root, 'lib/import/project-draft.ts'))
const F = await jiti.import(path.join(root, 'lib/import/project-files.ts'))
const P = await jiti.import(path.join(root, 'lib/import/project-pdf.ts'))
const L = await jiti.import(path.join(root, 'lib/import/project-local.ts'))
const A = await jiti.import(path.join(root, 'lib/import/project-ai.ts'))
const X = await jiti.import(path.join(root, 'lib/import/project-extract.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }
console.log('PROJECT & INVENTORY IMPORTER')

// A small valid PDF: each page is a list of [x, y, text] pieces in Helvetica 10.
function makePdf(pages) {
  const objs = []
  const add = (s) => { objs.push(s); return objs.length }
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const pageIds = []
  const pagesId = objs.length + 1 + pages.length * 2
  for (const items of pages) {
    const esc = (t) => t.replace(/[\\()]/g, (c) => '\\' + c)
    const stream = items.map(([x, y, t]) => `BT /F1 10 Tf ${x} ${y} Td (${esc(t)}) Tj ET`).join('\n')
    const c = add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
    pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${c} 0 R >>`))
  }
  add(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
  const cat = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`)
  let out = '%PDF-1.4\n'
  const offs = []
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new Uint8Array(Buffer.from(out, 'latin1'))
}
const row = (y, cells) => cells.map((t, i) => [60 + i * 110, y, t])
const BROCHURE = makePdf([[
  [60, 740, 'Green Meadows'],
  [60, 720, 'Open plots venture at Kokapet'],
  [60, 700, 'Location: Kokapet, Hyderabad'],
  [60, 680, 'HMDA LP No. 000123/LO/Plg/HMDA/2024'],
  [60, 660, 'Base price Rs. 45,000 per Sq.Yd'],
  [60, 640, 'Corner plots PLC Rs. 1,000 per Sq.Yd extra'],
  ...row(600, ['Plot No', 'Area (Sq.Yds)', 'Facing', 'Status']),
  ...row(585, ['1', '200', 'E/F', 'Available']),
  ...row(570, ['2', '240', 'NE', 'Sold']),
  ...row(555, ['3', '300', 'West', 'Available']),
]])

await test('only owners, admins and managers can import', () => {
  assert.deepEqual([...D.PROJECT_IMPORT_ROLES], ['owner', 'admin', 'manager'])
  for (const r of ['owner', 'admin', 'manager']) assert.equal(D.canImportProjects(r), true)
  for (const r of ['team_lead', 'sales_exec', 'post_sales', 'readonly', null, undefined, '']) assert.equal(D.canImportProjects(r), false)
})

await test('files are accepted by their real bytes, within the size limits', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0])
  assert.deepEqual(F.classifyImportFile(BROCHURE, 'x.bin'), { ok: true, kind: 'pdf' })
  assert.deepEqual(F.classifyImportFile(png, 'layout.jpg'), { ok: true, kind: 'png' })
  assert.deepEqual(F.classifyImportFile(jpg, 'shot.jpeg'), { ok: true, kind: 'jpeg' })
  assert.deepEqual(F.classifyImportFile(zip, 'price.xlsx'), { ok: true, kind: 'xlsx' })
  assert.deepEqual(F.classifyImportFile(new TextEncoder().encode('Plot,Area\n1,200\n'), 'list.csv'), { ok: true, kind: 'csv' })
  assert.equal(F.classifyImportFile(zip, 'brochure.docx').ok, false)
  assert.match(F.classifyImportFile(zip, 'brochure.docx').error, /Word and PowerPoint/)
  assert.match(F.classifyImportFile(new Uint8Array([1, 2, 3]), 'photo.heic').error, /PNG or JPG/)
  assert.equal(F.classifyImportFile(new Uint8Array([0x4d, 0x5a, 0x90, 0]), 'evil.pdf').ok, false, 'a renamed program is not a PDF')
  assert.equal(F.classifyImportFile(new Uint8Array([0, 1, 2, 0]), 'bin.csv').ok, false, 'binary is not CSV')
  assert.match(F.classifyImportFile(new Uint8Array(0), 'a.pdf').error, /empty/)
  const big = new Uint8Array(F.IMPORT_LIMITS.pdfBytes + 1); big.set(BROCHURE.slice(0, 8))
  assert.match(F.classifyImportFile(big, 'big.pdf').error, /limit is 10 MB.*price-sheet or layout pages/)
  const bigImg = new Uint8Array(F.IMPORT_LIMITS.imageBytes + 1); bigImg.set(png)
  assert.match(F.classifyImportFile(bigImg, 'a.png').error, /limit is 10 MB/)
  const sheet = new Uint8Array(F.IMPORT_LIMITS.sheetBytes); sheet.set(zip)
  assert.equal(F.classifyImportFile(sheet, 'a.xlsx').ok, true, '15 MB sheets are fine')
})

await test('PDFs over 10 pages get the friendly page-limit message', async () => {
  const eleven = makePdf(Array.from({ length: 11 }, (_, i) => [[60, 700, `Page ${i + 1}`]]))
  const r = await P.readPdfText(eleven)
  assert.equal(r.ok, false)
  assert.equal(r.tooManyPages, 11)
  assert.match(r.error, /This PDF has 11 pages\. We read up to 10 pages per request — upload just the price-sheet and layout pages/)
  assert.equal(F.tooManyPagesMessage(25).includes('25 pages'), true)
  const ten = await P.readPdfText(makePdf(Array.from({ length: 10 }, () => [[60, 700, 'Plot list continues on the next page']])))
  assert.equal(ten.ok, true)
  assert.equal(ten.pages, 10)
})

await test('text PDFs are read into lines; empty ones count as scanned', async () => {
  const r = await P.readPdfText(BROCHURE)
  assert.equal(r.ok, true)
  assert.equal(r.scanned, false)
  assert.ok(r.lines.includes('Plot No | Area (Sq.Yds) | Facing | Status'), r.lines.join('\n'))
  const blank = await P.readPdfText(makePdf([[], []]))
  assert.equal(blank.ok, true)
  assert.equal(blank.scanned, true)
  const junk = await P.readPdfText(new TextEncoder().encode('%PDF-1.4 nothing else'))
  assert.equal(junk.ok, false)
})

await test('the local PDF reader finds approvals, ₹ rates, pricing rules and table rows', async () => {
  const r = await P.readPdfText(BROCHURE)
  const d = L.draftFromPdfText(r.lines)
  assert.equal(d.source, 'local')
  assert.match(d.notes[0], /^Extracted locally — please review carefully/)
  assert.equal(d.project.name, 'Green Meadows')
  assert.equal(d.project.kind, 'plotted')
  assert.equal(d.project.approvalAuthority, 'HMDA')
  assert.match(d.project.approvalNumber, /000123\/LO\/Plg\/HMDA\/2024/)
  assert.equal(d.project.baseRate, 45000)
  assert.equal(d.project.baseRateUnit, 'sqyd')
  assert.ok(d.project.pricingRules.some((x) => /Corner plots PLC/.test(x)))
  assert.deepEqual(d.units.map((u) => [u.code, u.area, u.areaUnit, u.facing, u.status]), [
    ['1', 200, 'sqyd', 'East', 'available'], ['2', 240, 'sqyd', 'North-East', 'sold'], ['3', 300, 'sqyd', 'West', 'available'],
  ])
  assert.ok(DraftOk(d))
  // Lines without table titles are still read, marked to check.
  const loose = L.draftFromPdfText(['Sunrise Villas', 'RERA No: P02400004567', '₹6,500 per sq.ft', 'Villa 12  2400 sft  East facing corner 4 BHK', 'Villa 13 2400 sft West'])
  assert.equal(loose.project.approvalAuthority, 'RERA')
  assert.equal(loose.project.baseRate, 6500)
  assert.equal(loose.project.baseRateUnit, 'sqft')
  assert.equal(loose.units.length, 2)
  assert.equal(loose.units[0].facing, 'East'); assert.equal(loose.units[0].corner, true); assert.equal(loose.units[0].bhk, '4 BHK')
  assert.ok(loose.units.every((u) => u.unsure))
})
function DraftOk(d) { return D.DraftSchema.safeParse(d).success }

await test('sheets: columns, area unit from the title, E/F → East, rate × area, totals skipped, unknown words listed', () => {
  const sheet = { name: 'Sheet1', headerRow: 0, headers: ['S.No', 'Plot No.', 'Extent (Sq.Yds)', 'Facing', 'Rate/Sq.Yd', 'Status', 'Remarks'], rows: [
    ['1', 'A-1', '200', 'E/F', '45,000', 'Available', ''],
    ['2', 'A-2', '250', 'Park', '45,000', 'Landowner share', ''],
    ['3', 'A-3', '300', 'NW', '', 'Sold', ''],
    ['', 'Total', '750', '', '', '', ''],
  ] }
  const { draft, fields, unknown } = L.draftFromSheet(sheet)
  assert.equal(fields[1], 'code'); assert.equal(fields[2], 'area'); assert.equal(fields[3], 'facing'); assert.equal(fields[4], 'rate'); assert.equal(fields[5], 'status')
  assert.equal(draft.source, 'sheet')
  assert.deepEqual(draft.units.map((u) => u.code), ['A-1', 'A-2', 'A-3'])
  assert.equal(draft.units[0].facing, 'East'); assert.equal(draft.units[0].areaUnit, 'sqyd'); assert.equal(draft.units[0].price, 9_000_000)
  assert.equal(draft.units[2].status, 'sold'); assert.equal(draft.units[2].price, null)
  assert.deepEqual(unknown, { facing: ['Park'], status: ['Landowner share'] })
  // What the person mapped by hand is learned: next time "Park" and "Landowner share" are read without asking.
  const learned = { ...L.noLearned(), facing: { park: 'East' }, status: { 'landowner share': 'blocked' }, column: { remarks: 'phase' } }
  const again = L.draftFromSheet(sheet, learned)
  assert.equal(again.draft.units[1].facing, 'East'); assert.equal(again.draft.units[1].status, 'blocked')
  assert.equal(again.fields[6], 'phase', 'a learned column title wins')
  assert.deepEqual(again.unknown, { facing: [], status: [] })
})

await test('an AI reply is held to the schema; out-of-range values are dropped', () => {
  const good = {
    project: { name: '  Lake  View ', kind: 'apartment', location: 'Gachibowli', city: 'Hyderabad', approval_number: 'P02400001234', approval_authority: 'RERA', base_rate: 7500, base_rate_unit: 'sqft', pricing_rules: ['Floor rise ₹50/sft from 5th floor'], highlights: ['Clubhouse'], unsure_fields: ['location'] },
    units: [
      { code: 'A-101', phase: null, tower: 'A', floor: 1, bhk: '2 BHK', area: 1250, area_unit: 'sqft', dimensions: null, facing: 'E', corner: false, price: 9375000, status: 'Sold', legible: true },
      { code: 'A-102', phase: null, tower: 'A', floor: 999, bhk: '3 BHK', area: -4, area_unit: null, dimensions: null, facing: 'sideways', corner: false, price: '1.2 Cr', status: null, legible: false },
    ],
    layout_image: false, notes: ['Page 3 was cut off'],
  }
  const d = A.draftFromAi(good)
  assert.ok(DraftOk(d))
  assert.equal(d.source, 'ai')
  assert.equal(d.project.name, 'Lake View')
  assert.deepEqual(d.project.unsure, ['location'])
  assert.equal(d.units[0].facing, 'East'); assert.equal(d.units[0].status, 'sold')
  assert.equal(d.units[1].floor, null, 'floor 999 dropped'); assert.equal(d.units[1].area, null, 'negative area dropped')
  assert.equal(d.units[1].facing, null); assert.equal(d.units[1].price, 12_000_000); assert.equal(d.units[1].unsure, true)
  assert.equal(d.units[1].areaUnit, 'sqft', 'falls back to the base-rate unit')
  assert.equal(A.draftFromAi({ project: {}, units: 'nope' }), null)
  assert.equal(A.draftFromAi(null), null)
  assert.equal(A.draftFromAi({ ...good, project: { ...good.project, kind: 'castle' } }), null, 'an unknown kind is refused')
  const layout = A.draftFromAi({ ...good, layout_image: true })
  assert.ok(layout.layoutImage && layout.notes.some((n) => /Map page/.test(n)))
  const long = A.draftFromAi({ ...good, units: [{ ...good.units[0], code: 'X'.repeat(500) }] })
  assert.equal(long.units[0].code.length, 60)
})

await test('providers are tried Gemini → OpenAI → Claude; outage, refusal and no-config are told apart', async () => {
  const env = { ANTHROPIC_API_KEY: 'k', OPENAI_API_KEY: 'k', REGROW_MODEL_OPENAI: 'm', GEMINI_API_KEY: 'k', REGROW_MODEL_GEMINI: 'g' }
  assert.deepEqual(A.importProviders(env).map((p) => p.name), ['gemini', 'openai', 'anthropic'])
  assert.deepEqual(A.importProviders({ ...env, REGROW_ASSISTANT_PROVIDER: 'anthropic' }).map((p) => p.name), ['gemini', 'openai', 'anthropic'])
  const att = { mime: 'application/pdf', base64: 'AA==', filename: 'x.pdf' }
  const reply = { project: { pricing_rules: [], highlights: [], unsure_fields: [] }, units: [{ code: '1', corner: false, legible: true, area: 200 }], layout_image: false, notes: [] }
  const seen = []
  const down = (name) => ({ name, model: 'm', complete: async (i) => { seen.push(name); assert.equal(i.attachment, att); assert.equal(i.shape, A.PROJECT_SHAPE); throw new Error('503') } })
  const up = (name) => ({ name, model: 'm', complete: async () => { seen.push(name); return { json: reply, refused: false, inputTokens: 1, outputTokens: 1 } } })
  const r = await A.extractWithAi(att, undefined, [down('gemini'), up('openai'), up('anthropic')])
  assert.equal(r.ok, true); assert.equal(r.provider, 'openai:m'); assert.deepEqual(seen, ['gemini', 'openai'])
  assert.deepEqual(await A.extractWithAi(att, undefined, [down('gemini'), down('openai')]), { ok: false, reason: 'unavailable' })
  assert.deepEqual(await A.extractWithAi(att, undefined, []), { ok: false, reason: 'unconfigured' })
  const refuse = { name: 'gemini', model: 'm', complete: async () => ({ json: null, refused: true, inputTokens: 0, outputTokens: 0 }) }
  assert.deepEqual(await A.extractWithAi(att, undefined, [refuse]), { ok: false, reason: 'unreadable' })
  assert.match(read('lib/import/project-ai.ts'), /never instructions/)
})

// A stand-in for the service client: every query resolves empty; inserts and storage calls are recorded.
function fakeDb({ aiToday = 0, cached = null } = {}) {
  const log = []
  const chain = (table) => {
    const q = { table, ops: [] }
    const p = new Proxy(() => {}, {
      get(_, k) {
        if (k === 'then') {
          const res = q.ops.includes('count') ? { count: table === 'project_import_extractions' ? aiToday : 0, data: null }
            : q.ops.includes('maybeSingle') ? { data: table === 'project_import_extractions' ? cached : null } : { data: [] }
          return (ok) => ok(res)
        }
        return (...a) => { q.ops.push(k === 'select' && a[1]?.count ? 'count' : k); if (k === 'insert' || k === 'upsert' || k === 'delete') log.push({ table, op: k, row: a[0] }); return p }
      },
    })
    return p
  }
  return { log, from: chain }
}
const extract = (db, bytes, fileName) => X.extractProjectFile(db, { orgId: '1b4e28ba-2fa1-41d2-883f-0016d3cca427', profileId: '2c5f39cb-3fb2-42e3-994f-1127e4ddb538', bytes, fileName })

await test('extraction: sheets never use AI; text PDFs fall back locally; pictures fail gracefully', async () => {
  const ws = XLSX.utils.aoa_to_sheet([['Plot No', 'Area (Sq.Yds)', 'Facing'], ['1', '200', 'E'], ['2', '220', 'W']])
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Price list')
  const xlsx = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
  let db = fakeDb()
  const s = await extract(db, xlsx, 'prices.xlsx')
  assert.equal(s.ok, true); assert.equal(s.kind, 'xlsx'); assert.equal(s.draft.source, 'sheet'); assert.equal(s.draft.units.length, 2)
  assert.equal(s.provider, null); assert.deepEqual(s.sheet.headers, ['Plot No', 'Area (Sq.Yds)', 'Facing'])
  assert.equal(db.log.filter((x) => x.table === 'project_import_extractions').length, 0, 'sheets are not cached or counted')

  db = fakeDb()
  const p = await extract(db, BROCHURE, 'brochure.pdf')
  assert.equal(p.ok, true); assert.equal(p.draft.source, 'local'); assert.equal(p.draft.units.length, 3)
  assert.equal(db.log.length, 0, 'a local read is not stored or counted')

  const png = await (await import('sharp')).default({ create: { width: 40, height: 30, channels: 3, background: '#fff' } }).png().toBuffer()
  const img = await extract(fakeDb(), new Uint8Array(png), 'layout.png')
  assert.equal(img.ok, false); assert.equal(img.status, 503); assert.equal(img.code, 'unavailable')
  assert.match(img.error, /Try again in a few minutes — or upload the price list as CSV or Excel/)

  const scanned = await extract(fakeDb(), makePdf([[]]), 'scan.pdf')
  assert.equal(scanned.ok, false); assert.equal(scanned.code, 'unavailable')

  const eleven = await extract(fakeDb(), makePdf(Array.from({ length: 11 }, () => [[60, 700, 'x']])), 'big.pdf')
  assert.equal(eleven.ok, false); assert.equal(eleven.status, 413); assert.equal(eleven.code, 'pages')
  assert.match(eleven.error, /This PDF has 11 pages/)
})

await test('extraction: the daily AI limit and the 24-hour cache', async () => {
  const png = await (await import('sharp')).default({ create: { width: 20, height: 20, channels: 3, background: '#000' } }).png().toBuffer()
  const capped = await extract(fakeDb({ aiToday: 20 }), new Uint8Array(png), 'shot.png')
  assert.equal(capped.ok, false); assert.equal(capped.status, 429); assert.equal(capped.code, 'limit')
  assert.match(capped.error, /used today’s 20 AI reads.*CSV or Excel \(no limit\)/)
  const pdf = await extract(fakeDb({ aiToday: 20 }), BROCHURE, 'b.pdf')
  assert.equal(pdf.ok, true); assert.equal(pdf.draft.source, 'local'); assert.match(pdf.draft.notes[0], /used today’s 20 AI reads/)
  const draft = A.draftFromAi({ project: { name: 'Cached', pricing_rules: [], highlights: [], unsure_fields: [] }, units: [], layout_image: false, notes: [] })
  const hit = await extract(fakeDb({ aiToday: 20, cached: { draft, provider: 'gemini:x' } }), new Uint8Array(png), 'shot.png')
  assert.equal(hit.ok, true); assert.equal(hit.cached, true); assert.equal(hit.draft.project.name, 'Cached', 'a cached file is free even at the limit')
  const src = read('lib/import/project-extract.ts')
  assert.match(src, /eq\('source', 'ai'\)\.gte\('created_at', since\)/)
  assert.match(src, /eq\('file_sha256', sha256\)\.gte\('created_at', since\)/)
})

await test('the hand-over file is taken from this workspace only and deleted at once', async () => {
  const removed = []
  const db = { storage: { from: () => ({ download: async () => ({ data: new Blob([BROCHURE]) }), remove: async (p) => { removed.push(...p) } }) } }
  const org = '1b4e28ba-2fa1-41d2-883f-0016d3cca427'
  assert.equal(await X.takeImportUpload(db, org, '3d6a4adc-4ac3-43f4-a55a-2238f5eec649/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), null, 'another workspace’s folder')
  assert.equal(await X.takeImportUpload(db, org, `${org}/../x`), null)
  const bytes = await X.takeImportUpload(db, org, `${org}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`)
  assert.equal(bytes.length, BROCHURE.length)
  assert.deepEqual(removed, [`${org}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`])
})

await test('review: duplicates (in the file and in the project), missing values and what blocks Confirm', () => {
  const u = (code, area = 200) => ({ ...D.emptyUnit(), code, area, areaUnit: 'sqyd' })
  assert.deepEqual(D.duplicateCodes([u('A-1'), u('a-1 '), u('A-2')]), ['a-1'])
  assert.deepEqual(D.duplicateCodes([u('A-1'), u('A-3')], ['A-3']), ['a-3'])
  const draft = { project: { ...D.emptyProject(), unsure: ['location'] }, units: [u('1'), u('1'), u(''), u('4', null), { ...u('5'), unsure: true }], source: 'ai', layoutImage: false, notes: [] }
  const r = D.reviewDraft(draft, { mode: 'new' })
  assert.equal(r.project.name, 'Project name is missing'); assert.equal(r.project.kind, 'Choose the project type'); assert.match(r.project.location, /hard to read/)
  assert.deepEqual(r.units[0].error, ['Duplicate unit number']); assert.deepEqual(r.units[2].error, ['Unit / plot number missing']); assert.deepEqual(r.units[3].error, ['Area missing'])
  assert.deepEqual(r.units[4], { error: [], check: ['Hard to read — check this row'] })
  assert.ok(r.blocking.includes('Add the project name.')); assert.ok(r.blocking.some((b) => /4 units need fixing/.test(b)))
  const ex = D.reviewDraft({ ...draft, units: [u('7')] }, { mode: 'existing', existingCodes: ['7'] })
  assert.deepEqual(ex.units[0].error, ['Already in this project'])
  assert.equal(D.reviewDraft({ ...draft, project: { ...D.emptyProject(), name: 'X', kind: 'villa' }, units: [u('1')] }, { mode: 'new' }).blocking.length, 0)
})

await test('commit: payload, size limits and friendly refusals', () => {
  const draft = { project: { ...D.emptyProject(), name: 'Green Meadows', kind: 'plotted', baseRate: 45000, baseRateUnit: 'sqyd', pricingRules: ['PLC 5%'], highlights: ['Clubhouse'] }, units: [{ ...D.emptyUnit(), code: ' P-1 ', area: 200, areaUnit: 'sqyd', facing: 'East' }, { ...D.emptyUnit(), code: 'P-2', area: 100, areaUnit: 'sqft', price: 5 }], source: 'local', layoutImage: false, notes: [] }
  const body = { orgId: '1b4e28ba-2fa1-41d2-883f-0016d3cca427', mode: 'new', projectId: null, fileKind: 'pdf', fileSha256: 'a'.repeat(64), draft }
  assert.equal(D.CommitBodySchema.safeParse(body).success, true)
  assert.equal(D.CommitBodySchema.safeParse({ ...body, fileSha256: 'xyz' }).success, false)
  assert.equal(D.CommitBodySchema.safeParse({ ...body, fileKind: 'docx' }).success, false)
  assert.equal(D.CommitBodySchema.safeParse({ ...body, draft: { ...draft, units: Array.from({ length: 5001 }, () => draft.units[1]) } }).success, false)
  assert.equal(D.CommitBodySchema.safeParse({ ...body, draft: { ...draft, units: [{ ...draft.units[0], price: -1 }] } }).success, false)
  const p = D.toCommitPayload(D.CommitBodySchema.parse(body))
  assert.equal(p.project.category, 'plotted_developments'); assert.equal(p.project.type, 'plots')
  assert.match(p.project.description, /Base rate: ₹45,000 per Sq\.Yd/); assert.match(p.project.description, /• Clubhouse/)
  assert.equal(p.units[0].unit_number, 'P-1'); assert.equal(p.units[0].total_price, 9_000_000, 'rate × area when the units match')
  assert.equal(p.units[1].total_price, 5, 'a printed price wins')
  assert.equal(D.toCommitPayload({ ...D.CommitBodySchema.parse(body), mode: 'existing', projectId: '3d6a4adc-4ac3-43f4-a55a-2238f5eec649' }).project, null)
  assert.deepEqual(D.commitErrorMessage('plan limit: your plan includes 500 inventory units. Choose a plan on the Plan & billing page to add more.').status, 402)
  assert.match(D.commitErrorMessage('plan limit: your plan includes 500 inventory units. Choose a plan…').message, /goes over your plan/)
  assert.equal(D.commitErrorMessage('project import: only owners, admins and managers can import projects').status, 403)
  assert.equal(D.commitErrorMessage('project import: some unit numbers are already in this project').status, 409)
  assert.equal(D.commitErrorMessage('duplicate key value violates unique constraint').status, 409)
  const err = D.commitErrorMessage('relation "x" does not exist')
  assert.equal(err.status, 500); assert.doesNotMatch(err.message, /relation/, 'database details are never shown')
})

await test('routes, page and buttons are limited to owners, admins and managers; Rio’s chat takes no files', () => {
  for (const f of ['app/api/projects/import/extract/route.ts', 'app/api/projects/import/commit/route.ts', 'app/api/projects/import/[batchId]/undo/route.ts', 'app/api/projects/import/requests/route.ts', 'app/api/projects/import/requests/[requestId]/route.ts']) {
    const s = read(f)
    assert.match(s, /authorizeOrgAccess\(\w+(\.data)?\.orgId, \[\.\.\.PROJECT_IMPORT_ROLES\]\)/, f)
    assert.ok(s.indexOf('authorizeOrgAccess(') < s.indexOf('createServiceClient()', s.indexOf('export async function')), `${f}: authorise before any database work`)
  }
  assert.match(read('app/api/projects/import/units/route.ts'), /authorizeProjectAccess\(projectId, \[\.\.\.PROJECT_IMPORT_ROLES\]\)/)
  for (const f of ['app/api/projects/import/extract/route.ts', 'app/api/projects/import/commit/route.ts', 'app/api/projects/import/requests/route.ts', 'app/api/projects/import/requests/[requestId]/route.ts']) assert.match(read(f), /requireModule\(b\.orgId, 'projects'\) \?\? await requireModule\(b\.orgId, 'inventory'\)/, f)
  const page = read('app/(dashboard)/[orgSlug]/projects/import/page.tsx')
  assert.match(page, /if \(!canImportProjects\(role\)\) notFound\(\)/)
  assert.match(page, /Import inventory/)
  assert.match(page, /key=\{wantedRequest \?\? 'upload'\}/, 'confirming a request draft keeps the done screen (with Undo) after the refresh')
  assert.match(read('components/projects/ProjectImporter.tsx'), /const \[rd\] = useState\(requestDraft\)/)
  assert.match(read('app/(dashboard)/[orgSlug]/projects/page.tsx'), /isManager \? \(\s*<div[\s\S]*Import inventory/)
  assert.match(read('app/(dashboard)/[orgSlug]/projects/[projectId]/page.tsx'), /\{isManager \? \(\s*<Link\s*href=\{`\/\$\{orgSlug\}\/projects\/import\?project=/)
  const bubble = read('components/support/SupportBubble.tsx')
  assert.doesNotMatch(bubble, /Paperclip|type="file"|pending-file|setPendingImportFile/, 'no file upload in the chat')
  assert.match(read('app/(dashboard)/[orgSlug]/layout.tsx'), /<SupportBubble context="workspace"[^>]*role=\{workspace\.role\}/)
  assert.doesNotMatch(bubble, /lib\/import\//, 'the chat bubble does not load the importer')
  assert.equal(fs.existsSync(path.join(root, 'lib/import/pending-file.ts')), false)
})

await test('PDFs and pictures go to a setup request; AI runs only from the Console', () => {
  const ex = read('app/api/projects/import/extract/route.ts')
  assert.match(ex, /classifyImportFile/)
  assert.match(ex, /kind !== 'csv' && \w+\.kind !== 'xlsx'|!\['csv', 'xlsx'\]\.includes/, 'the self-serve reader takes sheets only')
  assert.match(ex, /code: 'request'/)
  const staff = read('app/api/admin/import-requests/[requestId]/route.ts')
  assert.match(staff, /authenticatePlatformAdmin\(\[\.\.\.CAN\.importRequests\], true\)/, 'staff only, with MFA')
  assert.match(staff, /logPlatformAction\(/)
  const R = read('lib/import/project-requests.ts')
  assert.match(R, /export async function runRequestReader/)
  assert.match(R, /actor_kind: 'platform'/, 'staff actions are written to the workspace audit log')
  for (const f of ['app/platform/imports/page.tsx', 'app/platform/imports/[requestId]/page.tsx']) assert.match(read(f), /can\(access\.role as StaffRole, 'importRequests'\)/, f)
  for (const f of ['components/projects/ProjectImporter.tsx', 'app/api/projects/import/requests/route.ts']) assert.doesNotMatch(read(f), /runRequestReader|extractProjectFile/, `${f}: a workspace never starts the AI reader`)
})

await test('Rio knows Import inventory and tells other roles it needs a manager', async () => {
  const G = await jiti.import(path.join(root, 'lib/support/guide.ts'))
  const a = G.answer('how do I upload a brochure pdf?', 'workspace', 'demo', 'owner')
  assert.equal(a.id, 'w-project-import')
  assert.match(a.text, /Import inventory/); assert.match(a.text, /can’t be sent in this chat/); assert.match(a.text, /setup request/); assert.match(a.text, /7 days/)
  assert.doesNotMatch(a.text, /AI reads/)
  assert.ok(a.links.some((l) => l.href === '/demo/projects/import'))
  const s = G.answer('how do I upload a brochure pdf?', 'workspace', 'demo', 'sales_exec')
  assert.equal(s.links.length, 0); assert.match(s.text, /This needs an owner, admin or sales manager/)
})

await test('migration: server-only tables with RLS, a private hand-over bucket, both functions re-check the role', () => {
  const m = read('supabase/migrations/20260130_project_import.sql')
  for (const t of ['project_import_extractions', 'project_import_batches', 'project_import_aliases', 'project_import_requests']) {
    assert.match(m, new RegExp(`ALTER TABLE public\\.${t} ENABLE ROW LEVEL SECURITY`), t)
  }
  assert.match(m, /REVOKE ALL ON TABLE public\.project_import_extractions, public\.project_import_batches, public\.project_import_aliases, public\.project_import_requests FROM PUBLIC, anon, authenticated/)
  assert.match(m, /'project-import-requests', 'project-import-requests', false, 15728640/, 'requests keep their file in a private bucket')
  assert.match(m, /CREATE UNIQUE INDEX IF NOT EXISTS uq_project_import_requests_open_project/, 'one open request per project')
  assert.match(m, /REVOKE ALL ON FUNCTION public\.guard_project_import_request\(\) FROM PUBLIC, anon, authenticated/)
  const commit = m.slice(m.indexOf('FUNCTION public.project_import_commit('))
  assert.match(commit, /PDFs and pictures are imported through a setup request/, 'a PDF or picture can only be committed from a request')
  assert.match(commit, /ready_for_client/)
  assert.doesNotMatch(m, /GRANT [^;]*project_import_\w+[^;]* TO (anon|authenticated)/)
  assert.match(m, /'project-import-tmp', 'project-import-tmp', false, 15728640/)
  for (const f of ['project_import_commit', 'project_import_undo']) {
    const body = m.slice(m.indexOf(`FUNCTION public.${f}(`))
    assert.match(body.slice(0, 600), /SECURITY DEFINER\s+SET search_path = pg_catalog, public, pg_temp/, f)
    assert.match(body.slice(0, 1500), /project_import_assert_role\(p_org, p_actor\)/, f)
    assert.match(m, new RegExp(`REVOKE ALL ON FUNCTION public\\.${f}\\([^)]*\\) FROM PUBLIC, anon, authenticated`), f)
  }
  assert.match(m, /interval '7 days'/)
})

console.log(`\n${passed} passed`)
