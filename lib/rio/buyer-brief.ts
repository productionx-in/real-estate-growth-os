// lib/rio/buyer-brief.ts — Rio's read of a buyer's WhatsApp messages: what they want (configuration, area, budget, when they
// can visit), a 30-second brief for the salesperson, and a reply DRAFT for the rep to review. Pure and free of the database
// and of any AI vendor, so the rules are testable; lib/rio/buyer-brief-ai.ts adds the model. Rio never sends anything: a draft
// only fills the reply box. It never invents a price, a discount or availability — only units the workspace actually has.
import { z } from 'zod'
import { shortInr } from '@/lib/matching/score'

export interface BuyerNeeds { configuration: string | null; location: string | null; budgetMax: number | null; visit: string | null }
export interface SuggestedUnit { label: string; project: string; price: number | null }
export interface BuyerBrief { needs: BuyerNeeds; brief: string; draft: string; ai: boolean }

const CAPS = { text: 1500, brief: 420, draft: 600, field: 60 }

/** Phone numbers and e-mail addresses never go to an AI provider: the model needs the wish, not the person. */
export function redactForModel(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/(?:\+?\d[\d\s-]{8,}\d)/g, '[number]')
    .slice(0, CAPS.text)
}

const WORDS_NOT_PLACES = new Set(['the', 'a', 'an', 'my', 'your', 'our', 'this', 'that', 'budget', 'range', 'case', 'time', 'general', 'touch', 'future', 'person', 'advance', 'total'])
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** Rules-only reading of the buyer's words: works with no AI configured, and is what the model's answer is checked against. */
export function extractNeeds(text: string): BuyerNeeds {
  const t = text.slice(0, CAPS.text)
  const cfg = t.match(/\b(\d(?:\.5)?)\s*-?\s*bhk\b/i) ?? t.match(/\b(\d(?:\.5)?)\s*-?\s*bed(?:room)?s?\b/i)
  const configuration = cfg ? `${cfg[1]} BHK` : /\b1\s*rk\b/i.test(t) ? '1 RK' : null

  let budgetMax: number | null = null
  const money = t.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|lakh|lakhs|lac|lacs|l)\b/i)
  if (money) {
    const n = Number(money[1]); const unit = money[2].toLowerCase()
    budgetMax = Math.round(n * (unit.startsWith('c') ? 1e7 : 1e5))
    if (!Number.isFinite(budgetMax) || budgetMax <= 0) budgetMax = null
  }

  // A place is a capitalised word (or two) after "in", "near", "at" or "around": "in Whitefield", "near Hitech City".
  let location: string | null = null
  for (const m of t.matchAll(/\b(?:in|near|at|around)\s+([A-Z][\p{L}]+(?:\s+[A-Z][\p{L}]+)?)/gu)) {
    const place = m[1].trim()
    if (!WORDS_NOT_PLACES.has(place.toLowerCase())) { location = place.slice(0, CAPS.field); break }
  }

  let visit: string | null = null
  const lower = t.toLowerCase()
  const day = DAYS.find((d) => new RegExp(`\\b${d}\\b`).test(lower))
  if (/this weekend|weekend/.test(lower)) visit = 'this weekend'
  else if (/\btomorrow\b/.test(lower)) visit = 'tomorrow'
  else if (/\btoday\b/.test(lower)) visit = 'today'
  else if (day) visit = day[0].toUpperCase() + day.slice(1)
  if (visit && !/\bvisit|see|come|site|view|tour\b/.test(lower)) visit = null // a day mentioned for something else is not a visit request

  return { configuration, location, budgetMax, visit }
}

export function needsPills(n: BuyerNeeds): string[] {
  return [n.configuration, n.location, n.budgetMax ? shortInr(n.budgetMax).replace('.0 ', ' ') : null, n.visit ? `${n.visit[0].toUpperCase()}${n.visit.slice(1)} visit` : null].filter((x): x is string => !!x)
}

const unitLine = (u: SuggestedUnit) => `${u.project ? `${u.project} ` : ''}${u.label}${u.price ? ` (${shortInr(u.price)})` : ''}`.trim()

/** The brief and the draft from facts alone. Used when no AI is configured and as the model's fallback. */
export function composeOffline(needs: BuyerNeeds, units: SuggestedUnit[]): { brief: string; draft: string } {
  const wants = [needs.configuration, needs.location ? `in ${needs.location}` : null, needs.budgetMax ? `around ${shortInr(needs.budgetMax)}` : null].filter(Boolean).join(' ')
  const parts = [wants ? `Wants ${wants}.` : 'The message does not state a clear requirement yet.']
  if (needs.visit) parts.push(`Asked to visit ${needs.visit}.`)
  parts.push(units.length ? `Matching available: ${units.slice(0, 2).map(unitLine).join('; ')}.` : 'No matching available unit found; ask what else would work.')
  if (needs.visit) parts.push('Offer a time and confirm.')
  else parts.push('Ask when they could visit.')

  const what = [needs.configuration, needs.location ? `in ${needs.location}` : null].filter(Boolean).join(' ')
  const draft = [
    `Hi! Happy to help${what ? ` with ${what} options` : ''}.`,
    units.length ? `We have ${units.slice(0, 2).map(unitLine).join(' and ')} available.` : '',
    needs.visit ? `I can arrange a site visit ${needs.visit}. What time suits you?` : 'Would you like to visit the site? Tell me which day suits you.',
  ].filter(Boolean).join(' ')
  return { brief: parts.join(' ').slice(0, CAPS.brief), draft: draft.slice(0, CAPS.draft) }
}

/** What the model may answer: short strings only. A draft that invents a figure not in the facts is refused (see grounded). */
export const ModelReply = z.object({
  configuration: z.string().max(CAPS.field).nullable(), location: z.string().max(CAPS.field).nullable(),
  budgetMax: z.number().positive().max(1e11).nullable(), visit: z.string().max(CAPS.field).nullable(),
  brief: z.string().min(1).max(CAPS.brief), draft: z.string().min(1).max(CAPS.draft),
})

/** A draft must not promise a price or a discount Rio was not given. Every ₹ figure in it must come from the matched units
 *  or the buyer's own budget; "discount"/"offer"/"free" promises are refused outright. */
export function grounded(draft: string, units: SuggestedUnit[], needs: BuyerNeeds): boolean {
  if (/\b(discount|offer|waive|waiver|free|guarantee|lowest price|best price)\b/i.test(draft)) return false
  const allowed = new Set<string>()
  for (const u of units) if (u.price) allowed.add(shortInr(u.price))
  if (needs.budgetMax) allowed.add(shortInr(needs.budgetMax))
  for (const m of draft.matchAll(/₹\s?\d[\d,.]*\s?(?:Cr|L)?/g)) {
    const norm = m[0].replace(/\s+/g, ' ').trim()
    if (![...allowed].some((a) => a.replace(/\s/g, '') === norm.replace(/\s/g, ''))) return false
  }
  return true
}
