// app/page.tsx — Public front page, rendered statically and refreshed when its copy is published. It never reads the session: signed-in visitors see
// "Open workspace" in the header instead of "Sign in" (components/marketing/OpenWorkspaceLink.tsx).
import { PlatformLabel } from '@/components/brand/PlatformIcon'
import type { Metadata } from 'next'
import Link from 'next/link'
import {
  ArrowRight, BellRing, Building2, CalendarClock, Check, ClipboardList, Inbox, Lock, MessageCircleWarning,
  Handshake, Repeat, ShieldCheck, Shuffle, Smartphone, Sparkles, UserCheck, Users,
} from 'lucide-react'
import { pagesIn } from '@/lib/marketing/site-pages'
import { MarketingShell } from '@/components/marketing/MarketingShell'
import { LeadFlowPreview } from '@/components/marketing/LeadFlowPreview'
import { RoadmapTrack } from '@/components/marketing/visual/RoadmapTrack'
import { ROADMAP, STATUS_LABEL } from '@/lib/marketing/roadmap'
import { siteContent } from '@/lib/site-content/load'
import { SiteLink } from '@/components/marketing/SiteLink'
import { SourcesFlow } from '@/components/marketing/motion/SourcesFlow'
import { BeforeAfterCard } from '@/components/marketing/motion/BeforeAfterCard'
import { RioShowcase } from '@/components/marketing/motion/RioShowcase'
import { InventoryCostBento } from '@/components/marketing/motion/InventoryCostBento'
import { StepsRail } from '@/components/marketing/motion/StepsRail'
import { ImportFlow } from '@/components/marketing/motion/ImportFlow'
import { PartnerReceipt } from '@/components/marketing/motion/PartnerReceipt'
import { FieldSalesPreview } from '@/components/marketing/FieldSalesPreview'
import { ComparisonTable } from '@/components/marketing/ComparisonTable'
import { HeroBeforeAfter } from '@/components/marketing/HeroBeforeAfter'
import { HomeTour } from '@/components/marketing/HomeTour'
import { HomeDock } from '@/components/marketing/HomeDock'
import { JsonLd, faqJsonLd, howToJsonLd, serviceJsonLd } from '@/components/marketing/JsonLd'

// Copy comes from Console → Website content (lib/site-content), with the approved built-in copy as the fallback;
// refreshed when a new version is published, and at least every 5 minutes.
export const revalidate = 300

export async function generateMetadata(): Promise<Metadata> {
  const { seo } = await siteContent('home')
  return { title: { absolute: seo.title }, description: seo.description, alternates: { canonical: '/' } }
}

// Icons follow the order of the items edited in the console.
const LEAK_ICONS = [Inbox, MessageCircleWarning, CalendarClock]
const STEP_ICONS = [Inbox, Shuffle, BellRing, ClipboardList]
const FEATURE_ICONS = [Shuffle, Users, Repeat, UserCheck, Building2, ShieldCheck]
const icon = <T,>(list: T[], i: number) => list[i % list.length]

