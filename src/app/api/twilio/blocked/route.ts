import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

// Logs a spam / blocked caller from the Twilio "press 1" gate into the
// dashboard as a spam row (no job, no recording). Call this from the Studio
// flow's "didn't press 1" branch.
//
// Configure in Studio (Make HTTP Request widget):
//   POST https://ai.moriel.work/api/twilio/blocked?key=YOUR_TWILIO_INGEST_KEY
//   Content-Type: application/json
//   Body: { "from": "{{contact.channel.address}}", "to": "{{trigger.call.To}}",
//           "source": "Brand name" }   // source optional; auto-matched by dialed number otherwise
//
// Set TWILIO_INGEST_KEY in your env to the same value used in the URL.
export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key") ?? req.headers.get("x-key");
  if (!process.env.TWILIO_INGEST_KEY || key !== process.env.TWILIO_INGEST_KEY) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Accept JSON or form-encoded bodies (Studio can send either).
  let from: string | null = null;
  let to: string | null = null;
  let callSid: string | null = null;
  let sourceIn: string | null = null;
  try {
    const b = await req.json();
    from = b.from ?? null;
    to = b.to ?? null;
    callSid = b.call_sid ?? b.callSid ?? null;
    sourceIn = b.source ?? null;
  } catch {
    try {
      const f = await req.formData();
      from = (f.get("from") as string) ?? null;
      to = (f.get("to") as string) ?? null;
      callSid = (f.get("call_sid") as string) ?? null;
      sourceIn = (f.get("source") as string) ?? null;
    } catch {
      /* no body */
    }
  }

  const supabase = createSupabaseAdmin();

  // --- Identify the tenant from the dialed business number. ---
  // Each Twilio number belongs to exactly one business (sources.phone_number),
  // so the number the caller dialed ({{trigger.call.To}}) tells us which tenant
  // this spam call is for. Matching on the dialed number (across ALL
  // businesses, not a hardcoded default) is what keeps blocked calls from
  // different Twilio accounts in their own dashboards. An unregistered number
  // is recorded nowhere (no default-tenant fallback), so no account ever
  // receives another account's spam.
  let businessId: string | null = null;
  let source: string | null = sourceIn?.trim() || null;

  const dialed = (to ?? "").replace(/\D/g, "").slice(-10);
  if (dialed) {
    const { data: srcs } = await supabase
      .from("sources")
      .select("business_id, label, phone_number");
    const match = (srcs ?? []).find(
      (s) =>
        ((s.phone_number as string | null) || "")
          .replace(/\D/g, "")
          .slice(-10) === dialed
    );
    if (match) {
      businessId = (match.business_id as string | null) ?? null;
      if (!source) source = (match.label as string | null) || null;
    }
  }

  // No fallback: if the dialed number is not registered to any business's
  // source, do NOT record the spam anywhere. Filing it under a default tenant
  // would put one account's spam on another. Register the Twilio number as a
  // source (Settings -> Sources) to start capturing its blocked calls.
  if (!businessId) {
    console.warn("blocked: dialed number matched no source; not recording", {
      to,
    });
    return NextResponse.json({ ok: true, warn: "no source match" });
  }

  const { error } = await supabase.from("calls").insert({
    business_id: businessId,
    twilio_call_sid: callSid,
    from_number: from,
    to_number: to,
    source,
    duration_sec: 0,
    status: "blocked",
    ended_reason: "Caller did not press 1 to be connected, likely a spam caller",
    spam: true,
  });

  if (error) {
    console.error("blocked-call insert failed", error);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
