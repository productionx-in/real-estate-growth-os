// components/layout/PageShell.tsx
// Consistent page wrapper: optional back link, title, description and actions, then the content.
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { HelpHint } from '@/components/ui/help-hint'
import { splitSubtitle } from '@/lib/utils/subtitle'

interface PageShellProps {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  /** Where "back" goes (e.g. a lead → the lead list). Shown above the title. */
  back?: { href: string; label: string }
  children: React.ReactNode
}

export function PageShell({ title, description, actions, back, children }: PageShellProps) {
  const sub = typeof description === 'string' ? splitSubtitle(description) : null
  return (
    <div className="flex flex-col h-full">
      <div className="px-4 pb-1 pt-4 md:px-6 md:pt-6">
        {back && (
          <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[12px] font-medium text-muted transition-colors hover:text-foreground">
            <ArrowLeft aria-hidden className="size-3.5" /> {back.label}
          </Link>
        )}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <h1 className="text-[20px] font-bold leading-tight tracking-[-0.02em] text-foreground md:text-[24px]">{title}</h1>
            {description && (
              <div className="mt-1 flex items-start gap-1 text-[13px] text-muted">
                <span className="min-w-0">{sub ? sub.subtitle : description}</span>
                {sub?.help && <HelpHint>{sub.help}</HelpHint>}
              </div>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 sm:ml-4">{actions}</div>}
        </div>
      </div>
      <div className="flex-1 p-4 md:p-6">{children}</div>
    </div>
  )
}
