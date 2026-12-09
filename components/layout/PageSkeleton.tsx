// components/layout/PageSkeleton.tsx — what a workspace or console page shows before its data arrives. The shell
// (sidebar, header) is already on screen, so a click answers at once; the RE building animation fills the content area
// (grey placeholder shapes made every screen look the same and lost RE's identity). One component, so every route's
// loading.tsx changes together. `variant` is kept so callers don't change.
import { ShellLoader } from '@/components/brand/ShellLoader'

export type SkeletonVariant = 'list' | 'cards' | 'detail' | 'form'

export function PageSkeleton({ label = 'Loading' }: { variant?: SkeletonVariant; label?: string }) {
  return <ShellLoader label={`${label}…`} />
}
