// components/dashboard/HomePulse.tsx — the top of Home: one indigo momentum banner (today), the team right now
// (avatars with an on-duty dot) and the week at a glance (visits and follow-ups per day, overdue in red).
import Link from 'next/link'
import { UserAvatar } from '@/components/ui/user-avatar'
import { cn } from '@/lib/utils/cn'
import type { HomePulse as Pulse } from '@/lib/dal/home-pulse'

export function HomePulse({ pulse, orgSlug, mine }: { pulse: Pulse; orgSlug: string; mine: boolean }) {
  return (
    <div className="mb-5 grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <section aria-label="Today’s momentum" className="rounded-[20px] bg-[#1E1B4B] p-5 text-[#fff] shadow-[var(--shadow-lg)]">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-[#C7D2FE]">Today{mine ? ' · you' : ''}</p>
        <p className="mt-1 text-[26px] font-bold leading-tight tracking-tight">
          {pulse.answeredPct === null ? 'No new leads yet today' : `${pulse.answeredPct}% answered in 5 min`}
        </p>
        <p className="mt-1 text-[14px] text-[#E0E7FF]">{pulse.newToday} new lead{pulse.newToday === 1 ? '' : 's'} · {pulse.visitsToday} site visit{pulse.visitsToday === 1 ? '' : 's'} today</p>
        <div className="mt-4 grid grid-cols-7 gap-1.5" aria-label="This week">
          {pulse.week.map((d) => (
            <Link key={d.date} href={`/${orgSlug}/calendar?view=day&date=${d.date}`}
              className={cn('flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] transition-colors hover:bg-[#ffffff1a]', d.today && 'bg-[#ffffff26] ring-1 ring-[#ffffff59]')}>
              <span className="font-medium text-[#E0E7FF]">{d.label}</span>
              <span className="flex h-2 items-center gap-0.5" aria-hidden>
                {d.visits > 0 && <span className="size-1.5 rounded-full bg-[#38BDF8]" />}
                {d.followUps - d.overdue > 0 && <span className="size-1.5 rounded-full bg-[#34D399]" />}
                {d.overdue > 0 && <span className="size-1.5 rounded-full bg-[#FB7185]" />}
              </span>
              <span className="sr-only">{d.visits} visits, {d.followUps} follow-ups, {d.overdue} overdue</span>
            </Link>
          ))}
        </div>
        <p className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#C7D2FE]"><span>● <span className="text-[#38BDF8]">visits</span></span><span>● <span className="text-[#34D399]">follow-ups</span></span><span>● <span className="text-[#FB7185]">overdue</span></span></p>
      </section>
      {pulse.team && pulse.team.length > 0 && (
        <section aria-label="Team right now" className="surface-raised rounded-[20px] border border-default bg-surface p-5">
          <div className="flex items-center justify-between"><p className="text-[13px] font-semibold">Team right now</p><Link href={`/${orgSlug}/team`} className="text-[12px] font-medium text-brand hover:underline">Team</Link></div>
          <ul className="mt-3 flex flex-wrap gap-3">
            {pulse.team.map((m) => (
              <li key={m.profileId} className="flex w-[72px] flex-col items-center gap-1 text-center" title={`${m.name} · ${m.onDuty ? 'on duty' : 'off duty'} · ${m.open} open leads`}>
                <span className="relative">
                  <UserAvatar name={m.name} src={m.avatarUrl} size={44} />
                  <span aria-hidden className={cn('absolute bottom-0 right-0 size-3 rounded-full ring-2 ring-[var(--surface)]', m.onDuty ? 'bg-success' : 'bg-[var(--border-strong)]')} />
                </span>
                <span className="w-full truncate text-[12px] font-medium">{m.name.split(' ')[0]}</span>
                <span className="text-[11px] text-muted">{m.open} open</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
