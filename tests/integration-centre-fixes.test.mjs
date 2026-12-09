// tests/integration-centre-fixes.test.mjs — Integration Centre fixes: the connection modal is provider-aware (no Facebook
// wording on a website connection), RE's own site may always submit a form (Live Test Console, /forms/view), website DNS
// verification is optional, portals get a real endpoint + key + POST test (no placeholders), setup-help buttons exist,
// and the Rio mascot uses the brand palette. Source-level checks on the real files.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
function test(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`) }
console.log('INTEGRATION CENTRE FIXES')

test('connection modal shows Facebook only for Meta connections', () => {
  const s = read('components/integrations/ConnectionDetailsModal.tsx')
  assert.match(s, /connection\.provider === 'meta_ads'/)
  assert.match(s, /isMeta \? <FacebookIcon/)
  assert.match(s, /\{isMeta && \(\s*<button[\s\S]*?Connected Facebook Pages/)
  assert.doesNotMatch(s, /Stage 4B/)
  assert.doesNotMatch(s, /incoming Meta forms/)
})

test('RE\'s own site is always allowed to submit; other sites still need the allow list', () => {
  const s = read('lib/integrations/forms/ingest.ts')
  assert.match(s, /appHostname\(\)/)
  assert.match(s, /allowedDomains\.length > 0 && !fromApp && !isDomainAllowed/)
  assert.match(s, /allowedDomains\.length === 0 && !fromApp/)
})

test('website domain verification is optional and calm; email domains keep Action required', () => {
  const s = read('components/integrations/IntegrationHub.tsx')
  assert.match(s, /Optional · not verified/)
  assert.match(s, /email \? '⚠️ Action required'/)
  assert.match(s, /Optional\. Your website forms already work without this/)
})

test('portal modal: real endpoint and key, real POST test, no placeholders or fake lead ids', () => {
  const s = read('components/integrations/PortalIntegrationModal.tsx')
  for (const bad of ['[connectionId]', '<portal_api_key>', 'lead_sim_', 'Ingestion Ingestion', 'setTimeout(() => {\n      setIsTesting']) assert.ok(!s.includes(bad), `no ${bad}`)
  assert.match(s, /Generate Portal Endpoint & Key/)
  assert.match(s, /\/webhook-secret/)
  assert.match(s, /await fetch\(endpoint/)
  assert.match(s, /RE-TEST-/)
  assert.match(s, /It is shown only once/)
  assert.match(read('components/integrations/IntegrationCentreView.tsx'), /existingConnections=\{connections\.filter\(\(c\) => c\.provider\.startsWith\('property_portal_'\)\)\}/)
})

test('Website and Portal cards offer copy-instructions and Request RE Team Setup (opens a support case)', () => {
  const h = read('components/integrations/SetupHelp.tsx')
  assert.match(h, /Copy instructions for \$\{audience\}/)
  assert.match(h, /Request RE Team Setup/)
  assert.match(h, /fetch\('\/api\/help'/)
  assert.match(h, /\[key hidden\]/, 'a key is never sent in the support case')
  assert.match(read('components/integrations/PortalIntegrationModal.tsx'), /audience="Portal AM"/)
  assert.match(read('components/integrations/WebsiteEnquiryWizardModal.tsx'), /audience="Web Dev"/)
})

test('Rio mascot uses the RE brand palette, not green', () => {
  const css = read('app/globals.css')
  assert.equal((css.match(/--parrot-body: #818cf8;/g) || []).length, 2)
  assert.doesNotMatch(css, /--parrot-body: #4ade80/)
})

console.log(`\nIntegration Centre fixes: ${passed} checks passed.`)
