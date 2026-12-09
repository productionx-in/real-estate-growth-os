// lib/dal/project-lifecycle.ts — the moments in a project's life the workspace's owners and admins hear about
// (created, completed, deleted, delete refused: in-app + e-mail, deduped, never breaking the action), changing a
// project's category without stranding its units (migration 20260135), and marking a project Completed.
import { createServiceClient } from '@/lib/supabase/server'
import { announce } from '@/lib/notifications/announce'
import type { ProjectCategory } from '@/types/database'

export type ProjectEvent = 'created' | 'completed' | 'deleted' | 'delete_blocked'

const TITLES: Record<ProjectEvent, (n: string) => string> = {
  created: (n) => `New project: ${n}`,
  completed: (n) => `${n} is marked Completed`,
  deleted: (n) => `${n} was deleted`,
  delete_blocked: (n) => `${n} could not be deleted`,
}

/** Tell owners and admins (bell + push + e-mail). Fail-safe: errors are logged inside announce(). */
export async function projectAlert(i: { orgId: string; projectId: string; projectName: string; event: ProjectEvent; who: string; detail?: string }): Promise<void> {
  const minute = new Date().toISOString().slice(0, 16)
  const path = (slug: string) => (i.event === 'deleted' ? `/${slug}/projects` : `/${slug}/projects/${i.projectId}`)
  const body = i.event === 'delete_blocked'
    ? `${i.who} tried to delete it; it still has ${i.detail ?? 'live business'}. Mark it Completed to keep its history.`
    : `By ${i.who}.`
  await announce({
    orgId: i.orgId, to: 'admins',
    key: `project_${i.event}:${i.projectId}:${i.event === 'delete_blocked' ? minute : 'once'}`,
    notification: { type: 'account', title: TITLES[i.event](i.projectName), body, path },
    email: { kind: 'project_update', args: (orgName, slug) => ({ orgName, projectName: i.projectName, event: i.event, who: i.who, detail: i.detail, urlPath: path(slug) }) },
  })
}

/** Units in this project whose category differs from `category`, by category (for the migration prompt). */
export async function unitsOutsideCategory(orgId: string, projectId: string, category: ProjectCategory): Promise<Record<string, number>> {
  if (category === 'mixed_use') return {}
  const { data } = await createServiceClient().from('inventory_items').select('category').eq('org_id', orgId).eq('project_id', projectId).neq('category', category)
  const out: Record<string, number> = {}
  for (const r of data ?? []) out[r.category] = (out[r.category] ?? 0) + 1
  return out
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rpc = { rpc: (f: string, a: Record<string, unknown>) => any }

/** 'convert': every unit takes the new category; 'mixed': the project becomes Mixed use and units stay as they are. */
export async function changeProjectCategory(orgId: string, projectId: string, category: ProjectCategory, mode: 'convert' | 'mixed', actorProfileId: string):
  Promise<{ category: ProjectCategory; units_converted: number } | { error: string; status: number }> {
  const { data, error } = await (createServiceClient() as unknown as Rpc).rpc('project_change_category', { p_project: projectId, p_org: orgId, p_category: category, p_mode: mode, p_actor: actorProfileId })
  if (error) return /not found/.test(error.message) ? { error: 'Project not found', status: 404 } : { error: 'Could not change the category.', status: 500 }
  return data
}

/** Mark Completed (keeps units, bookings and history). Returns false if it already was. */
export async function markProjectCompleted(orgId: string, projectId: string): Promise<boolean> {
  const { data } = await createServiceClient().from('projects').update({ status: 'completed', updated_at: new Date().toISOString() })
    .eq('id', projectId).eq('org_id', orgId).neq('status', 'completed').select('id')
  return (data?.length ?? 0) > 0
}
