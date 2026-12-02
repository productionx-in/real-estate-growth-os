// lib/auth/portal.ts — which sign-in page an account belongs to. RE staff (an active platform_users record) sign in
// only on the RE team page (/staff); everyone else (customers, partner agencies) only on the client page (/login).
// Enforced on the server three ways: the sign-in check (/api/auth/portal) ends a session started on the wrong page,
// customer workspaces and their APIs refuse staff accounts, and the console refuses accounts without a staff record.
import type { SupabaseClient } from '@supabase/supabase-js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>
export type Portal = 'staff' | 'client'

export const PORTAL_HOME: Record<Portal, string> = { staff: '/staff', client: '/login' }

/** Shown on the page the person used, naming the page they should use instead. */
export const WRONG_PORTAL_MESSAGE: Record<Portal, string> = {
  // Used the staff page with a client account.
  staff: 'This is a client account, so it can’t sign in here. Use the client sign-in page instead.',
  // Used the client page with an RE staff account.
  client: 'This is an RE team account, so it can’t sign in here. Use the RE team sign-in page (/staff) instead.',
}

/** The portal an account belongs to: 'staff' for an active RE staff record, otherwise 'client'. */
export async function portalOf(db: Db, authUserId: string): Promise<Portal> {
  const { data } = await db.from('platform_users').select('id').eq('user_id', authUserId).eq('is_active', true).maybeSingle()
  return data ? 'staff' : 'client'
}

/** The problem with signing in on `used`, or null when it is the account's own page. */
export function portalProblem(used: Portal, belongs: Portal): { message: string; home: string } | null {
  return used === belongs ? null : { message: WRONG_PORTAL_MESSAGE[used], home: PORTAL_HOME[belongs] }
}
