import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

// Twilio POSTs here when the bridged-call recording is ready
// (recordingStatusCallback on the <Dial>). We store the media URL and the
// recording duration on the logged call row. The dashboard's recording player
// (/api/recording/[id]) streams it back with the tenant's Twilio auth.
//
// Twilio sends application/x-www-form-urlencoded: RecordingUrl, RecordingSid,
// RecordingDuration, RecordingStatus, CallSid. The row id is in the URL.
export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? req.headers.get("x-key");
  if (!process.env.TWILIO_INGEST_KEY || key !== process.env.TWILIO_INGEST_KEY) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const rowId = url.searchParams.get("row");
  if (!rowId) return NextResponse.json({ ok: true, warn: "no row" });

  const f = await req.formData().catch(() => null);
  const recordingUrl = (f?.get("RecordingUrl") as string) || "";
  const durationStr = (f?.get("RecordingDuration") as string) || "";
  const duration = parseInt(durationStr, 10);
  if (!recordingUrl) return NextResponse.json({ ok: true, warn: "no url" });

  // Twilio's RecordingUrl has no extension; ".mp3" yields playable audio.
  const mediaUrl = recordingUrl.endsWith(".mp3")
    ? recordingUrl
    : `${recordingUrl}.mp3`;

  const update: Record<string, unknown> = { recording_url: mediaUrl };
  // Recording duration is the truest "talk time" — prefer it over the parent
  // call duration set by the status webhook.
  if (!isNaN(duration) && duration > 0) update.duration_sec = duration;

  const admin = createSupabaseAdmin();
  const { error } = await admin.from("calls").update(update).eq("id", rowId);
  if (error) {
    console.error("recording-status update failed", error);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }

  // Safety net: a recording only exists once the call has ended, so if the
  // call-status webhook never landed (and the row is still "in_progress"),
  // flip it to completed here. Scoped to in_progress so we never clobber a
  // more specific terminal status (busy / no-answer / failed) already set.
  await admin
    .from("calls")
    .update({ status: "completed", ended_at: new Date().toISOString() })
    .eq("id", rowId)
    .eq("status", "in_progress");

  return NextResponse.json({ ok: true });
}
