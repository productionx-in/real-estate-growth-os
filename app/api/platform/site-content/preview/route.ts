// app/api/platform/site-content/preview/route.ts — staff-only preview of a website-content draft: switches on
// Next.js draft mode (a signed cookie) for this browser and opens the page, which then shows its draft. Anyone who
// can read Website content (MFA-verified) may preview; ?off=1 switches preview off again.
import { NextResponse, type NextRequest } from 'next/server'
import { draftMode } from 'next/headers'
import { staffActor } from '@/lib/platform/route-auth'
import { PAGE_PATH, isPageKey } from '@/lib/site-content/schema'

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  const page = q.get('page')
  const to = isPageKey(page) ? PAGE_PATH[page] : '/'
  if (q.get('off') === '1') {
    (await draftMode()).disable()
    return NextResponse.redirect(new URL(to, request.url))
  }
  const a = await staffActor('siteContentView')
  if (!a.success) return a.response
  ;(await draftMode()).enable()
  return NextResponse.redirect(new URL(to, request.url))
}
