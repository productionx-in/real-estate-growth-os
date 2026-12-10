'use client'
// components/rio/RioSupportBubble.tsx — Rio's launcher: the round button in the corner that opens the assistant
// (components/support/SupportBubble.tsx owns the chat itself). It shows the live expression from the shared controller,
// so a wave, a celebration or a worried look appears right where people already look for help.
import * as React from 'react'
import { RioExpression } from '@/components/rio/RioExpression'
import { useRio } from '@/components/rio/RioProvider'

export const RioSupportBubble = React.forwardRef<HTMLButtonElement, { onOpen: () => void }>(function RioSupportBubble({ onOpen }, ref) {
  const rio = useRio()
  return (
    <button ref={ref} type="button" onClick={onOpen} aria-expanded={false} aria-haspopup="dialog" aria-label="Ask Rio, the RE by PX assistant"
      className="group relative grid size-14 place-items-center rounded-full bg-surface shadow-lg ring-1 ring-[var(--border)] transition-transform duration-200 hover:-translate-y-0.5 hover:scale-105 md:size-16">
      <RioExpression variant="head" expression={rio.expression} paused={rio.paused} className="size-[40px] object-contain md:size-[46px]" />
      <span className="absolute bottom-0.5 right-0.5 size-3.5 rounded-full border-2 border-[var(--surface)] bg-[var(--rio-cyan)]" aria-hidden="true" />
    </button>
  )
})
