'use client'
// lib/supabase/client.ts
// Use ONLY in Client Components.
// If the deployment is missing its Supabase settings, people see "sign-in isn't available" (never the library's
// technical message); the exact cause is written to the browser console for whoever is fixing it.
import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/types/database'
import { SIGN_IN_UNAVAILABLE } from '@/lib/auth/sign-in-message'

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    console.error('[supabase] NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY was not set when this build was made — add it in the hosting settings and redeploy.')
    throw new Error(SIGN_IN_UNAVAILABLE)
  }
  return createBrowserClient<Database>(url, key)
}
