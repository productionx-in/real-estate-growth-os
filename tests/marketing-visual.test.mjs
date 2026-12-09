// Visual pass: shared icon map, interactive roadmap/outcomes/workflow, reduced-motion safety.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve(import.meta.dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
let passed = 0
const test = (n, f) => { f(); passed++ }

test('roadmap track is data-driven, keyboard-operable and keeps statuses derived', () => {
  const s = read('components/marketing/visual/RoadmapTrack.tsx')
  assert.match(s, /role="tablist"/); assert.match(s, /ArrowRight/); assert.match(s, /aria-selected/)
  assert.match(s, /labels\[it\.status\]/)
  assert.match(read('app/page.tsx'), /<RoadmapTrack stages=\{ROADMAP\} labels=\{STATUS_LABEL\}/)
})
test('product pages use the visual outcome and workflow components', () => {
  const s = read('components/marketing/ProductPage.tsx')
  assert.match(s, /<OutcomeCards items=\{c\.outcomes\}/); assert.match(s, /<WorkflowPath steps=\{c\.workflow\.steps\}/)
})
test('autoplay is opt-in and hidden for reduced motion; icons are decorative', () => {
  const w = read('components/marketing/visual/WorkflowPath.tsx')
  assert.match(w, /prefers-reduced-motion/); assert.match(w, /setPlaying\(false\)/)
  for (const f of ['RoadmapTrack', 'WorkflowPath', 'OutcomeCards']) assert.match(read(`components/marketing/visual/${f}.tsx`), /aria-hidden/)
})
test('motion css is reduced-motion safe', () => {
  const c = read('app/globals.css')
  assert.match(c, /prefers-reduced-motion[\s\S]*\.mk-reveal/)
})
console.log(`Marketing visual: ${passed} checks passed.`)
