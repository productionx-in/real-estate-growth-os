'use client'
// components/layout/BottomNav.tsx
// Phone tab bar: the four places a salesperson goes most, one thumb-tap away, plus "More" for the full menu.
// Hidden from md up, where the sidebar is always visible.
import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu, Plus } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { NAV_ICONS, NAV_TOGGLE_EVENT } from '@/components/layout/Sidebar'
import { navGroups, tabLinks, isActiveLink, canCreateLead, isFrontline, TAB_LABELS, type OrgType } from '@/lib/navigation/nav'
import type { MemberRole } from '@/types/database'

export function BottomNav({ orgSlug, role, orgType, disabledModules }: { orgSlug: string; role: MemberRole; orgType: OrgType; disabledModules: string[] }) {
  const pathname = usePathname() || ''
  const tabs = tabLinks(navGroups(orgSlug, role, orgType, disabledModules), role)
  // People who sell get a raised + Lead in the middle of the bar (no floating button to collide with Rio).
  const quickLead = isFrontline(role) && canCreateLead(role)
  const item = 'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors'
  return (
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-20 glass border-t border-default md:hidden">
      <ul className="flex" style={{ height: 'var(--bottom-nav-height)' }}>
        {tabs.map((t, idx) => {
          const Icon = NAV_ICONS[t.key]
          const active = isActiveLink(t, pathname)
          return (
            <React.Fragment key={t.key}>
            {quickLead && idx === 2 && (
              <li className="flex flex-1 items-start justify-center">
                <Link href={`/${orgSlug}/leads/new`} aria-label="Add a lead" className="btn-primary -mt-4 grid size-12 place-items-center rounded-full bg-brand text-brand-foreground shadow-lg ring-4 ring-[var(--surface)] hover:bg-brand-hover">
                  <Plus aria-hidden className="size-6" />
                </Link>
              </li>
            )}
            <li className="flex flex-1">
              <Link href={t.href} aria-label={t.label} aria-current={active ? 'page' : undefined} className={cn(item, active ? 'text-brand' : 'text-muted')}>
                <span className={cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors', active && 'nav-pop bg-brand-light')}>
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="max-w-full truncate px-1">{TAB_LABELS[t.key] ?? t.label}</span>
              </Link>
            </li>
            </React.Fragment>
          )
        })}
        <li className="flex flex-1">
          <button type="button" onClick={() => window.dispatchEvent(new Event(NAV_TOGGLE_EVENT))} aria-controls="app-sidebar" className={cn(item, 'text-muted')}>
            <span className="flex h-7 w-12 items-center justify-center"><Menu aria-hidden className="size-5" /></span>
            More
          </button>
        </li>
      </ul>
    </nav>
  )
}
