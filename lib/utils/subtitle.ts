// lib/utils/subtitle.ts — keep a page subtitle to one line; the rest of a long explanation moves behind a "?" hint.
export const SUBTITLE_MAX = 96

/** Split a long description into a one-line subtitle and the remaining help text (null when nothing to move). */
export function splitSubtitle(text: string, max = SUBTITLE_MAX): { subtitle: string; help: string | null } {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return { subtitle: t, help: null }
  // First sentence that fits, else cut at the last space before the limit.
  const m = /^(.{12,}?[.!?])\s+(?=\S)/.exec(t)
  if (m && m[1].length <= max) return { subtitle: m[1], help: t.slice(m[0].length).trim() || null }
  const cut = t.lastIndexOf(' ', max - 1)
  const head = t.slice(0, cut > 24 ? cut : max).replace(/[,;:\s]+$/, '')
  return { subtitle: head.replace(/[.]$/, '') + '…', help: t }
}
