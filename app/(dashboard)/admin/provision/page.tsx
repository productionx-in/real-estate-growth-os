// app/(dashboard)/admin/provision/page.tsx — moved into the console (app/platform/provision); old links still work.
import { redirect } from 'next/navigation'

export default async function LegacyProvisionPage({ searchParams }: { searchParams: Promise<{ prospect?: string }> }) {
  const prospect = (await searchParams).prospect
  redirect(`/platform/provision${prospect && /^[0-9a-f-]{36}$/i.test(prospect) ? `?prospect=${prospect}` : ''}`)
}
