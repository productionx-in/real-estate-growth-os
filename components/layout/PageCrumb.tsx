'use client'
// components/layout/PageCrumb.tsx — a detail page names itself in the header breadcrumb ("Leads › Kiran Basa").
// Render <PageCrumb label={lead.name} /> anywhere on the page; the header (components/layout/Header.tsx) shows it
// after the section crumb while the page is open.
import { useEffect } from 'react'

export const PAGE_CRUMB_EVENT = 're:page-crumb'

export function PageCrumb({ label }: { label: string }) {
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(PAGE_CRUMB_EVENT, { detail: label }))
    return () => { window.dispatchEvent(new CustomEvent(PAGE_CRUMB_EVENT, { detail: null })) }
  }, [label])
  return null
}
