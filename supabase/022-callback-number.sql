-- ============================================================
-- 022  |  Default callback number (click-to-call from dashboard)
-- The number we ring first when an agent clicks "Call back" on a
-- call. Twilio calls this number from the business's own line; once
-- it's answered, Twilio dials the client and bridges the two.
-- Run in Supabase: SQL Editor -> paste -> Run
-- ============================================================

alter table businesses
  add column if not exists callback_number text default '';
