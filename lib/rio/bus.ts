// lib/rio/bus.ts — lets any feature (a toast, a save button, an achievement banner) ask Rio for an expression without
// importing the character or React. A no-op on the server and when no Rio is mounted.
import { isExpression, RIO_EXPRESS_EVENT, RIO_MODE_EVENT, RIO_OPEN_EVENT, type RioExpressionName } from './expression'

function fire(type: string, detail?: unknown) {
  if (typeof window === 'undefined') return
  try { window.dispatchEvent(new CustomEvent(type, { detail })) } catch { /* never let a mascot break a feature */ }
}

/** A momentary expression: rioExpress('happy') after a save, rioExpress('concerned') after an error. */
export function rioExpress(expression: RioExpressionName, holdMs?: number) {
  if (isExpression(expression)) fire(RIO_EXPRESS_EVENT, { expression, holdMs })
}
/** A held mode: rioMode('thinking') while something loads; rioMode('idle') when it is done. */
export function rioMode(expression: 'idle' | 'listening' | 'thinking' | 'sleeping') { fire(RIO_MODE_EVENT, { expression }) }
/** Opens the assistant panel (the same one the launcher opens). */
export function rioOpenAssistant() { fire(RIO_OPEN_EVENT) }
