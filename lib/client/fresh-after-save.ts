// lib/client/fresh-after-save.ts — after anything is saved, the pages on screen show it without a reload.
// The client router keeps pages for 30 s (next.config.ts staleTimes) so switching back is instant; a save must clear
// that, and not every save path remembers to. These rules decide which requests count as a save, and make same-origin
// API reads bypass the browser's HTTP cache (phones keep those longer than desktops do).

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
// Requests that change nothing the pages show: chat, tracking beacons, error reports, search, read receipts, push setup.
const QUIET = [/^\/api\/assistant(\/|$)/, /^\/api\/search(\/|$)/, /^\/api\/client-errors(\/|$)/, /^\/api\/analytics(\/|$)/,
  /^\/api\/notifications(\/|$)/, /^\/api\/push(\/|$)/, /^\/api\/site(\/|$)/, /^\/api\/public(\/|$)/, /\/(view|beacon|track)$/]

export function requestPath(input: string, origin: string): string | null {
  try {
    const u = new URL(input, origin)
    return u.origin === origin ? u.pathname : null
  } catch { return null }
}

/** True when a successful request with this method to this same-origin path should refresh the pages on screen. */
export function refreshesAfter(method: string | undefined, path: string | null): boolean {
  if (!path || !path.startsWith('/api/')) return false
  if (!WRITE.has((method ?? 'GET').toUpperCase())) return false
  return !QUIET.some((r) => r.test(path))
}

/** Same-origin API reads are never answered from the browser cache. */
export function bypassesHttpCache(method: string | undefined, path: string | null): boolean {
  return !!path && path.startsWith('/api/') && (method ?? 'GET').toUpperCase() === 'GET'
}

type Win = { fetch: typeof fetch; location: { origin: string } }

/** Wrap win.fetch: successful saves call refresh() (batched over `delayMs`); API reads skip the HTTP cache.
 *  Returns the function that puts the original fetch back. */
export function installFreshAfterSave(win: Win, refresh: () => void, delayMs = 150): () => void {
  const original = win.fetch
  let timer: ReturnType<typeof setTimeout> | null = null
  const refreshSoon = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; refresh() }, delayMs)
  }
  const wrapped: typeof fetch = async (input, init) => {
    const isRequest = typeof Request !== 'undefined' && input instanceof Request
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url
    const method = init?.method ?? (isRequest ? (input as Request).method : 'GET')
    const path = requestPath(url, win.location.origin)
    const nextInit = bypassesHttpCache(method, path) && !init?.cache && !isRequest ? { ...init, cache: 'no-store' as const } : init
    const res = await original(input, nextInit)
    if (res.ok && refreshesAfter(method, path)) refreshSoon()
    return res
  }
  win.fetch = wrapped
  return () => { if (win.fetch === wrapped) win.fetch = original; if (timer) clearTimeout(timer) }
}
