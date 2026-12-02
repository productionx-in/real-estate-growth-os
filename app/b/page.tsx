// app/b/page.tsx — /b?cp=CODE opens a partner's registration link (/b/CODE).
import { redirect } from 'next/navigation'
import { cleanPartnerCode } from '@/lib/dal/spatial'

export default async function PartnerQueryAlias({ searchParams }: { searchParams: Promise<{ cp?: string | string[] }> }) {
  const raw = (await searchParams).cp
  const code = cleanPartnerCode(Array.isArray(raw) ? raw[0] : raw)
  redirect(code ? `/b/${code}` : '/b/invalid')
}
