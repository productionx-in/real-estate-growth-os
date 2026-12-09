-- 20260135_project_lifecycle.sql — projects: change category without stranding units, clean references on delete,
-- and the "project update" e-mail.
--
--   * project_change_category(): one transaction. 'convert' moves every unit of the project to the new category;
--     'mixed' makes the project Mixed use and leaves units as they are. Owners/admins/managers only (the API checks
--     first); service_role only; audited.
--   * Deleting a project removes its id from teams.project_ids and routing_rules.match_project_ids (arrays have no
--     foreign key). leads.project_id is already ON DELETE SET NULL.
--   * customer_email_log accepts 'project_update' (created, completed, deleted, delete blocked).
BEGIN;

CREATE OR REPLACE FUNCTION public.project_change_category(p_project UUID, p_org UUID, p_category public.project_category,
                                                         p_mode TEXT, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_proj RECORD; v_units INT := 0; v_final public.project_category;
BEGIN
  IF p_mode NOT IN ('convert', 'mixed') THEN RAISE EXCEPTION 'project category: unknown mode' USING ERRCODE = 'check_violation'; END IF;
  SELECT id, name, category INTO v_proj FROM public.projects WHERE id = p_project AND org_id = p_org FOR UPDATE;
  IF v_proj.id IS NULL THEN RAISE EXCEPTION 'project category: project not found' USING ERRCODE = 'no_data_found'; END IF;

  v_final := CASE WHEN p_mode = 'mixed' THEN 'mixed_use'::public.project_category ELSE p_category END;
  IF p_mode = 'convert' AND p_category <> 'mixed_use' THEN
    -- Mixed use for a moment so the unit checks accept each converted unit, then the final category.
    UPDATE public.projects SET category = 'mixed_use', updated_at = now() WHERE id = p_project;
    UPDATE public.inventory_items SET category = p_category, updated_at = now()
     WHERE project_id = p_project AND org_id = p_org AND category <> p_category;
    GET DIAGNOSTICS v_units = ROW_COUNT;
  END IF;
  UPDATE public.projects SET category = v_final, updated_at = now() WHERE id = p_project;

  INSERT INTO public.org_audit_logs (org_id, actor_kind, actor_profile_id, action, target_type, target_id, metadata)
  VALUES (p_org, 'member', p_actor, 'project.category_changed', 'project', p_project::text,
          jsonb_build_object('name', v_proj.name, 'from', v_proj.category, 'to', v_final, 'mode', p_mode, 'units_converted', v_units));
  RETURN jsonb_build_object('category', v_final, 'units_converted', v_units);
END;
$$;
REVOKE ALL ON FUNCTION public.project_change_category(UUID, UUID, public.project_category, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.project_change_category(UUID, UUID, public.project_category, TEXT, UUID) TO service_role;

-- Arrays of project ids have no foreign key: drop a deleted project from them.
CREATE OR REPLACE FUNCTION public.project_forget_references()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.teams SET project_ids = array_remove(project_ids, OLD.id) WHERE org_id = OLD.org_id AND OLD.id = ANY (project_ids);
  UPDATE public.routing_rules SET match_project_ids = array_remove(match_project_ids, OLD.id)
   WHERE org_id = OLD.org_id AND OLD.id = ANY (match_project_ids);
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.project_forget_references() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.project_forget_references() TO service_role;
DROP TRIGGER IF EXISTS trg_project_forget_references ON public.projects;
CREATE TRIGGER trg_project_forget_references AFTER DELETE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.project_forget_references();

ALTER TABLE public.customer_email_log DROP CONSTRAINT IF EXISTS customer_email_log_kind_check;
ALTER TABLE public.customer_email_log ADD CONSTRAINT customer_email_log_kind_check
  CHECK (kind IN ('welcome', 'trial_ending', 'trial_ended', 'invoice_issued', 'payment_received', 'payment_failed', 'workspace_state',
                  'plan_active', 'member_joined', 'daily_member', 'daily_manager', 'weekly_manager',
                  'plot_map_activated', 'plot_map_action_needed', 'plot_map_published', 'plot_map_delayed',
                  'trial_extended', 'support_reply', 'support_update', 'member_added', 'modules_changed', 'support_staff',
                  'executive_brief', 'project_update'));

COMMIT;
