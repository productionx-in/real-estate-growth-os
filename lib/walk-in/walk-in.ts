// lib/walk-in/walk-in.ts — rules for the site walk-in QR check-in, free of React and the database so they are testable.
// The QR carries a random token; only its SHA-256 hash is stored. A visitor (or the receptionist) gives a name, a
// mobile number and what they are looking for; the visit is recorded and the on-duty salesperson is told.
import crypto from 'node:crypto'
import { indianMobile } from '@/lib/marketing/demo-quick'

export const WALK_IN_LABEL_MAX = 80

/** A new link token: 256 random bits, URL-safe. Shown once at creation; only its hash is kept. */
export function newWalkInToken(): string {
  return crypto.randomBytes(32).toString('base64url')
}
export function hashWalkInToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}
/** A token as it may appear in a URL (anything else is not a candidate and never reaches the database). */
export function cleanWalkInToken(raw: unknown): string | null {
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : null
}

export interface WalkInInput { name: string; mobile: string; interest?: string; website?: string }
export type WalkInCheck =
  | { ok: true; value: { name: string; phone: string; interest: string | null } }
  | { ok: false; field: 'name' | 'mobile'; error: string }

export function checkWalkIn(i: WalkInInput): WalkInCheck {
  const name = (i.name ?? '').trim().replace(/\s+/g, ' ')
  if (name.length < 2 || name.length > 100) return { ok: false, field: 'name', error: 'Please enter your name.' }
  const phone = indianMobile(i.mobile ?? '')
  if (!phone) return { ok: false, field: 'mobile', error: 'Please enter a 10-digit mobile number.' }
  const interest = (i.interest ?? '').trim().slice(0, 120) || null
  return { ok: true, value: { name, phone, interest } }
}

/** What the visitor is told: never lead data, never another visitor's details. */
export function thanksMessage(repFirstName: string | null): string {
  return repFirstName ? `Thank you. ${repFirstName} will be with you shortly.` : 'Thank you. A member of our team will be with you shortly.'
}
export function firstNameOf(full: string | null | undefined): string | null {
  const f = (full ?? '').trim().split(/\s+/)[0]
  return f ? f.slice(0, 40) : null
}
