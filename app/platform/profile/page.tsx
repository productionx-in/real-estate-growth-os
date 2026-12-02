// app/platform/profile/page.tsx — an RE staff member's own photo, name and phone (any console role). Account-level
// endpoints only (/api/profile/photo, /api/account/profile): the signed-in person's own profile row, nothing else.
import type { Metadata } from 'next'
import { getConsoleAccess } from '@/lib/auth/platform'
import { createServiceClient } from '@/lib/supabase/server'
import { ROLE_LABEL, type StaffRole } from '@/lib/platform/portal'
import { ProfileForm } from '@/components/settings/ProfileForm'
import { ProfilePhoto } from '@/components/settings/ProfilePhoto'
import { RioOpacityPicker } from '@/components/settings/RioOpacityPicker'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui'
import { PageHeader } from '@/components/platform/ConsoleUI'

export const metadata: Metadata = { title: 'My profile' }
export const dynamic = 'force-dynamic'

export default async function StaffProfilePage() {
  const access = await getConsoleAccess()
  if (access.state !== 'ok') return null
  const { data: p } = await createServiceClient().from('profiles').select('full_name, phone, avatar_url').eq('auth_user_id', access.userId).maybeSingle()
  const name = p?.full_name ?? ''
  const section = (title: string, children: React.ReactNode) => (
    <Card className="rounded-2xl"><CardHeader className="px-5 pt-5"><CardTitle className="text-[15px]">{title}</CardTitle></CardHeader><CardContent className="p-5 pt-3">{children}</CardContent></Card>
  )
  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="My profile" description="Your photo and name as your colleagues and customers see them in support conversations." />
      {section('Photo', <ProfilePhoto name={name} initialUrl={p?.avatar_url ?? null} />)}
      {section('Name and phone', <ProfileForm initial={{ fullName: name, phone: p?.phone ?? '' }} email={access.email ?? ''} roleLabel={ROLE_LABEL[access.role as StaffRole] ?? access.role} avatarUrl={p?.avatar_url ?? null} />)}
      {section('Rio, the help bubble', <RioOpacityPicker />)}
    </div>
  )
}
