// components/brand/platforms.ts — the platforms RE connects to, as data: a recognisable mark for each, and a mapper from the
// words used around the product (lead source ids, integration names, marketing labels) to the platform.
// Meta, Google and WhatsApp use the simple-icons glyph paths (CC0 data; the marks themselves remain their owners'
// trademarks, used only to name the platform a lead came from or connects to). The three Indian portals publish no
// downloadable mark we may redistribute, so they get an initials tile in a neutral tint until their official asset is supplied.
export type PlatformId = 'meta' | 'google' | 'whatsapp' | '99acres' | 'magicbricks' | 'housing' | 'website' | 'referral' | 'walk_in' | 'csv' | 'webhook'

export interface Platform {
  id: PlatformId
  name: string
  /** Brand colour for the glyph (fixed: a brand mark must not change with the theme). */
  colour: string
  /** simple-icons path on a 24×24 box, when there is one. */
  path?: string
  /** Initials tile for platforms without a redistributable mark. */
  initials?: string
}

const META = 'M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z'
const GOOGLE = 'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z'
const WHATSAPP = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z'

export const PLATFORMS: Record<PlatformId, Platform> = {
  meta: { id: 'meta', name: 'Meta', colour: '#0866FF', path: META },
  google: { id: 'google', name: 'Google', colour: '#4285F4', path: GOOGLE },
  whatsapp: { id: 'whatsapp', name: 'WhatsApp', colour: '#25D366', path: WHATSAPP },
  '99acres': { id: '99acres', name: '99acres', colour: '#0F4C81', initials: '99' },
  magicbricks: { id: 'magicbricks', name: 'MagicBricks', colour: '#C8202F', initials: 'MB' },
  housing: { id: 'housing', name: 'Housing.com', colour: '#6A3FD1', initials: 'H' },
  website: { id: 'website', name: 'Website', colour: '#4F46E5' },
  referral: { id: 'referral', name: 'Referral', colour: '#0E9F6E' },
  walk_in: { id: 'walk_in', name: 'Walk-in', colour: '#D97706' },
  csv: { id: 'csv', name: 'CSV import', colour: '#64748B' },
  webhook: { id: 'webhook', name: 'Webhooks & API', colour: '#64748B' },
}

/** The platform a lead source id, integration name or marketing label refers to, or null. Order matters: WhatsApp before Meta. */
export function platformOf(text: string | null | undefined): Platform | null {
  const t = (text ?? '').toLowerCase()
  if (!t) return null
  if (t.includes('whatsapp')) return PLATFORMS.whatsapp
  if (t.includes('meta') || t.includes('facebook') || t.includes('instagram')) return PLATFORMS.meta
  if (t.includes('google')) return PLATFORMS.google
  if (t.includes('99acres') || t === '99') return PLATFORMS['99acres']
  if (t.includes('magicbricks') || t.includes('magic bricks')) return PLATFORMS.magicbricks
  if (t.includes('housing')) return PLATFORMS.housing
  if (t.includes('website')) return PLATFORMS.website
  if (t.includes('referral')) return PLATFORMS.referral
  if (t.includes('walk')) return PLATFORMS.walk_in
  if (t.includes('csv')) return PLATFORMS.csv
  if (t.includes('webhook') || t.includes('api')) return PLATFORMS.webhook
  return null
}
