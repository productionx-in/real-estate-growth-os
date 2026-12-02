-- 20260118_plot_map_geo.sql
-- The plot layout over satellite imagery: three corners of the drawing (top-left, top-right, bottom-left) pinned to
-- latitude/longitude. The map is placed by an affine fit of those corners, so a rotated or skewed site lines up.
-- Set by owners, admins and managers on the plot-map page; shown to buyers on the shared map.
BEGIN;
ALTER TABLE public.plot_layouts ADD COLUMN IF NOT EXISTS geo_corners JSONB;
DO $$ BEGIN
  ALTER TABLE public.plot_layouts ADD CONSTRAINT plot_layouts_geo_corners_shape CHECK (
    geo_corners IS NULL OR (jsonb_typeof(geo_corners) = 'object' AND geo_corners ?& ARRAY['tl', 'tr', 'bl']
      AND jsonb_typeof(geo_corners -> 'tl') = 'array' AND jsonb_typeof(geo_corners -> 'tr') = 'array' AND jsonb_typeof(geo_corners -> 'bl') = 'array'
      AND octet_length(geo_corners::text) <= 400));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMIT;
