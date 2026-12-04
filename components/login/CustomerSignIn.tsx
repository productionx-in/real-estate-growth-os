'use client'
// components/login/CustomerSignIn.tsx — wires the RE sign-in page (ReLoginPage) to Supabase password sign-in. After
// sign-in the person goes to the requested page (only same-site paths, safeRedirectPath) or their workspace picker,
// with the building animation while it loads.
import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import ReLoginPage from '@/components/login/ReLoginPage'
import { createClient } from '@/lib/supabase/client'
import { signInErrorMessage } from '@/lib/auth/sign-in-message'
import { safeRedirectPath } from '@/lib/auth/safe-redirect'
import { FullscreenLoader } from '@/components/ui/fullscreen-loader'
import { checkPortal } from '@/lib/auth/portal-client'

export function CustomerSignIn({ notice }: { notice?: React.ReactNode }) {
  const router = useRouter()
  const params = useSearchParams()
  const [entering, setEntering] = useState(false)
  if (entering) return <FullscreenLoader label="Opening your workspace…" />
  return (
    <ReLoginPage
      notice={notice}
      forgotPasswordHref="/login?mode=forgot"
      demoHref="/demo"
      homeHref="/"
      onPasswordSignIn={async (email, password) => {
        let error: { message: string } | null
        try { ({ error } = await createClient().auth.signInWithPassword({ email, password })) } catch (e) { error = { message: (e as Error).message } }
        if (error) throw new Error(signInErrorMessage(error.message))
        await checkPortal('client')
        setEntering(true)
        router.push(safeRedirectPath(params.get('redirectTo'), '/select-org'))
        router.refresh()
      }}
    />
  )
}
