// components/layout/PageSkeleton.tsx — what a workspace or console page looks like before its data arrives. The shell
// (sidebar, header) is already on screen; this fills the content area at once, in the shape of the page that follows,
// so a sidebar click answers immediately and nothing jumps when the data lands. Built from components/ui tokens.
import { Skeleton } from '@/components/ui/skeleton'

export type SkeletonVariant = 'list' | 'cards' | 'detail' | 'form'

function Header({ actions = 1 }: { actions?: number }) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="flex gap-2">{Array.from({ length: actions }, (_, i) => <Skeleton key={i} className="h-10 w-28 rounded-lg" />)}</div>
    </div>
  )
}

function Rows({ n = 8 }: { n?: number }) {
  return (
    <div className="divide-y divide-border rounded-xl border border-border bg-surface">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-4 p-4">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3 w-2/3" /></div>
          <Skeleton className="hidden h-6 w-20 rounded-full sm:block" />
        </div>
      ))}
    </div>
  )
}

export function PageSkeleton({ variant = 'list', label = 'Loading' }: { variant?: SkeletonVariant; label?: string }) {
  return (
    <div role="status" aria-busy="true" className="space-y-5 px-4 pb-6 pt-4 md:px-6 md:pt-6">
      <span className="sr-only">{label}</span>
      <Header actions={variant === 'form' ? 1 : 2} />
      {variant === 'cards' && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
          <div className="grid gap-3 lg:grid-cols-2"><Skeleton className="h-64 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>
        </>
      )}
      {variant === 'list' && (<><div className="flex gap-2"><Skeleton className="h-10 w-64 max-w-full rounded-lg" /><Skeleton className="h-10 w-24 rounded-lg" /></div><Rows /></>)}
      {variant === 'detail' && (
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <div className="space-y-4"><Skeleton className="h-40 rounded-xl" /><Skeleton className="h-72 rounded-xl" /></div>
          <div className="space-y-4"><Skeleton className="h-32 rounded-xl" /><Skeleton className="h-48 rounded-xl" /></div>
        </div>
      )}
      {variant === 'form' && <div className="max-w-2xl space-y-4">{Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2"><Skeleton className="h-4 w-32" /><Skeleton className="h-10 rounded-lg" /></div>)}</div>}
    </div>
  )
}
