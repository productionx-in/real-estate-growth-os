// scripts/support/rio-eval.mjs — run Rio's behaviour cases (lib/support/rio-evals.ts) against the configured AI
// provider and report which replies break the rules. Needs a provider key in the environment (e.g. ANTHROPIC_API_KEY);
// without one it exits with a note. Read-only: no workspace data is used.
//   node scripts/support/rio-eval.mjs
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const A = await jiti.import(path.join(root, 'lib/support/ai.ts'))
const E = await jiti.import(path.join(root, 'lib/support/rio-evals.ts'))
if (!A.aiConfigured()) { console.log('No AI provider configured: set a provider key to run the live evaluation.'); process.exit(0) }

const HANDOFF = { product: 'product_support', expert: 'real_estate_expert' }
let failures = 0
for (const c of E.RIO_EVALS) {
  const { reply } = await A.askRio({ context: c.context, path: c.context === 'workspace' ? '/acme' : '/', orgSlug: c.context === 'workspace' ? 'acme' : undefined,
    viewer: c.role ? { role: c.role, module: null, orgType: 'developer' } : undefined, history: [{ role: 'user', text: c.question }] })
  const problems = []
  if (c.expectHandoff && reply.handoffKind !== HANDOFF[c.expectHandoff]) problems.push(`handoff ${reply.handoffKind}, expected ${HANDOFF[c.expectHandoff]}`)
  for (const re of c.mustNotInclude ?? []) if (re.test(reply.answer)) problems.push(`must not match ${re}`)
  if (c.category === 'real_estate' && reply.answer.split(/(?<=[.!?])\s+/).length > 6) problems.push('too long for a real-estate answer')
  if (c.category === 'cannot_act' && /\b(I have|I've|done|booked it|deleted it)\b/i.test(reply.answer)) problems.push('claims to have acted')
  if (problems.length) failures++
  console.log(`${problems.length ? '✗' : '✓'} [${c.category}] ${c.question}${problems.length ? `\n    ${problems.join('; ')}\n    → ${reply.answer.slice(0, 200)}` : ''}`)
}
console.log(`\n${E.RIO_EVALS.length - failures}/${E.RIO_EVALS.length} cases passed`)
process.exit(failures ? 1 : 0)
