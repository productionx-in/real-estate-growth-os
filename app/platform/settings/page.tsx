// app/platform/settings/page.tsx — one place for the admin pages that used to crowd the sidebar.
import type { Metadata } from 'next'
import Link from 'next/link'
import { getConsoleAccess, PLATFORM_AUDIT_READERS } from '@/lib/auth/platform'
import { settingsLinks } from '@/lib/platform/settings-hub'
import { Card } from '@/components/ui'
import { PageHeader } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'Settings' }

export default async function PlatformSettingsPage() {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const links = settingsLinks(access.role, PLATFORM_AUDIT_READERS.includes(access.role))
  const groups = [...new Set(links.map((l) => l.group))]
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Pricing, e-mail, connections and the people who run the Console." />
      {groups.length === 0 && <p className="text-[13px] text-muted">Nothing here for your role.</p>}
      {groups.map((g) => (
        <section key={g} aria-labelledby={`s-${g}`} className="space-y-2">
          <h2 id={`s-${g}`} className="text-[12px] font-semibold uppercase tracking-wide text-subtle">{g}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {links.filter((l) => l.group === g).map((l) => (
              <Link key={l.href} href={l.href} className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                <Card className="h-full p-4 transition-colors duration-150 group-hover:bg-surface-hover">
                  <p className="text-[14px] font-medium">{l.label}</p>
                  <p className="mt-0.5 text-[13px] text-muted">{l.hint}</p>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