export default async function HomePage() {
  const { sections: c } = await siteContent('home')
  const { hero, sources, sourcesSetup, problem, howItWorks, modules, roadmap, audiences, migration, finalCta, faq } = c

  return (
    <MarketingShell>
      <JsonLd data={[serviceJsonLd(), ...(howItWorks.visible ? [howToJsonLd(howItWorks.items.map((i) => ({ name: i.title, text: i.body })))] : []), ...(faq.visible && faq.items.length ? [faqJsonLd(faq.items.map((f) => ({ q: f.title, a: f.body })))] : [])]} />
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="hero-mist absolute inset-0" />
        <div className="relative mx-auto max-w-6xl px-4 sm:px-6 pt-14 pb-12 md:pt-20 md:pb-14 grid gap-12 md:grid-cols-[1.1fr_1fr] items-center">
          <div>
            {hero.eyebrow && (
              <p className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--brand)] bg-[var(--brand-light)] border border-brand/20 rounded-full px-3 py-1">
                {hero.eyebrow}
              </p>
            )}
            <h1 className="mt-5 text-[36px] sm:text-[48px] leading-[1.05] font-extrabold tracking-tight">
              {hero.headline}{hero.highlight && <> <span className="text-[var(--brand)]">{hero.highlight}</span></>}
            </h1>
            {hero.subheadline && <p className="mt-5 text-[17px] leading-relaxed text-[var(--foreground-muted)] max-w-xl">{hero.subheadline}</p>}
            <div className="mt-8 flex flex-col sm:flex-row gap-3">
              {hero.cta && (
                <SiteLink href={hero.cta.href} className="inline-flex items-center justify-center gap-2 px-5 py-3 text-[15px] font-semibold text-white bg-[var(--brand)] hover:bg-[var(--brand-hover)] rounded-xl shadow-sm transition-colors">
                  {hero.cta.label} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </SiteLink>
              )}
              {hero.cta2 && (
                <SiteLink href={hero.cta2.href} className="inline-flex items-center justify-center px-5 py-3 text-[15px] font-semibold text-[var(--foreground)] bg-white border border-[var(--border-strong)] hover:bg-[var(--surface-hover)] rounded-xl transition-colors">
                  {hero.cta2.label}
                </SiteLink>
              )}
            </div>
            {hero.items.length > 0 && (
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-[var(--foreground-muted)]">
                {hero.items.map((t) => (
                  <li key={t.title} className="inline-flex items-center gap-1.5"><Check className="w-4 h-4 text-success" aria-hidden="true" />{t.title}</li>
                ))}
              </ul>
            )}
          </div>
          <LeadFlowPreview />
        </div>
        <div className="relative mx-auto max-w-6xl px-4 pb-16 sm:px-6 md:pb-24"><HeroBeforeAfter /></div>
      </section>

      {/* Sources: ready to use, and those that need the customer's own account (SOURCES / SOURCES_WITH_SETUP) */}
      {(sources.visible || sourcesSetup.visible) && (
        <section aria-labelledby="sources-heading" className="border-y border-[var(--border)] bg-[var(--background)]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8">
            <h2 id="sources-heading" className="text-center text-[13px] font-semibold uppercase tracking-wider text-[var(--foreground-subtle)]">
              {sources.headline}
            </h2>
            <div className="mt-6"><SourcesFlow /></div>
            {sources.visible && (
              <ul className="mt-5 flex flex-wrap justify-center gap-2.5" aria-label="Ready to use">
                {sources.items.map((s) => (
                  <li key={s.title} className="pl-2 pr-3.5 py-1.5 text-[13px] font-medium bg-white border border-[var(--border)] rounded-full text-[var(--foreground)]"><PlatformLabel text={s.title} size={22} /></li>
                ))}
              </ul>
            )}
            {sourcesSetup.visible && (
              <>
                {sourcesSetup.subheadline && <p className="mt-5 text-center text-[13px] text-[var(--foreground-muted)]">{sourcesSetup.subheadline}</p>}
                <ul className="mt-3 flex flex-wrap justify-center gap-2.5" aria-label="Connect with your own account">
                  {sourcesSetup.items.map((s) => (
                    <li key={s.title} className="pl-2 pr-3.5 py-1.5 text-[13px] font-medium bg-[var(--surface-muted)] border border-dashed border-[var(--border-strong)] rounded-full text-[var(--foreground)]"><PlatformLabel text={s.title} size={22} /></li>
                  ))}
                </ul>
                {sourcesSetup.body && <p className="mt-3 text-center text-[12px] text-[var(--foreground-subtle)]">{sourcesSetup.body}</p>}
              </>
            )}
          </div>
        </section>
      )}

      {/* Problem */}
      {problem.visible && (
        <section aria-labelledby="leaks-heading" className="mx-auto max-w-6xl px-4 sm:px-6 py-20">
          <div className="max-w-2xl">
            {problem.eyebrow && <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--brand)]">{problem.eyebrow}</p>}
            <h2 id="leaks-heading" className="mt-2 text-[30px] sm:text-[36px] font-bold tracking-tight leading-tight">{problem.headline}</h2>
            {problem.subheadline && <p className="mt-4 text-[16px] text-[var(--foreground-muted)] leading-relaxed">{problem.subheadline}</p>}
          </div>
          <div className="mt-10"><BeforeAfterCard /></div>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {problem.items.map((l, i) => {
              const Icon = icon(LEAK_ICONS, i)
              return (
                <li key={l.title} className="flex gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-danger-bg text-danger"><Icon className="h-4 w-4" aria-hidden="true" /></span>
                  <div><h3 className="text-[15px] font-semibold">{l.title}</h3><p className="mt-1 text-[13px] leading-relaxed text-[var(--foreground-muted)]">{l.body}</p></div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {/* How it works */}
      {howItWorks.visible && (
        <section id="how-it-works" aria-labelledby="how-heading" className="band-ink scroll-mt-16 text-[#fff]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-20">
            {howItWorks.eyebrow && <p className="text-[13px] font-semibold uppercase tracking-wider text-[#a5b4fc]">{howItWorks.eyebrow}</p>}
            <h2 id="how-heading" className="mt-2 text-[30px] sm:text-[36px] font-bold tracking-tight">{howItWorks.headline}</h2>
            <StepsRail />
            <ol className="mt-8 grid gap-6 md:grid-cols-4">
              {howItWorks.items.map((s, i) => {
                const Icon = icon(STEP_ICONS, i)
                return (
                  <li key={s.title} className="ceramic-dark lift p-6">
                    <div className="flex items-center gap-3">
                      <span className="w-9 h-9 rounded-xl bg-[rgb(99_102_241/0.2)] text-[#c7d2fe] flex items-center justify-center"><Icon className="w-5 h-5" aria-hidden="true" /></span>
                      <span className="text-[12px] font-mono text-[#94a3b8]">Step {i + 1}</span>
                    </div>
                    <h3 className="mt-4 text-[18px] font-semibold">{s.title}</h3>
                    <p className="mt-2 text-[14px] text-[#cbd5e1] leading-relaxed">{s.body}</p>
                  </li>
                )
              })}
            </ol>
          </div>
        </section>
      )}

      {/* Product tour: Rio, inventory, partners and the phone as one app window. Illustrations use sample data. */}
      <section id="tour" aria-labelledby="tour-heading" className="mx-auto max-w-6xl scroll-mt-20 px-4 sm:px-6 py-20">
        <div className="max-w-2xl">
          <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--brand)]">Take the tour</p>
          <h2 id="tour-heading" className="mt-2 text-[30px] sm:text-[36px] font-bold tracking-tight leading-tight">See RE working, without leaving this page</h2>
          <p className="mt-3 text-[15px] text-[var(--foreground-muted)]">Pick an area. Everything inside is a sample you can click.</p>
        </div>
        <div className="mt-8">
          <HomeTour tabs={[
            { id: 'rio', label: 'Rio assistant', icon: <Sparkles />, eyebrow: 'Rio assistant', title: 'Your team sells. Rio handles the typing.', body: 'Rio reads a buyer message, pulls out what the buyer wants and drafts the reply and the rep brief.', node: <RioShowcase /> },
            { id: 'inventory', label: 'Inventory and cost sheets', icon: <Building2 />, eyebrow: 'Inventory and cost sheets', title: 'Every unit and its price, at a glance', body: 'Apartments or villa plots: open, on hold or booked, with a cost sheet one tap away.', href: { label: 'Inventory management', to: '/inventory-management' }, node: <InventoryCostBento /> },
            { id: 'partners', label: 'Channel partners', icon: <Handshake />, eyebrow: 'Channel partners', title: 'Share a link. See when the buyer opens it.', body: 'Partners share project links with buyers and get a timestamped receipt. Buyers need no login.', href: { label: 'Channel partner management', to: '/channel-partner-management' }, node: <PartnerReceipt /> },
            { id: 'phone', label: 'On the phone', icon: <Smartphone />, eyebrow: 'On the phone', title: 'Your entire sales day on one phone', body: 'From the first call of the morning to the plot link sent after a site visit.', node: <div className="ceramic p-5 sm:p-8"><FieldSalesPreview /></div> },
          ]} />
        </div>
      </section>

      <section id="compare" aria-labelledby="compare-heading" className="mx-auto max-w-6xl scroll-mt-20 px-4 sm:px-6 pb-20">
        <div className="max-w-2xl">
          <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--brand)]">RE and a general-purpose CRM</p>
          <h2 id="compare-heading" className="mt-2 text-[30px] sm:text-[36px] font-bold tracking-tight leading-tight">Built for selling property, not adapted to it</h2>
          <p className="mt-3 text-[15px] text-[var(--foreground-muted)]">A general-purpose CRM can be bent to fit. Here is where RE already does the job.</p>
        </div>
        <div className="mt-8"><ComparisonTable /></div>
      </section>

      {/* Product areas */}
      {modules.visible && (
        <section id="features" aria-labelledby="features-heading" className="mx-auto max-w-6xl px-4 sm:px-6 py-20 scroll-mt-16">
          <div className="max-w-2xl">
            {modules.eyebrow && <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--brand)]">{modules.eyebrow}</p>}
            <h2 id="features-heading" className="mt-2 text-[30px] sm:text-[36px] font-bold tracking-tight leading-tight">{modules.headline}</h2>
          </div>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {pagesIn('product').filter((p) => p.path !== '/features').map((p) => (
              <li key={p.path}>
                <Link href={p.path} className="ceramic lift group block h-full p-6">
                  <h3 className="text-[17px] font-semibold group-hover:text-[var(--brand)]">{p.label}</h3>
                  <p className="mt-1.5 text-[14px] text-[var(--foreground-muted)] leading-relaxed">{p.blurb}</p>
                </Link>
              </li>
            ))}
            <li>
              <Link href="/features" className="flex h-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] p-6 text-[15px] font-semibold text-[var(--brand)] hover:bg-[var(--surface-hover)]">
                See every capability <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </li>
          </ul>
          <div className="mt-14 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {modules.items.map((f, i) => {
              const Icon = icon(FEATURE_ICONS, i)
              return (
                <div key={f.title}>
                  <span className="w-10 h-10 rounded-xl bg-[var(--brand-light)] text-[var(--brand)] flex items-center justify-center"><Icon className="w-5 h-5" aria-hidden="true" /></span>
                  <h3 className="mt-4 text-[16px] font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-[14px] text-[var(--foreground-muted)] leading-relaxed">{f.body}</p>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Roadmap: headings from the console; stages and statuses from lib/marketing/roadmap.ts */}
      {roadmap.visible && (
        <section id="roadmap" aria-labelledby="roadmap-heading" className="mx-auto max-w-6xl px-4 sm:px-6 pb-20 scroll-mt-16">
          <div className="max-w-2xl">
            {roadmap.eyebrow && <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--brand)]">{roadmap.eyebrow}</p>}
            <h2 id="roadmap-heading" className="mt-2 text-[30px] sm:text-[36px] font-bold tracking-tight leading-tight">{roadmap.headline}</h2>
            {roadmap.subheadline && <p className="mt-3 text-[16px] text-[var(--foreground-muted)] leading-relaxed">{roadmap.subheadline}</p>}
          </div>
          <RoadmapTrack stages={ROADMAP} labels={STATUS_LABEL} />
        </section>
      )}

      {/* Audiences */}
      {audiences.visible && audiences.items.length > 0 && (
        <section aria-labelledby="audiences-heading" className="mx-auto max-w-6xl px-4 sm:px-6 pb-20">
          <h2 id="audiences-heading" className="sr-only">Who RE is for</h2>
          <div className="grid gap-5 md:grid-cols-2">
            {audiences.items.map((x) => (
              <SiteLink key={x.title} href={x.href || '/demo'} prefetch={(x.href || '/demo') === '/demo' ? false : undefined} className="ceramic lift group p-8">
                <Building2 className="w-7 h-7 text-[var(--brand)]" aria-hidden="true" />
                <h3 className="mt-4 text-[22px] font-bold tracking-tight">{x.title}</h3>
                <p className="mt-2 text-[15px] text-[var(--foreground-muted)] leading-relaxed">{x.body}</p>
                {x.label && <p className="mt-5 inline-flex items-center gap-2 text-[15px] font-semibold text-[var(--brand)]">{x.label} <ArrowRight className="w-4 h-4" aria-hidden="true" /></p>}
              </SiteLink>
            ))}
          </div>
        </section>
      )}

      {/* Moving to RE */}
      {migration.visible && (
        <section id="migration" aria-labelledby="migration-heading" className="bg-[var(--background)] border-y border-[var(--border)] scroll-mt-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-20 grid gap-10 md:grid-cols-2 items-center">
            <div>
              {migration.eyebrow && <p className="text-[13px] font-semibold uppercase tracking-wider text-[var(--brand)]">{migration.eyebrow}</p>}
              <h2 id="migration-heading" className="mt-2 text-[30px] font-bold tracking-tight leading-tight">{migration.headline}</h2>
              {migration.body && <p className="mt-4 text-[16px] text-[var(--foreground-muted)] leading-relaxed">{migration.body}</p>}
              {migration.cta && (
                <SiteLink href={migration.cta.href} className="mt-6 inline-flex items-center gap-2 text-[15px] font-semibold text-[var(--brand)] hover:underline">
                  {migration.cta.label} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </SiteLink>
              )}
            </div>
            <div>
            <ImportFlow />
            <ul className="space-y-4">
              {migration.items.map((m) => (
                <li key={m.title} className="ceramic flex gap-3 p-5">
                  <Check className="w-5 h-5 mt-0.5 text-success flex-shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-[15px] font-semibold">{m.title}</p>
                    <p className="mt-1 text-[14px] text-[var(--foreground-muted)]">{m.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            </div>
          </div>
        </section>
      )}

      {/* Plans */}
      {finalCta.visible && (
        <section id="plans" aria-labelledby="price-heading" className="mx-auto max-w-6xl scroll-mt-20 px-4 sm:px-6 py-20">
          <div className="rounded-3xl band-ink text-[#fff] p-8 md:p-12 grid gap-8 md:grid-cols-[1.3fr_1fr] items-center">
            <div>
              <h2 id="price-heading" className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight">{finalCta.headline}</h2>
              {finalCta.body && <p className="mt-3 text-[16px] text-[#c7d2fe] leading-relaxed">{finalCta.body}</p>}
            </div>
            <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row gap-3 md:justify-self-end">
              {finalCta.cta && (
                <SiteLink href={finalCta.cta.href} className="inline-flex items-center justify-center px-5 py-3 text-[15px] font-semibold text-[var(--brand)] bg-[#fff] hover:bg-brand-light rounded-xl transition-colors">
                  {finalCta.cta.label}
                </SiteLink>
              )}
              {finalCta.cta2 && (
                <SiteLink href={finalCta.cta2.href} className="inline-flex items-center justify-center px-5 py-3 text-[15px] font-semibold text-white border border-white/40 hover:bg-white/10 rounded-xl transition-colors">
                  {finalCta.cta2.label}
                </SiteLink>
              )}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      <section id="faq" aria-labelledby="faq-heading" className="mx-auto max-w-3xl scroll-mt-20 px-4 sm:px-6 pb-28">
        {faq.visible && (
          <>
            <h2 id="faq-heading" className="text-[28px] font-bold tracking-tight text-center">{faq.headline}</h2>
            <div className="mt-8 space-y-3">
              {faq.items.map((f) => (
                <details key={f.title} className="ceramic group px-5 py-4 transition-shadow open:[box-shadow:0_0_0_1px_rgb(79_70_229/0.15),0_18px_40px_-12px_rgb(11_17_32/0.12)]">
                  <summary className="flex items-center justify-between cursor-pointer list-none text-[16px] font-semibold">
                    {f.title}
                    <span className="ml-4 text-[var(--foreground-subtle)] group-open:rotate-45 transition-transform text-[20px] leading-none" aria-hidden="true">+</span>
                  </summary>
                  <p className="mt-2 text-[15px] text-[var(--foreground-muted)] leading-relaxed">{f.body}</p>
                </details>
              ))}
            </div>
          </>
        )}
        <p className="mt-10 text-center text-[14px] text-[var(--foreground-muted)] inline-flex w-full justify-center items-center gap-2">
          <Lock className="w-4 h-4" aria-hidden="true" /> Already a customer? <Link href="/login" prefetch={false} className="font-semibold text-[var(--brand)] hover:underline">Sign in</Link>
        </p>
      </section>
      <HomeDock items={[{ id: 'tour', label: 'Tour' }, { id: 'compare', label: 'Compare' }, { id: 'features', label: 'Features' }, { id: 'plans', label: 'Plans' }, { id: 'faq', label: 'FAQ' }]} />
    </MarketingShell>
  )
}
