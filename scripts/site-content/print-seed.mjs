// scripts/site-content/print-seed.mjs — prints the seed rows of migration 20260127 from lib/site-content/defaults.ts
// (validated first). Usage: node scripts/site-content/print-seed.mjs
import path from 'node:path'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')
const jiti = createJiti(path.join(root, 'x.mjs'), { alias: { '@': root } })
const { DEFAULTS } = await jiti.import(path.join(root, 'lib/site-content/defaults.ts'))
const { validateContent } = await jiti.import(path.join(root, 'lib/site-content/schema.ts'))
for (const [k, v] of Object.entries(DEFAULTS)) { const r = validateContent(k, v); if (!r.ok) { console.error(k, r.problems); process.exit(1) } }
const rows = Object.entries(DEFAULTS).map(([k, v]) => `  ('${k}', 1, 'published', $seed$${JSON.stringify(v)}$seed$::jsonb, 'Approved copy at launch (#189)', now())`)
console.log(rows.join(',\n'))
