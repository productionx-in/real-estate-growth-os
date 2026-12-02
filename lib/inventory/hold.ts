// lib/inventory/hold.ts — time left on a unit's hold, as people say it (components/inventory/HoldCountdown.tsx).
export function holdLeft(until: string, now = Date.now()): { text: string; ms: number } {
  const ms = new Date(until).getTime() - now
  if (ms <= 0) return { text: 'releasing now', ms: 0 }
  const m = Math.ceil(ms / 60_000)
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60
  return { text: d ? `${d}d ${h}h left` : h ? `${h}h ${mm}m left` : `${mm}m left`, ms }
}
