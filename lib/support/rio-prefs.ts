// lib/support/rio-prefs.ts — how visible Rio (the help bubble) is, per person, saved in this browser.
// 100 = solid, lower = see-through until hovered or opened, 0 = hidden (still reachable from Help pages).
export const RIO_OPACITY_KEY = 're.rio.opacity'
export const RIO_OPACITY_EVENT = 're:rio-opacity'
export const RIO_OPACITY_CHOICES = [
  { value: 100, label: 'Solid' }, { value: 75, label: '75%' }, { value: 50, label: '50%' }, { value: 30, label: '30%' }, { value: 0, label: 'Hidden' },
] as const

export function readRioOpacity(): number {
  try {
    const v = Number(window.localStorage.getItem(RIO_OPACITY_KEY))
    return RIO_OPACITY_CHOICES.some((c) => c.value === v) && window.localStorage.getItem(RIO_OPACITY_KEY) !== null ? v : 100
  } catch { return 100 }
}

export function saveRioOpacity(v: number) {
  try { window.localStorage.setItem(RIO_OPACITY_KEY, String(v)) } catch { /* private mode: applies to this page only */ }
  window.dispatchEvent(new CustomEvent(RIO_OPACITY_EVENT, { detail: v }))
}
