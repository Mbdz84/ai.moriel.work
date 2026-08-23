-- ============================================================
-- 021  |  Per-source CRM JSON push
-- Let a source POST its captured job to a custom JSON endpoint in the
-- shape the CRM ingest API expects (POST api.moriel.work/api/ingest/job),
-- authenticated with a lead-source API key (ls_live_...).
--
--   extra_json_url    (already exists, 017) -- where to POST
--   extra_json_key    -- Bearer token sent as `Authorization: Bearer <key>`
--   extra_json_format -- 'crm'  -> map to the ingest job shape
--                        'raw'  -> legacy shape ({businessId, jobId, ...data})
--
-- Existing rows are backfilled to 'raw' so any current webhook keeps its
-- old payload; new sources default to 'crm' in the UI.
-- Run in Supabase: SQL Editor -> paste -> Run
-- ============================================================

-- Lead-source API key (ls_live_...) sent as the Bearer token on the push.
alter table sources add column if not exists extra_json_key text not null default '';

-- Payload shape for the extra JSON endpoint: 'crm' | 'raw'.
alter table sources add column if not exists extra_json_format text not null default 'raw';

-- On/off switch for the push. Lets you keep the URL + key saved while pausing
-- delivery. New rows default off; existing rows that already have a URL are
-- switched on so they keep sending as before.
alter table sources add column if not exists extra_json_enabled boolean not null default false;

update sources
set    extra_json_enabled = true
where  coalesce(extra_json_url, '') <> ''
  and  extra_json_enabled = false;
