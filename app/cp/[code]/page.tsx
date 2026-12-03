// app/cp/[code]/page.tsx — /cp/CODE is an alias of a channel partner's registration link (/b/CODE).
import { redirect } from 'next/navigation'
import { cleanPartnerCode } from '@/lib/dal/spatial'

export default async function PartnerCodeAlias({ params }: { params: Promise<{ code: string }> }) {
  const code = cleanPartnerCode((await params).code)
  redirect(code ? `/b/${code}` : '/b/invalid')
}
