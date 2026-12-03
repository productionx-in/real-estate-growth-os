// lib/site-content/schema.ts — what Console → Website content can edit, and the rules every save must pass.
//
// Text only: no HTML is ever rendered from this content (React escapes it), and links must be a site path ("/demo")
// or an https:// URL — javascript:, data: and anything else is refused. Sections can be shown or hidden. A save is
// refused while it contains a commercial claim that has not been verified (lib/marketing/claims.ts), or lists a lead
// source that needs the customer's own account as "ready to use".
//
// Pages: home, pricing, inventory (/inventory-management), tour (the intro) and global (header button, announcement
// bar, footer, expert WhatsApp, walkthrough link). Each page has a fixed list of sections (SECTIONS): the console can
// edit their words, items and links, and hide them, but not invent new kinds of section.
import { z } from 'zod'
import { BLOCKED_PHRASES } from '@/lib/marketing/claims'

export const PAGE_KEYS = ['home', 'pricing', 'inventory', 'tour', 'global'] as const
export type PageKey = (typeof PAGE_KEYS)[number]
export const isPageKey = (v: unknown): v is PageKey => typeof v === 'string' && (PAGE_KEYS as readonly string[]).includes(v)

/** Where each page lives on the website (for preview, revalidation and the console's "View live" link). */
export const PAGE_PATH: Record<PageKey, string> = { home: '/', pricing: '/pricing', inventory: '/inventory-management', tour: '/tour', global: '/' }
export const PAGE_LABEL: Record<PageKey, string> = { home: 'Home page', pricing: 'Pricing page', inventory: 'Inventory management', tour: 'Product tour', global: 'Header, footer & announcement' }
export const PAGE_HINT: Record<PageKey, string> = {
  home: 'Hero, problem, how it works, lead sources, product areas, roadmap headings, migration, plans band and FAQ.',
  pricing: 'Header, “Every plan includes”, the calculator heading, FAQ and the closing link. Plans and amounts stay in Console → Pricing.',
  inventory: 'The /inventory-management page: hero, definition, outcomes, how it works, detail sections and FAQ.',
  tour: 'The words above and below the product tour. The tour screens themselves are part of the product.',
  global: 'On every public page: the header button, an announcement bar, the footer text and links, and contact links.',
}

/** Search results show about this many characters; the console counts against these and warns above them. */
export const SEO_TITLE_MAX = 60
export const SEO_DESCRIPTION_MAX = 160
/** Hard limits a save cannot pass (the same bounds tests/website-content.test.mjs holds the code pages to). */
export const SEO_TITLE_HARD = 80
export const SEO_DESCRIPTION_HARD = 200

