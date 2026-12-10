// Rio universal P3 (lib/plots/masterplan.ts): the clean masterplan base layer drawn from plot outlines — site and roads,
// lot lines, road widths and scale bar in vector strokes (no font text), north arrow; renders to a PNG of the page size.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import sharp from 'sharp'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const MP = jiti(path.join(root, 'lib/plots/masterplan.ts'))

// Two blocks of 2 × 4 plots (30 × 40 px each) on a 1000 × 600 page, a road between them.
const plots = []
for (const [bx, by] of [[0.2, 0.2], [0.5, 0.2]]) for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
  const x = bx + c * 0.03, y = by + r * (40 / 600)
  plots.push({ label: `${plots.length + 1}`, points: [[x, y], [x + 0.03, y], [x + 0.03, y + 40 / 600], [x, y + 40 / 600]] })
}
const scale = { ftPerPx: 1, width: 1000, height: 600, source: 'edge' }

test('convex hull: corners only, counter-clockwise', () => {
  const h = MP.convexHull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2], [1, 0.5]])
  assert.deepEqual(h, [[0, 0], [2, 0], [2, 2], [0, 2]])
})

test('vector digits: one stroke per lit segment, centred', () => {
  const d = MP.strokeText("30'", 100, 100, 20)
  assert.equal(d.match(/M/g).length, 5 + 6 + 1) // 3 = abgcd, 0 = abcdef, feet mark
  assert.doesNotMatch(d, /NaN/)
  assert.equal(MP.strokeText('x', 0, 0, 10), '', 'unknown characters are skipped')
})

test('scale bar picks a round length near the target', () => {
  assert.deepEqual(MP.scaleBar(scale, 140), { feet: 100, px: 100 })
  assert.deepEqual(MP.scaleBar({ ...scale, ftPerPx: 0.5 }, 180), { feet: 100, px: 200 })
})

test('svg: page-sized, plots, roads, north arrow; scale bar only with a scale; no font text', () => {
  const svg = MP.masterplanSvg({ width: 1000, height: 600, plots, roads: [{ at: [0.4, 0.25], widthFt: 30 }], scale })
  assert.match(svg, /^<svg [^>]*width="1000" height="600"/)
  assert.equal(svg.match(/<polygon /g).length, 2 + plots.length + 2) // boundary, road ground, plots, arrow halves
  assert.doesNotMatch(svg, /<text/)
  assert.match(svg, /<rect x="30"/, 'scale bar drawn')
  const noScale = MP.masterplanSvg({ width: 1000, height: 600, plots })
  assert.doesNotMatch(noScale, /<rect x=/)
  assert.equal(MP.masterplanSvg({ width: 1000, height: 600, plots: plots.slice(0, 2) }), null, 'too few plots')
  assert.equal(MP.masterplanSvg({ width: 1000, height: 600, plots }), noScale, 'deterministic')
})

test('renders to a PNG the size of the page; plot interiors are plot colour, gaps road grey, outside land', async () => {
  const svg = MP.masterplanSvg({ width: 1000, height: 600, plots, roads: [{ at: [0.4, 0.25], widthFt: 30 }], scale })
  const { data, info } = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.equal(info.width, 1000); assert.equal(info.height, 600)
  const at = (x, y) => { const i = (y * 1000 + x) * 3; return '#' + [...data.subarray(i, i + 3)].map((v) => v.toString(16).padStart(2, '0')).join('') }
  assert.equal(at(215, 140), MP.MASTERPLAN_COLOURS.plot) // inside plot 1
  assert.equal(at(400, 140), MP.MASTERPLAN_COLOURS.road) // between the blocks
  assert.equal(at(5, 300), MP.MASTERPLAN_COLOURS.land)
  if (process.env.MASTERPLAN_OUT) fs.writeFileSync(process.env.MASTERPLAN_OUT, await sharp(Buffer.from(svg)).png().toBuffer())
})

test('wiring: staff Studio generates it as the backdrop, draft-only and audited', () => {
  const st = fs.readFileSync(path.join(root, 'lib/plots/studio-server.ts'), 'utf8')
  assert.match(st, /export async function generateMasterplan[\s\S]*?if \(!editable\(v\)\) return fail\(409[\s\S]*?if \(!\(await mayDraw\(db, v\)\)\) return fail\(403[\s\S]*?\.eq\('org_id', a\.orgId\)\.eq\('version_id', v\.id\)/)
  assert.match(fs.readFileSync(path.join(root, 'app/api/admin/plot-maps/versions/[versionId]/studio/route.ts'), 'utf8'), /action: 'plot_map\.backdrop_generated'/)
  assert.match(fs.readFileSync(path.join(root, 'components/platform/MapStudioPanel.tsx'), 'utf8'), /action: 'generate_backdrop'/)
})
