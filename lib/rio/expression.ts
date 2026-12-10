// lib/rio/expression.ts — Rio's expression system, as pure logic (no React, no DOM), so the provider, the avatar and the
// tests share one definition. Artwork lives in components/rio; nothing here knows about the application.
//
// Two kinds of expression:
//   * a MODE is held until it is released: idle (rest), listening, thinking, sleeping;
//   * a FLASH is shown for a moment, then the mode comes back: happy, wave, present, celebrate, concerned.
// `blink` is an overlay on a mode (an eyelid), and `avatar` is the compact, still identity for small placements.
export const RIO_EXPRESSIONS = ['idle', 'blink', 'thinking', 'listening', 'happy', 'wave', 'present', 'celebrate', 'concerned', 'sleeping', 'avatar'] as const
export type RioExpressionName = (typeof RIO_EXPRESSIONS)[number]

export type RioMode = 'idle' | 'listening' | 'thinking' | 'sleeping'
export type RioFlash = 'happy' | 'wave' | 'present' | 'celebrate' | 'concerned'

const MODES: readonly string[] = ['idle', 'listening', 'thinking', 'sleeping']
const FLASHES: readonly string[] = ['happy', 'wave', 'present', 'celebrate', 'concerned']
export const isMode = (n: string): n is RioMode => MODES.includes(n)
export const isFlash = (n: string): n is RioFlash => FLASHES.includes(n)
export const isExpression = (n: unknown): n is RioExpressionName => typeof n === 'string' && (RIO_EXPRESSIONS as readonly string[]).includes(n)

/** How long each flash lasts when the caller does not say. */
export const FLASH_MS: Record<RioFlash, number> = { happy: 1800, wave: 2600, present: 2400, celebrate: 3200, concerned: 2600 }
/** A stronger flash is not cut short by a weaker one that arrives while it is showing. */
export const FLASH_PRIORITY: Record<RioFlash, number> = { concerned: 4, celebrate: 3, wave: 2, present: 2, happy: 1 }
export const MAX_FLASH_MS = 8000
/** Rio rests after this long without any interaction. */
export const SLEEP_AFTER_MS = 120_000

export interface RioControllerState {
  mode: RioMode
  flash: { name: RioFlash; until: number } | null
}
export const INITIAL_STATE: RioControllerState = { mode: 'idle', flash: null }

/** What to draw right now. */
export function currentExpression(s: RioControllerState, now: number): RioExpressionName {
  return s.flash && s.flash.until > now ? s.flash.name : s.mode
}

/** Drops a flash that has run out. Returns the same object when nothing changed. */
export function expire(s: RioControllerState, now: number): RioControllerState {
  return s.flash && s.flash.until <= now ? { ...s, flash: null } : s
}

/** Asks for an expression. Modes replace the resting mode; flashes show for `holdMs` unless something stronger is showing. */
export function request(s: RioControllerState, name: RioExpressionName, now: number, holdMs?: number): RioControllerState {
  if (name === 'avatar' || name === 'blink') return s // not states: avatar is a placement, blink is an overlay
  const live = expire(s, now)
  if (isMode(name)) return live.mode === name ? live : { ...live, mode: name }
  const ms = Math.min(MAX_FLASH_MS, Math.max(300, holdMs ?? FLASH_MS[name]))
  if (live.flash && live.flash.until > now && FLASH_PRIORITY[live.flash.name] > FLASH_PRIORITY[name]) return live
  return { ...live, flash: { name, until: now + ms } }
}

/** Inactivity: a resting Rio falls asleep; any activity wakes a sleeping one. Listening and thinking are never interrupted. */
export function onInactive(s: RioControllerState): RioControllerState { return s.mode === 'idle' ? { ...s, mode: 'sleeping' } : s }
export function onActivity(s: RioControllerState): RioControllerState { return s.mode === 'sleeping' ? { ...s, mode: 'idle' } : s }

/** Delay before the next blink, 2.8–6.2 s; `rand` is Math.random in the browser and fixed in tests. */
export function nextBlinkDelay(rand: number): number { return Math.round(2800 + Math.min(1, Math.max(0, rand)) * 3400) }
export const BLINK_MS = 140
/** About one blink in five is a quick double blink. */
export const isDoubleBlink = (rand: number) => rand > 0.8
/** Only an awake, facing-forward Rio blinks. */
export const canBlink = (e: RioExpressionName) => e === 'idle' || e === 'listening' || e === 'thinking' || e === 'wave' || e === 'present'

/** The event any code can dispatch to move Rio, without importing React. See lib/rio/bus.ts. */
export const RIO_EXPRESS_EVENT = 'rio:express'
export const RIO_MODE_EVENT = 'rio:mode'
export const RIO_OPEN_EVENT = 'rio:open'
