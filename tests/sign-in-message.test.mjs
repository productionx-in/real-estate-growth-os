// tests/sign-in-message.test.mjs — a failed sign-in never shows people a technical message (lib/auth/sign-in-message.ts):
// known Supabase answers are rewritten in plain words; anything else, such as a build missing its Supabase settings
// ("@supabase/ssr: Your project's URL and API key are required…") or a network failure, becomes one calm sentence.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const jiti = createJiti(import.meta.url, { alias: { '@': root } })
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const M = await jiti.import(path.join(root, 'lib/auth/sign-in-message.ts'))
let passed = 0
const test = async (n, fn) => { await fn(); passed++; console.log(`  ✓ ${n}`) }
console.log('SIGN-IN MESSAGES')
const quiet = console.error; console.error = () => {}

await test('technical and unknown errors become one calm sentence', () => {
  for (const raw of [
    "@supabase/ssr: Your project's URL and API key are required to create a Supabase client! Check your Supabase project's API settings to find these values https://supabase.com/dashboard/project/_/settings/api",
    'Failed to fetch', 'TypeError: NetworkError when attempting to fetch resource.', 'Database error querying schema', '', undefined, new Error('boom'),
  ]) {
    const out = M.signInErrorMessage(raw)
    assert.equal(out, M.SIGN_IN_UNAVAILABLE, String(raw))
    assert.doesNotMatch(out, /supabase|https?:|api key|fetch/i)
  }
})

await test('known answers are rewritten in plain words', () => {
  assert.match(M.signInErrorMessage('Invalid login credentials'), /don’t match/)
  assert.match(M.signInErrorMessage('User is banned'), /switched off/)
  assert.match(M.signInErrorMessage('Email not confirmed'), /Confirm your email/)
  assert.match(M.signInErrorMessage('email rate limit exceeded'), /Too many attempts/)
  assert.equal(M.signInErrorMessage(new Error(M.SIGN_IN_UNAVAILABLE)), M.SIGN_IN_UNAVAILABLE)
})

await test('the browser client throws the calm sentence, and both sign-in forms show only translated messages', () => {
  const client = read('lib/supabase/client.ts')
  assert.match(client, /throw new Error\(SIGN_IN_UNAVAILABLE\)/)
  assert.doesNotMatch(client, /NEXT_PUBLIC_SUPABASE_URL!/)
  for (const f of ['components/login/CustomerSignIn.tsx', 'components/auth/LoginForm.tsx']) {
    const src = read(f)
    assert.match(src, /signInErrorMessage\(/, f)
    assert.doesNotMatch(src, /setError\((resetErr|signInErr|error)\.message\)|: error\.message\)/, f)
    assert.doesNotMatch(src, /^\s*const supabase = createClient\(\)/m, `${f} must not create the client while rendering`)
  }
})

console.error = quiet
console.log(`\nSign-in messages: ${passed} passed`)
