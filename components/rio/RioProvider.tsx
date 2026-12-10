'use client'
// components/rio/RioProvider.tsx — the central expression controller. Any part of the workspace asks Rio for a state
// (`useRio().express('happy')`, or `rioExpress('happy')` from lib/rio/bus.ts, which needs no React) and every Rio on screen
// shows it. The rules (what lasts, what wins, when Rio sleeps) are pure and live in lib/rio/expression.ts.
//   * It pauses loops while the tab is hidden, and reports the reduced-motion preference.
//   * Rio falls asleep after two quiet minutes and wakes on any interaction.
//   * The first mount in a browser session waves once when `welcome` is set (workspace only).
import * as React from 'react'
import {
  INITIAL_STATE, SLEEP_AFTER_MS, RIO_EXPRESS_EVENT, RIO_MODE_EVENT, currentExpression, expire, isExpression, onActivity, onInactive, request,
  type RioControllerState, type RioExpressionName,
} from '@/lib/rio/expression'

export interface RioApi {
  expression: RioExpressionName
  /** Page hidden: loops should pause. */
  paused: boolean
  reducedMotion: boolean
  /** A momentary expression (happy, wave, present, celebrate, concerned), then back to the mode. */
  express: (name: RioExpressionName, holdMs?: number) => void
  /** A held mode (idle, listening, thinking, sleeping) until the next one. */
  setMode: (name: 'idle' | 'listening' | 'thinking' | 'sleeping') => void
}

const Ctx = React.createContext<RioApi | null>(null)
const WELCOME_KEY = 're.rio.welcomed'

export function RioProvider({ children, welcome = false }: { children: React.ReactNode; welcome?: boolean }) {
  const [state, setState] = React.useState<RioControllerState>(INITIAL_STATE)
  const [now, setNow] = React.useState(0)
  const [paused, setPaused] = React.useState(false)
  const [reducedMotion, setReduced] = React.useState(false)
  const sleepTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pausedRef = React.useRef(false)
  const sleepingRef = React.useRef(false)

  const arm = React.useCallback(() => {
    clearTimeout(sleepTimer.current)
    sleepTimer.current = setTimeout(() => { if (!pausedRef.current) setState(onInactive) }, SLEEP_AFTER_MS)
  }, [])

  const express = React.useCallback((name: RioExpressionName, holdMs?: number) => {
    const t = Date.now()
    setState((s) => request(onActivity(s), name, t, holdMs)); setNow(t); arm()
  }, [arm])
  const setMode = React.useCallback((name: 'idle' | 'listening' | 'thinking' | 'sleeping') => {
    const t = Date.now()
    setState((s) => request(s, name, t)); setNow(t); arm()
  }, [arm])

  // A flash ends on its own: one timer for the moment it runs out.
  React.useEffect(() => {
    if (!state.flash) return
    const id = setTimeout(() => { setNow(Date.now()); setState((s) => expire(s, Date.now())) }, Math.max(0, state.flash.until - Date.now()) + 20)
    return () => clearTimeout(id)
  }, [state.flash])

  React.useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(mq.matches)
    sync(); mq.addEventListener('change', sync)
    const onVis = () => {
      pausedRef.current = document.hidden; setPaused(document.hidden)
      if (!document.hidden) { setState(onActivity); arm() }
    }
    onVis()
    document.addEventListener('visibilitychange', onVis)
    // Any interaction wakes Rio and restarts the quiet clock; throttled so a mouse move costs almost nothing.
    let last = 0
    const poke = () => {
      const t = Date.now()
      // Waking is never throttled: the first touch after sleep must register at once.
      if (!sleepingRef.current && t - last < 1500) return
      last = t
      setState((s) => (s.mode === 'sleeping' ? onActivity(s) : s)); arm()
    }
    const evs = ['pointerdown', 'keydown', 'pointermove', 'scroll', 'touchstart'] as const
    for (const e of evs) window.addEventListener(e, poke, { passive: true })
    const onExpress = (e: Event) => { const d = (e as CustomEvent).detail as { expression?: unknown; holdMs?: unknown } | undefined; if (d && isExpression(d.expression)) express(d.expression, typeof d.holdMs === 'number' ? d.holdMs : undefined) }
    const onMode = (e: Event) => { const d = (e as CustomEvent).detail as { expression?: unknown } | undefined; if (d && (d.expression === 'idle' || d.expression === 'listening' || d.expression === 'thinking' || d.expression === 'sleeping')) setMode(d.expression) }
    window.addEventListener(RIO_EXPRESS_EVENT, onExpress); window.addEventListener(RIO_MODE_EVENT, onMode)
    arm()
    return () => {
      mq.removeEventListener('change', sync); document.removeEventListener('visibilitychange', onVis)
      for (const e of evs) window.removeEventListener(e, poke)
      window.removeEventListener(RIO_EXPRESS_EVENT, onExpress); window.removeEventListener(RIO_MODE_EVENT, onMode)
      clearTimeout(sleepTimer.current)
    }
  }, [arm, express, setMode])

  // One welcome wave per browser session, when the workspace opens.
  React.useEffect(() => {
    if (!welcome) return
    let seen = false
    try { seen = sessionStorage.getItem(WELCOME_KEY) === '1'; sessionStorage.setItem(WELCOME_KEY, '1') } catch { /* private mode: wave once per page load */ }
    if (seen) return
    const id = setTimeout(() => express('wave'), 700)
    return () => clearTimeout(id)
  }, [welcome, express])

  React.useEffect(() => { sleepingRef.current = state.mode === 'sleeping' }, [state.mode])
  const api = React.useMemo<RioApi>(() => ({ expression: currentExpression(state, now), paused, reducedMotion, express, setMode }), [state, now, paused, reducedMotion, express, setMode])
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

const FALLBACK: RioApi = { expression: 'idle', paused: false, reducedMotion: false, express: () => {}, setMode: () => {} }
/** The shared Rio. Outside a provider it is a harmless idle Rio, so a component never has to check. */
export function useRio(): RioApi { return React.useContext(Ctx) ?? FALLBACK }
export const useHasRio = () => React.useContext(Ctx) !== null

/** Gives children a Rio: uses the surrounding one, or starts its own (the website and sign-in pages have none). */
export function RioScope({ children }: { children: React.ReactNode }) {
  return useHasRio() ? <>{children}</> : <RioProvider>{children}</RioProvider>
}
