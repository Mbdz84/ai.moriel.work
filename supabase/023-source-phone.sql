-- ============================================================
-- 023  |  Source inbound phone number (the number callers DIAL)
-- Distinct from from_number, which is the OUTBOUND texting number.
-- Used to (a) place dashboard callbacks FROM the source's own line
-- (its caller ID), and (b) map Twilio-blocked "didn't press 1" spam
-- calls back to a source by the number that was dialed.
-- Run in Supabase: SQL Editor -> paste -> Run
-- ============================================================

alter table sources add column if not exists phone_number text;
