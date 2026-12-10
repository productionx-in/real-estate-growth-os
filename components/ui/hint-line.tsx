'use client'
// components/ui/hint-line.tsx — a one-line explanation with the rest behind a "?" (see lib/utils/subtitle.ts).
// For helper text inside panels and forms; page headers do the same through PageHeader.
import { HelpHint } from './help-hint'
import { splitSubtitle } from '@/lib/utils/subtitle'
import { cn } from '@/lib/utils/cn'

export function HintLine({ children, className }: { children: string; className?: string }) {
  const { subtitle, help } = splitSubtitle(children)
  return (
    <p className={cn('flex items-start gap-1', className)}>
      <span className="min-w-0">{subtitle}</span>
      {help && <HelpHint label="More about this">{help}</HelpHint>}
    </p>
  )
}
