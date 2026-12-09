// Shown at once on navigation while this page's data loads (shell stays put).
import { PageSkeleton } from '@/components/layout/PageSkeleton'

export default function Loading() {
  return <PageSkeleton variant="list" label="Loading website content" />
}
