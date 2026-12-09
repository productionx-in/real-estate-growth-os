-- 20260141_speed_org_indexes.sql
-- Speed (PR 3). Adds only the missing org-scoped indexes found by auditing every RLS table that has org_id: the lead,
-- visit and booking lists filter by status or assignee inside one organisation, and a handful of smaller tenant tables
-- had no org_id-leading index at all (so their RLS check and per-org reads scanned the table). Every statement is
-- IF NOT EXISTS, changes no data, no policy and no grant, and is safe to run twice. These tables are small today; for
-- a large production table, build the index CONCURRENTLY outside a transaction instead.
BEGIN;

-- Lead list and board: filter by stage or by owner, newest first (leads is a security_invoker view of leads_all).
CREATE INDEX IF NOT EXISTS idx_leads_all_org_status_created ON public.leads_all (org_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_all_org_assignee_created ON public.leads_all (org_id, assigned_to, created_at DESC);

-- Visits and bookings: status inside an organisation.
CREATE INDEX IF NOT EXISTS idx_site_visits_org_status_when ON public.site_visits (org_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_bookings_org_status_created ON public.bookings (org_id, status, created_at DESC);

-- Tenant tables with no org_id-leading index.
CREATE INDEX IF NOT EXISTS idx_campaign_recipients_org_status ON public.campaign_recipients (org_id, status);
CREATE INDEX IF NOT EXISTS idx_webhook_delivery_logs_org_created ON public.webhook_delivery_logs (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reward_claim_history_org ON public.reward_claim_history (org_id);
CREATE INDEX IF NOT EXISTS idx_project_addon_events_org_created ON public.project_addon_events (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_plot_map_reviews_org_created ON public.plot_map_reviews (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_plot_layout_links_org ON public.plot_layout_links (org_id);
CREATE INDEX IF NOT EXISTS idx_plot_map_staff_access_org ON public.plot_map_staff_access (org_id);
CREATE INDEX IF NOT EXISTS idx_plot_map_setup_assignments_org ON public.plot_map_setup_assignments (org_id);

COMMIT;
