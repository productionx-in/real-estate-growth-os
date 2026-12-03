// lib/site-content/load.ts — what a public page shows: the published version from Console → Website content, or the
// built-in copy (defaults.ts) when nothing is published, the database can't be read, or the stored content no longer
// passes the rules. Cached per page (tag `site-content:<page>`); publishing revalidates the tag and the page path.
// In preview (Next.js draft mode, switched on only by a staff member through /api/platform/site-content/preview)
// the page's draft is shown instead, uncached.
import { unstable_cache } from 'next/cache'
import { draftMode } from 'next/headers'
import { createServiceClient } from '@/lib/supabase/server'
import { defaultContent } from './defaults'
import { validateContent, type PageContent, type PageKey } from './schema'

export const siteContentTag = (page: PageKey) => `site-content:${page}`

async function read(page: PageKey, status: 'published' | 'draft'): Promise<unknown | null> {
  try {
    const db = createServiceClient()
    const { data, error } = await db.from('site_content_versions' as never).select('content').eq('page_key', page).eq('status', status).maybeSingle()
    if (error || !data) return null
    return (data as { content: unknown }).content
  } catch { return null }
}

/** The stored content if it is still valid, else the built-in copy. */
export function resolveContent<K extends PageKey>(page: K, stored: unknown | null): PageContent<K> {
  if (stored == null) return defaultContent(page)
  const v = validateContent(page, stored)
  return v.ok ? v.content : defaultContent(page)
}

const published = (page: PageKey) => unstable_cache(() => read(page, 'published'), ['site-content', page], { tags: ['site-content', siteContentTag(page)], revalidate: 300 })()

async function previewing(): Promise<boolean> {
  try { return (await draftMode()).isEnabled } catch { return false }
}

export async function siteContent<K extends PageKey>(page: K): Promise<PageContent<K>> {
  if (await previewing()) {
    const draft = await read(page, 'draft')
    if (draft != null) return resolveContent(page, draft)
  }
  return resolveContent(page, await published(page))
}
