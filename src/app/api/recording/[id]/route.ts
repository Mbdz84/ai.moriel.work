import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase-server";
import { twilioAuthHeader } from "@/lib/twilio";

// Streams a call recording. For Vapi calls it re-fetches a FRESH pre-signed URL
// on every play (Vapi's raw storage URLs are private and its pre-signed URLs
// expire after ~30 min). For Twilio callback recordings it proxies the media
// with the tenant's Twilio auth (Twilio recording media requires auth, so a
// bare redirect wouldn't play). RLS ensures the user can only reach their
// tenant's call.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createSupabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("unauthorized", { status: 401 });

  const { data: call } = await supabase
    .from("calls")
    .select("business_id, vapi_call_id, recording_url")
    .eq("id", id)
    .maybeSingle();
  if (!call) return new NextResponse("not found", { status: 404 });

  let url: string | null = null;

  // Always prefer a fresh pre-signed URL from Vapi (publicly playable, short-lived).
  if (call.vapi_call_id && process.env.VAPI_API_KEY) {
    try {
      const r = await fetch(`https://api.vapi.ai/call/${call.vapi_call_id}`, {
        headers: { Authorization: `Bearer ${process.env.VAPI_API_KEY}` },
        cache: "no-store",
      });
      if (r.ok) {
        const c = await r.json();
        const a = c?.artifact ?? {};
        url =
          a.presignedMonoUrl ??
          a.presignedStereoUrl ??
          a.recording?.mono?.combinedUrl ??
          a.recording?.stereoUrl ??
          a.recordingUrl ??
          a.stereoRecordingUrl ??
          null;
      }
    } catch {
      /* fall through to the stored URL */
    }
  }

  // Last resort: whatever we stored at call time (may be private/expired).
  if (!url) url = (call.recording_url as string | null) ?? null;
  if (!url) return new NextResponse("no recording", { status: 404 });

  // Twilio recording media needs Basic auth — proxy it with the tenant's creds
  // rather than redirecting (a redirect would hit Twilio unauthenticated).
  if (/api\.twilio\.com/.test(url)) {
    const { data: cred } = await supabase
      .from("credentials")
      .select(
        "twilio_account_sid, twilio_api_key_sid, twilio_api_key_secret, twilio_auth_token"
      )
      .eq("business_id", call.business_id as string)
      .maybeSingle();

    const authHeader = twilioAuthHeader({
      accountSid: cred?.twilio_account_sid,
      keySid: cred?.twilio_api_key_sid,
      keySecret: cred?.twilio_api_key_secret,
      authToken: cred?.twilio_auth_token,
    });
    if (!authHeader) return new NextResponse("no credentials", { status: 404 });

    const media = await fetch(url, {
      headers: { Authorization: authHeader },
      cache: "no-store",
    });
    if (!media.ok || !media.body) {
      return new NextResponse("recording unavailable", { status: 502 });
    }
    return new NextResponse(media.body, {
      status: 200,
      headers: {
        "Content-Type": media.headers.get("Content-Type") || "audio/mpeg",
        "Cache-Control": "private, max-age=0, no-store",
      },
    });
  }

  return NextResponse.redirect(url);
}
