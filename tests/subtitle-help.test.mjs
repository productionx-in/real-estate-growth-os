// Page subtitles stay one line; the rest of a long explanation sits behind the "?" hint.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url)
const { splitSubtitle, SUBTITLE_MAX } = jiti('../lib/utils/subtitle.ts')

const short = 'Your leads, newest first.'
assert.deepEqual(splitSubtitle(short), { subtitle: short, help: null })

const long = 'See every lead in one place. Filter by stage, source or owner, then open a lead to log calls, notes and follow-ups. Bulk actions apply to the selected rows only.'
const a = splitSubtitle(long)
assert.equal(a.subtitle, 'See every lead in one place.')
assert.ok(a.help && a.help.startsWith('Filter by stage'))

const noStop = 'x'.repeat(10) + ' ' + 'word '.repeat(40)
const b = splitSubtitle(noStop)
assert.ok(b.subtitle.length <= SUBTITLE_MAX + 1 && b.subtitle.endsWith('…') && b.help)

const firstTooLong = 'This single opening sentence just keeps going well past the one-line limit for a page subtitle, then ends. Second.'
const c = splitSubtitle(firstTooLong)
assert.ok(c.subtitle.length <= SUBTITLE_MAX + 1 && c.help)
console.log('  ✓ splitSubtitle: short stays, first sentence becomes the subtitle, the rest becomes help')

for (const f of ['components/layout/PageShell.tsx', 'components/platform/ConsoleUI.tsx', 'components/settings/SettingsSection.tsx']) {
  const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8')
  assert.ok(src.includes('splitSubtitle') && src.includes('HelpHint'), f + ' uses the one-line subtitle + help hint')
}
const hint = readFileSync(new URL('../components/ui/help-hint.tsx', import.meta.url), 'utf8')
assert.ok(hint.includes('aria-expanded') && hint.includes("'Escape'"), 'help hint is keyboard- and screen-reader-friendly')
console.log('  ✓ page headers use the shared one-line subtitle and "?" help hint')
console.log('Subtitle help: 2 checks passed.')
