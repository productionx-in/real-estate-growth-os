// The pages behind Console → Settings, with who may open each. Used by the hub page and the sidebar badge/visibility.
import { can, type StaffRole } from '@/lib/platform/portal'

export interface SettingsLink { href: string; label: string; hint: string; group: 'Customers & billing' | 'Communication' | 'Platform' }

export function settingsLinks(role: StaffRole, auditReader: boolean): SettingsLink[] {
  const l: SettingsLink[] = []
  if (can(role, 'pricingView')) l.push({ href: '/platform/pricing', label: 'Pricing', hint: 'Plans, prices and discounts', group: 'Customers & billing' })
  if (can(role, 'addons')) l.push({ href: '/platform/addons', label: 'Add-ons', hint: 'Add-on requests and availability', group: 'Customers & billing' })
  if (can(role, 'demo')) l.push({ href: '/platform/demo', label: 'Demo access', hint: 'Demo workspaces and who can enter', group: 'Customers & billing' })
  if (can(role, 'email')) l.push({ href: '/platform/email', label: 'E-mail', hint: 'Sending status and delivery problems', group: 'Communication' })
  if (can(role, 'integrations')) l.push({ href: '/platform/integrations', label: 'Integrations', hint: 'Payment, WhatsApp and sign-in connections', group: 'Communication' })
  if (can(role, 'people')) l.push({ href: '/platform/people', label: 'People', hint: 'Everyone with an RE account', group: 'Platform' })
  if (can(role, 'staff')) l.push({ href: '/platform/staff', label: 'Staff', hint: 'Console team and roles', group: 'Platform' })
  if (can(role, 'staff')) l.push({ href: '/platform/assistant', label: 'Rio insights', hint: 'What people ask Rio', group: 'Platform' })
  if (auditReader) l.push({ href: '/platform/audit', label: 'Audit log', hint: 'Every staff action, in plain words', group: 'Platform' })
  return l
}
