// components/marketing/visual/icons.ts — picks a lucide icon for a roadmap item, outcome or workflow step from its
// wording, so pages can show an icon tile without every content row carrying an icon field. Falls back to Sparkles.
import { ArrowRightLeft, BarChart3, Building2, CalendarCheck, Calculator, ClipboardCheck, FileText, Globe, Link2, Lock, Mail, Map, MessageCircle, Megaphone, PhoneCall, Plug, Rocket, Shuffle, Sparkles, Users, Wallet, Webhook, Zap, type LucideIcon } from 'lucide-react'

const RULES: [RegExp, LucideIcon][] = [
  [/e-?mail/i, Mail],
  [/whatsapp|otp|brief/i, MessageCircle],
  [/webhook|api|push/i, Webhook],
  [/website|form|walk-?in|csv|import|migrat/i, Globe],
  [/rout|rotation|fair|escalat/i, Shuffle],
  [/call|callback/i, PhoneCall],
  [/cost sheet|plc/i, Calculator],
  [/payment|milestone|ad spend|rupee/i, Wallet],
  [/demand letter|buyer portal|document/i, FileText],
  [/partner|registers? buyers|link/i, Link2],
  [/map/i, Map],
  [/inventory|unit|tower|plot|flat|stock|portfolio/i, Building2],
  [/hold|token|block/i, Lock],
  [/visit|schedul/i, CalendarCheck],
  [/booking/i, ClipboardCheck],
  [/report|performance|funnel|analytic|absorption|review/i, BarChart3],
  [/launch|project|set up|setup/i, Rocket],
  [/campaign|lead|answered|source|enquir/i, Zap],
  [/team|sales|control|salesperson/i, Users],
  [/marketing|ads?\b/i, Megaphone],
  [/connect|account/i, Plug],
  [/move|transition/i, ArrowRightLeft],
]

export function iconFor(text: string): LucideIcon {
  for (const [re, Icon] of RULES) if (re.test(text)) return Icon
  return Sparkles
}
