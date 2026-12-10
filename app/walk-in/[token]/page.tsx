// app/walk-in/[token]/page.tsx — the site walk-in check-in a QR code opens. Public, no sign-in, not indexed. An unknown or
// turned-off link shows the same "not active" page, so the page never says whether a link ever existed.
import type { Metadata } from 'next'
import { createServiceClient } from '@/lib/supabase/server'
import { WalkInForm } from '@/components/walk-in/WalkInForm'
import { cleanWalkInToken } from '@/lib/walk-in/walk-in'
import { resolveWalkInToken } from '@/lib/walk-in/server'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Welcome', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function WalkInPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ kiosk?: string }> }) {
  const token = cleanWalkInToken((await params).token)
  const kiosk = (await searchParams).kiosk === '1'
  const link = token ? await resolveWalkInToken(createServiceClient(), token) : null
  if (!token || !link) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center bg-background px-4 text-center">
        <h1 className="text-[18px] font-semibold text-foreground">This check-in link is not active</h1>
        <p className="mt-2 text-[14px] text-muted">Please ask the reception desk to check you in.</p>
      </main>
    )
  }
  return (
    <main className="min-h-dvh bg-background px-4 py-8">
      <div className="mx-auto max-w-md space-y-6">
        <header className="space-y-1">
          {link.orgName && <p className="text-[12px] font-semibold uppercase tracking-wide text-subtle">{link.orgName}</p>}
          <h1 className="text-[24px] font-semibold leading-tight text-foreground">Welcome to {link.projectName}</h1>
          <p className="text-[14px] text-muted">Tell us who you are and a member of our team will be with you.</p>
        </header>
        <div className="rounded-2xl border border-default bg-surface surface-raised p-5"><WalkInForm token={token} interests={link.interests} kiosk={kiosk} /></div>
      </div>
    </main>
  )
}
