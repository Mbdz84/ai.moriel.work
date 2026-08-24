import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

// Twilio POSTs the parent call's final status here (StatusCallback on the
// outbound callback call). We update the logged call row's status, duration,
// and end time. Secured with the shared TWILIO_INGEST_KEY.
//
// Twilio sends application/x-www-form-urlencoded: CallSid, CallStatus,
// CallDuration, etc. The row id is passed through in the URL (?row=...).
export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? req.headers.get("x-key");
  if (!process.env.TWILIO_INGEST_KEY || key !== process.env.TWILIO_INGEST_KEY) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const rowId = url.searchParams.get("row");
  if (!rowId) return NextResponse.json({ ok: true, warn: "no row" });

  const f = await req.formData().catch(() => null);
  const callStatus = (f?.get("CallStatus") as string) || "";
  const durationStr = (f?.get("CallDuration") as string) || "";
  const duration = parseInt(durationStr, 10);

  // "completed" is the only status we treat as a normal finish; anything else
  // (busy, no-answer, failed, canceled) is surfaced as the ended reason.
  const update: Record<string, unknown> = {
    status: callStatus === "completed" ? "completed" : callStatus || "completed",
    ended_at: new Date().toISOString(),
  };
  if (callStatus && callStatus !== "completed") update.ended_reason = callStatus;
  if (!isNaN(duration)) update.duration_sec = duration;

  const admin = createSupabaseAdmin();
  const { error } = await admin.from("calls").update(update).eq("id", rowId);
  if (error) {
    console.error("call-status update failed", error);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
