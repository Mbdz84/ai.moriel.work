-- ============================================================
-- Voice-AI | Store the structured transcript (role + text +
-- secondsFromStart) from the Vapi end-of-call-report, so the
-- dashboard can show a per-line timestamp on each transcript line
-- and make slow-response gaps visible.
-- Run in Supabase SQL Editor.
-- ============================================================

alter table calls add column if not exists messages jsonb;