/** A site path (/demo, /pricing#faq, /demo?interest=x) or an https:// URL. Nothing else. */
export function isSafeHref(v: string): boolean {
  const s = v.trim()
  if (!s) return false
  if (/[\s<>"'`\\]/.test(s)) return false
  if (s.startsWith('/')) return !s.startsWith('//')
  if (s.startsWith('#')) return s.length > 1
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && Boolean(u.hostname) && !u.username && !u.password
  } catch { return false }
}

// Plain text: no markup characters that could be mistaken for HTML, no control characters.
const NO_MARKUP = /[<>]|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const text = (max: number) => z.string().max(max, `At most ${max} characters`).refine((s) => !NO_MARKUP.test(s), 'Plain text only — no < or > and no HTML').transform((s) => s.trim())
const href = z.string().trim().max(500).refine(isSafeHref, 'Links must be a site path (like /demo) or an https:// address')
const optionalHref = z.union([z.literal(''), href])

export const Item = z.object({ title: text(160), body: text(1200).default(''), href: optionalHref.default(''), label: text(60).default('') })
export const Cta = z.object({ label: text(40), href })
export type ItemT = z.infer<typeof Item>
export type CtaT = z.infer<typeof Cta>

export const Section = z.object({
  visible: z.boolean().default(true),
  eyebrow: text(80).default(''),
  headline: text(160).default(''),
  /** Words after the headline shown in the brand colour (the hero's "Actually Uses."). */
  highlight: text(60).default(''),
  subheadline: text(400).default(''),
  body: text(2000).default(''),
  items: z.array(Item).max(30).default([]),
  cta: Cta.nullable().default(null),
  cta2: Cta.nullable().default(null),
})
export type SectionT = z.infer<typeof Section>

export const Seo = z.object({ title: text(SEO_TITLE_HARD).pipe(z.string().min(10, 'At least 10 characters')), description: text(SEO_DESCRIPTION_HARD).pipe(z.string().min(50, 'At least 50 characters')) })

/** Which sections each page has, in page order, and what each field means there (labels for the console). */
export interface FieldSpec { label: string; hint?: string }
export interface SectionSpec {
  key: string; label: string; hint?: string; canHide: boolean
  fields: Partial<Record<'eyebrow' | 'headline' | 'highlight' | 'subheadline' | 'body' | 'cta' | 'cta2', FieldSpec>>
  items?: { label: string; title: string; body?: string; href?: string; label2?: string; min?: number; max: number }
}
const S = (s: SectionSpec) => s
export const SECTIONS: Record<Exclude<PageKey, 'global'>, SectionSpec[]> = {
  home: [
    S({ key: 'hero', label: 'Hero', canHide: false, fields: { eyebrow: { label: 'Badge' }, headline: { label: 'Headline' }, highlight: { label: 'Highlighted words', hint: 'Shown after the headline in the brand colour.' }, subheadline: { label: 'Subheadline' }, cta: { label: 'Main button' }, cta2: { label: 'Second button' } }, items: { label: 'Ticks under the buttons', title: 'Text', min: 0, max: 5 } }),
    S({ key: 'sources', label: 'Lead sources — ready to use', canHide: true, fields: { headline: { label: 'Heading' } }, items: { label: 'Sources that work without third-party approval', title: 'Source', max: 12 } }),
    S({ key: 'sourcesSetup', label: 'Lead sources — need the customer’s account', canHide: true, fields: { subheadline: { label: 'Intro line' }, body: { label: 'Small print' } }, items: { label: 'Sources that need the customer’s own account or portal access', title: 'Source', max: 12 } }),
    S({ key: 'problem', label: 'The problem', canHide: true, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline' }, subheadline: { label: 'Intro' } }, items: { label: 'Problems', title: 'Title', body: 'Text', max: 6 } }),
    S({ key: 'howItWorks', label: 'How it works', canHide: true, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline' } }, items: { label: 'Steps', title: 'Step', body: 'Text', max: 6 } }),
    S({ key: 'modules', label: 'Product areas', hint: 'The cards linking to each product page come from the site map.', canHide: true, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline' } }, items: { label: 'Highlights', title: 'Title', body: 'Text', max: 9 } }),
    S({ key: 'roadmap', label: 'Roadmap', hint: 'The stages and what is live or planned come from the product roadmap, so they cannot overstate what exists.', canHide: true, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline' }, subheadline: { label: 'Intro' } } }),
    S({ key: 'audiences', label: 'Who it is for', canHide: true, fields: {}, items: { label: 'Audience cards', title: 'Title', body: 'Text', href: 'Link', label2: 'Link text', max: 3 } }),
    S({ key: 'migration', label: 'Migration', canHide: true, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline' }, body: { label: 'Text' }, cta: { label: 'Link' } }, items: { label: 'Points', title: 'Title', body: 'Text', max: 5 } }),
    S({ key: 'finalCta', label: 'Plans band', canHide: true, fields: { headline: { label: 'Headline' }, body: { label: 'Text' }, cta: { label: 'Main button' }, cta2: { label: 'Second button' } } }),
    S({ key: 'faq', label: 'FAQ', canHide: true, fields: { headline: { label: 'Heading' } }, items: { label: 'Questions', title: 'Question', body: 'Answer', max: 15 } }),
  ],
  pricing: [
    S({ key: 'header', label: 'Header', canHide: false, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline' }, subheadline: { label: 'Intro' } } }),
    S({ key: 'included', label: 'Every plan includes', canHide: true, fields: { headline: { label: 'Heading' } }, items: { label: 'Badges', title: 'Title', body: 'Text', max: 8 } }),
    S({ key: 'roi', label: 'Cost-of-slow-response calculator', canHide: true, fields: { headline: { label: 'Heading' }, subheadline: { label: 'Intro' } } }),
    S({ key: 'faq', label: 'Pricing FAQ', canHide: true, fields: { headline: { label: 'Heading' } }, items: { label: 'Questions', title: 'Question', body: 'Answer', max: 15 } }),
    S({ key: 'finalCta', label: 'Closing link', canHide: true, fields: { body: { label: 'Lead-in text' }, cta: { label: 'Link' } } }),
  ],
  inventory: [
    S({ key: 'hero', label: 'Hero', canHide: false, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline (H1)' }, body: { label: 'Intro' }, cta: { label: 'Button' } } }),
    S({ key: 'definition', label: 'Definition', canHide: true, fields: { headline: { label: 'Question' }, body: { label: 'Answer' } } }),
    S({ key: 'outcomes', label: 'Outcomes', canHide: true, fields: {}, items: { label: 'Outcomes', title: 'Title', body: 'Text', max: 6 } }),
    S({ key: 'workflow', label: 'How it works', canHide: true, fields: { headline: { label: 'Heading' }, subheadline: { label: 'Intro' } }, items: { label: 'Steps', title: 'Step', body: 'Text', max: 10 } }),
    S({ key: 'details', label: 'Detail sections', hint: 'Separate paragraphs with a blank line.', canHide: true, fields: {}, items: { label: 'Sections', title: 'Heading', body: 'Paragraphs', max: 6 } }),
    S({ key: 'faq', label: 'FAQ', canHide: true, fields: {}, items: { label: 'Questions', title: 'Question', body: 'Answer', max: 15 } }),
  ],
  tour: [
    S({ key: 'intro', label: 'Intro', canHide: false, fields: { eyebrow: { label: 'Eyebrow' }, headline: { label: 'Headline' }, subheadline: { label: 'Intro' } } }),
    S({ key: 'closing', label: 'Closing card', canHide: true, fields: { headline: { label: 'Heading' }, body: { label: 'Text' }, cta: { label: 'Main button' }, cta2: { label: 'Second button' } } }),
  ],
}

const sectionsFor = (page: Exclude<PageKey, 'global'>) => z.object(Object.fromEntries(SECTIONS[page].map((s) => [s.key, Section])) as Record<string, typeof Section>)
const SectionPage = (page: Exclude<PageKey, 'global'>) => z.object({ seo: Seo, sections: sectionsFor(page) })

export const GlobalContent = z.object({
  announcement: z.object({ visible: z.boolean().default(false), text: text(160).default(''), cta: Cta.nullable().default(null) }),
  headerCta: Cta,
  footer: z.object({ blurb: text(400), links: z.array(z.object({ label: text(60), href })).max(10).default([]) }),
  /** Overrides NEXT_PUBLIC_EXPERT_WHATSAPP when set (digits with country code). */
  expertWhatsapp: z.string().trim().max(20).refine((v) => v === '' || /^\+?\d[\d\s-]{9,18}$/.test(v), 'A WhatsApp number with country code, e.g. 919876543210').default(''),
  /** Overrides NEXT_PUBLIC_WALKTHROUGH_URL when set (https only). */
  walkthroughUrl: z.union([z.literal(''), z.string().trim().max(500).refine((v) => /^https:\/\//i.test(v) && isSafeHref(v), 'An https:// booking link')]).default(''),
})

export const PAGE_SCHEMA = {
  home: SectionPage('home'), pricing: SectionPage('pricing'), inventory: SectionPage('inventory'), tour: SectionPage('tour'), global: GlobalContent,
} as const
export type SectionPageContent = { seo: z.infer<typeof Seo>; sections: Record<string, SectionT> }
export type GlobalContentT = z.infer<typeof GlobalContent>
export type PageContent<K extends PageKey> = K extends 'global' ? GlobalContentT : SectionPageContent

// ── Rules beyond the shape ─────────────────────────────────────────────────────────────────────
/** Every piece of text in the content (for claim checks). */
export function allText(v: unknown): string[] {
  if (typeof v === 'string') return [v]
  if (Array.isArray(v)) return v.flatMap(allText)
  if (v && typeof v === 'object') return Object.values(v).flatMap(allText)
  return []
}

/** Lead sources that need the customer's own account or portal access — never "ready to use" (website-claims). */
export const SOURCE_NEEDS_SETUP = /meta|facebook|instagram|google|whatsapp|99acres|magicbricks|housing\.com|portal/i

export interface Problem { path: string; message: string }
export function contentProblems(page: PageKey, content: unknown): Problem[] {
  const out: Problem[] = []
  for (const t of allText(content)) {
    for (const re of BLOCKED_PHRASES) if (re.test(t)) out.push({ path: '', message: `“${t.slice(0, 60)}${t.length > 60 ? '…' : ''}” makes a claim that has not been verified yet (${re.source}). Remove it, or verify the claim first.` })
  }
  if (page === 'home') {
    const ready = (content as SectionPageContent | null)?.sections?.sources?.items ?? []
    ready.forEach((s, i) => { if (SOURCE_NEEDS_SETUP.test(s.title)) out.push({ path: `sections.sources.items.${i}.title`, message: `“${s.title}” needs the customer’s own account or portal access — list it under “need the customer’s account”.` }) })
  }
  return out
}

export type Validated<K extends PageKey> = { ok: true; content: PageContent<K> } | { ok: false; problems: Problem[] }
/** Shape (Zod) plus the content rules. What the API saves and what the website trusts. */
export function validateContent<K extends PageKey>(page: K, input: unknown): Validated<K> {
  const parsed = (PAGE_SCHEMA[page] as z.ZodTypeAny).safeParse(input)
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })) }
  const problems = contentProblems(page, parsed.data)
  if (problems.length) return { ok: false, problems }
  return { ok: true, content: parsed.data as PageContent<K> }
}

/** Section keys whose shown/hidden state differs (for the audit log). */
export function toggledSections(before: unknown, after: unknown): { key: string; visible: boolean }[] {
  const a = (before as SectionPageContent | null)?.sections ?? {}, b = (after as SectionPageContent | null)?.sections ?? {}
  const out = Object.keys(b).filter((k) => a[k] && a[k].visible !== b[k].visible).map((k) => ({ key: k, visible: b[k].visible }))
  const ga = (before as GlobalContentT | null)?.announcement, gb = (after as GlobalContentT | null)?.announcement
  if (ga && gb && ga.visible !== gb.visible) out.push({ key: 'announcement', visible: gb.visible })
  return out
}

/** Paragraphs of a body (blank-line separated). */
export const paragraphs = (body: string) => body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
