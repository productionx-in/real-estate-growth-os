-- 20260151_satellite_alignment.sql
-- Phase C: four-corner satellite alignment. A plot layout is pinned to the ground by its four corners (the drawing's
-- top-left NW, top-right NE, bottom-right SE, bottom-left SW) so a skewed or perspective site lines up, not only a
-- rotated one. This replaces the three-corner `geo_corners` (20260118): existing pins are converted below (the fourth
-- corner completes the parallelogram, which is exactly where the old affine placement drew it).
--   * satellite_corners  JSONB, NULL = not pinned: {"nw":{"lat":..,"lng":..},"ne":..,"se":..,"sw":..}
--   * satellite_opacity  NUMERIC, 0.10–1.00, default 0.85 (how strongly the plots sit over the imagery)
-- `geo_corners` is kept, unread, for one release so the deploy window never queries a missing column; a later migration
-- drops it. plot_layouts already has RLS and server-only writes, so no new grants are needed.
BEGIN;

CREATE OR REPLACE FUNCTION public.is_valid_satellite_corners(j jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT j IS NULL OR (
    jsonb_typeof(j) = 'object'
    AND j ?& ARRAY['nw', 'ne', 'se', 'sw']
    AND (SELECT count(*) FROM jsonb_object_keys(j)) = 4
    AND octet_length(j::text) <= 600
    AND (SELECT bool_and(
           CASE WHEN jsonb_typeof(j -> k) = 'object' AND jsonb_typeof(j -> k -> 'lat') = 'number' AND jsonb_typeof(j -> k -> 'lng') = 'number'
                THEN (j -> k ->> 'lat')::numeric BETWEEN -90 AND 90 AND (j -> k ->> 'lng')::numeric BETWEEN -180 AND 180
                ELSE false END)
         FROM unnest(ARRAY['nw', 'ne', 'se', 'sw']) AS k)
  )
$$;

ALTER TABLE public.plot_layouts ADD COLUMN IF NOT EXISTS satellite_corners JSONB;
ALTER TABLE public.plot_layouts ADD COLUMN IF NOT EXISTS satellite_opacity NUMERIC(3, 2) NOT NULL DEFAULT 0.85;

DO $$ BEGIN
  ALTER TABLE public.plot_layouts ADD CONSTRAINT plot_layouts_satellite_corners_shape CHECK (public.is_valid_satellite_corners(satellite_corners));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.plot_layouts ADD CONSTRAINT plot_layouts_satellite_opacity_range CHECK (satellite_opacity BETWEEN 0.10 AND 1.00);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Convert the old three-corner pins (tl, tr, bl as [lat, lng]); se = tr + bl - tl. Only rows whose result is valid.
WITH old AS (
  SELECT id,
         (geo_corners -> 'tl' ->> 0)::numeric AS tl_lat, (geo_corners -> 'tl' ->> 1)::numeric AS tl_lng,
         (geo_corners -> 'tr' ->> 0)::numeric AS tr_lat, (geo_corners -> 'tr' ->> 1)::numeric AS tr_lng,
         (geo_corners -> 'bl' ->> 0)::numeric AS bl_lat, (geo_corners -> 'bl' ->> 1)::numeric AS bl_lng
    FROM public.plot_layouts
   WHERE geo_corners IS NOT NULL AND satellite_corners IS NULL
     AND jsonb_typeof(geo_corners -> 'tl') = 'array' AND jsonb_typeof(geo_corners -> 'tr') = 'array' AND jsonb_typeof(geo_corners -> 'bl') = 'array'
     AND jsonb_array_length(geo_corners -> 'tl') = 2 AND jsonb_array_length(geo_corners -> 'tr') = 2 AND jsonb_array_length(geo_corners -> 'bl') = 2
     AND jsonb_typeof(geo_corners -> 'tl' -> 0) = 'number' AND jsonb_typeof(geo_corners -> 'tl' -> 1) = 'number'
     AND jsonb_typeof(geo_corners -> 'tr' -> 0) = 'number' AND jsonb_typeof(geo_corners -> 'tr' -> 1) = 'number'
     AND jsonb_typeof(geo_corners -> 'bl' -> 0) = 'number' AND jsonb_typeof(geo_corners -> 'bl' -> 1) = 'number'
), built AS (
  SELECT id, jsonb_build_object(
    'nw', jsonb_build_object('lat', tl_lat, 'lng', tl_lng),
    'ne', jsonb_build_object('lat', tr_lat, 'lng', tr_lng),
    'se', jsonb_build_object('lat', round(tr_lat + bl_lat - tl_lat, 7), 'lng', round(tr_lng + bl_lng - tl_lng, 7)),
    'sw', jsonb_build_object('lat', bl_lat, 'lng', bl_lng)) AS corners
    FROM old
)
UPDATE public.plot_layouts p SET satellite_corners = b.corners
  FROM built b WHERE p.id = b.id AND public.is_valid_satellite_corners(b.corners);

COMMENT ON COLUMN public.plot_layouts.geo_corners IS 'DEPRECATED (20260151): replaced by satellite_corners. Unread; dropped in a later migration.';
COMMIT;
