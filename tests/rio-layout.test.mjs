import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const { cleanLayout, groupBlocks } = jiti(path.join(root, 'lib/plots/layout.ts'))
const { detectCells } = jiti(path.join(root, 'lib/plots/cells.ts'))

const mk = (id, x0, y0, x1, y1, ragged = false) => {
  const pts = ragged ? [[x0, y0], [x1, y0 + 0.0004], [x1, y1], [x0 + 0.0003, y1]] : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  return { id, kind: 'plot', points: pts, area: (x1 - x0) * (y1 - y0), centre: [(x0 + x1) / 2, (y0 + y1) / 2], bbox: [x0, y0, x1, y1], pixels: 1000 }
}

test('cleanLayout: ragged near-rectangles become rectangles and neighbours share one edge', () => {
  const a = mk(1, 0.1, 0.1, 0.2001, 0.2, true), b = mk(2, 0.2012, 0.1, 0.3, 0.2, true)
  const { plots, report } = cleanLayout([a, b])
  assert.equal(report.rectified, 2)
  assert.equal(plots[0].bbox[2], plots[1].bbox[0], 'the shared edge is one line: no gap, no overlap')
  assert.equal(plots[0].points.length, 4)
})
test('cleanLayout: a cell that sits on top of another is dropped', () => {
  const big = mk(1, 0.1, 0.1, 0.2, 0.2), dup = mk(2, 0.11, 0.11, 0.19, 0.19)
  const { plots, report } = cleanLayout([dup, big])
  assert.equal(plots.length, 1); assert.equal(report.overlapDropped, 1); assert.equal(plots[0].id, 1)
})
test('cleanLayout: an L-shaped plot keeps its own corners', () => {
  const L = { ...mk(1, 0.1, 0.1, 0.2, 0.2), points: [[0.1, 0.1], [0.2, 0.1], [0.2, 0.15], [0.15, 0.15], [0.15, 0.2], [0.1, 0.2]] }
  assert.equal(cleanLayout([L]).plots[0].points.length, 6)
})
test('groupBlocks: plots separated by a road are different blocks', () => {
  const left = [0, 1, 2].map((i) => mk(i, 0.1 + i * 0.05, 0.1, 0.15 + i * 0.05, 0.15))
  const right = [0, 1, 2].map((i) => mk(10 + i, 0.6 + i * 0.05, 0.1, 0.65 + i * 0.05, 0.15))
  const { block, sizes } = groupBlocks([...left, ...right])
  assert.equal(sizes.length, 2); assert.deepEqual(sizes, [3, 3]); assert.equal(block[0], block[2]); assert.notEqual(block[0], block[3])
})

test('detectCells: printed text over plots does not break them into pieces', () => {
  const W = 400, H = 200, data = new Uint8Array(W * H * 3).fill(255)
  const dark = (x, y) => { const i = (y * W + x) * 3; data[i] = data[i + 1] = data[i + 2] = 20 }
  for (let x = 0; x < W; x++) for (const y of [0, 100, 199]) dark(x, y)
  for (let y = 0; y < H; y++) for (const x of [0, 200, 399]) dark(x, y)
  // a printed digit with a closed counter (a ring) inside each plot
  for (const [cx, cy] of [[100, 50], [300, 50], [100, 150], [300, 150]]) for (let x = cx - 7; x <= cx + 7; x++) for (let y = cy - 7; y <= cy + 7; y++) if (x === cx - 7 || x === cx + 7 || y === cy - 7 || y === cy + 7) dark(x, y)
  const withText = detectCells({ data, width: W, height: H, channels: 3 }, { minPixels: 50 })
  assert.equal(withText.plots.length, 4)
  assert.ok(withText.textRemoved >= 4)
  const raw = detectCells({ data, width: W, height: H, channels: 3 }, { minPixels: 50, stripText: false })
  assert.ok(raw.cells.length > withText.cells.length, 'without the text step each digit counter becomes an extra cell')
})

test('blockTiles: one tile per block, covering its plots; a page with one block gets none', () => {
  const { blockTiles } = jiti(path.join(root, 'lib/plots/layout.ts'))
  const left = [0, 1, 2].map((i) => mk(i, 0.1 + i * 0.05, 0.1, 0.15 + i * 0.05, 0.15))
  const right = [0, 1, 2].map((i) => mk(10 + i, 0.6 + i * 0.05, 0.1, 0.65 + i * 0.05, 0.15))
  const plots = [...left, ...right]
  const { block } = groupBlocks(plots)
  const tiles = blockTiles(plots, block)
  assert.equal(tiles.length, 2)
  for (const [i, p] of plots.entries()) {
    const t = tiles[block[i]]
    assert.ok(p.bbox[0] >= t.x && p.bbox[2] <= t.x + t.w + 1e-9 && p.bbox[1] >= t.y && p.bbox[3] <= t.y + t.h + 1e-9, `plot ${i} inside its tile`)
  }
  assert.equal(blockTiles(left, left.map(() => 0)), null)
})
test('blockTiles: a big block is split in two; too many blocks falls back to the grid', () => {
  const { blockTiles } = jiti(path.join(root, 'lib/plots/layout.ts'))
  const row = Array.from({ length: 70 }, (_, i) => mk(i, 0.05 + i * 0.012, 0.1, 0.06 + i * 0.012, 0.15))
  const other = [mk(100, 0.2, 0.7, 0.25, 0.75)]
  const plots = [...row, ...other]
  const block = [...row.map(() => 0), 1]
  assert.equal(blockTiles(plots, block).length, 3)
  assert.equal(blockTiles(plots, block, { maxTiles: 2 }), null)
})
