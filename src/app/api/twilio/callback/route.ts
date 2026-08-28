import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase-server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { placeCallbackCall, normalizePhone } from "@/lib/twilio";

// Click-to-call from the dashboard. The logged-in user picks the call to
// return and (optionally) which of their numbers to be reached at; we ring
// that number from the business line, then bridge to the client and record
// the conversation. The callback is logged as its own row in the dashboard,
// updated by Twilio status/recording webhooks as the call progresses.
//
// Body: { callId: string, agentNumber?: string }
//
// Runs under the user's session, so RLS guarantees they can only start
// callbacks for calls in a business they belong to. The new call row is
// written with the service role (RLS has no INSERT policy for calls).
export async function POST(req: NextRequest) {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let callId = "";
  let agentNumberIn = "";
  try {
    const b = await req.json();
    callId = String(b.callId ?? "").trim();
    agentNumberIn = String(b.agentNumber ?? "").trim();
  } catch {
    /* no/invalid body */
  }
  if (!callId) {
    return NextResponse.json({ error: "missing callId" }, { status: 400 });
  }

  // Load the source call (RLS-scoped to the user's businesses). We read the
  // client's number server-side rather than trusting the browser.
  const { data: call } = await supabase
    .from("calls")
    .select("id, business_id, from_number, to_number, spam, assistant_id, jobs(phone)")
    .eq("id", callId)
    .maybeSingle();

  if (!call) {
    return NextResponse.json({ error: "call not found" }, { status: 404 });
  }

  type CallRow = {
    business_id: string;
    from_number: string | null;
    to_number: string | null;
    assistant_id: string | null;
    jobs: { phone: string | null }[] | null;
  };
  const c = call as unknown as CallRow;

  // Client number: prefer the callback number the agent collected, else the
  // number the call came from.
  const jobPhone = c.jobs?.[0]?.phone ?? null;
  const clientNumber = normalizePhone(jobPhone) || normalizePhone(c.from_number);
  if (!clientNumber) {
    return NextResponse.json(
      { error: "This call has no client number to dial." },
      { status: 400 }
    );
  }

  // The business line: the number the client originally reached (to_number).
  // This becomes both the caller ID shown to the client and the From on the
  // leg that rings you. Fall back to the account's default From below.
  const { data: cred } = await supabase
    .from("credentials")
    .select(
      "twilio_account_sid, twilio_api_key_sid, twilio_api_key_secret, twilio_auth_token, twilio_number"
    )
    .eq("business_id", c.business_id)
    .maybeSingle();

  // Prefer the source's own inbound number (the line callers dial for this
  // brand) as the caller ID, so the callback shows the right number. Falls
  // back to the number originally dialed, then the account default.
  let sourcePhone = "";
  if (c.assistant_id) {
    const { data: src } = await supabase
      .from("sources")
      .select("phone_number")
      .eq("business_id", c.business_id)
      .eq("assistant_id", c.assistant_id)
      .maybeSingle();
    sourcePhone = normalizePhone(
      (src as { phone_number?: string | null } | null)?.phone_number
    );
  }

  const callerId =
    sourcePhone ||
    normalizePhone(c.to_number) ||
    normalizePhone(cred?.twilio_number);
  if (!callerId) {
    return NextResponse.json(
      {
        error:
          "No business phone number found to place the call from. Add a Twilio From number in Settings.",
      },
      { status: 400 }
    );
  }

  // The number to ring first: the one the user chose, else the company default.
  let agentNumber = normalizePhone(agentNumberIn);
  if (!agentNumber) {
    const { data: biz } = await supabase
      .from("businesses")
      .select("callback_number")
      .eq("id", c.business_id)
      .maybeSingle();
    agentNumber = normalizePhone(
      (biz as { callback_number?: string | null } | null)?.callback_number
    );
  }
  if (!agentNumber) {
    return NextResponse.json(
      {
        error:
          "No callback number. Enter a number to be reached at, or set a default on the Company settings page.",
      },
      { status: 400 }
    );
  }

  // Log the callback as its own call row (service role — RLS has no INSERT
  // policy for calls). Status/recording webhooks fill in the rest.
  const admin = createSupabaseAdmin();
  const { data: row, error: insErr } = await admin
    .from("calls")
    .insert({
      business_id: c.business_id,
      provider: "twilio",
      from_number: clientNumber, // the client we're returning the call to
      to_number: callerId, // the business line used
      status: "in_progress",
      source: "Callback",
      spam: false,
    })
    .select("id")
    .single();

  if (insErr || !row) {
    console.error("callback row insert failed:", insErr);
    return NextResponse.json({ error: "db" }, { status: 500 });
  }
  const rowId = row.id as string;

  // Build the public webhook URLs Twilio will call back. Secured with the same
  // shared key the Studio "blocked call" ingest uses. Skip wiring callbacks
  // (and recording) if no key is configured — the call itself still connects.
  const origin =
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    new URL(req.url).origin;
  const key = process.env.TWILIO_INGEST_KEY;
  const record = Boolean(key);
  const statusCallbackUrl = key
    ? `${origin}/api/twilio/call-status?key=${encodeURIComponent(key)}&row=${rowId}`
    : null;
  const recordingStatusCallbackUrl = key
    ? `${origin}/api/twilio/recording-status?key=${encodeURIComponent(
        key
      )}&row=${rowId}`
    : null;
  const whisperUrl = key ? `${origin}/api/twilio/whisper` : null;

  try {
    const { sid } = await placeCallbackCall({
      agentNumber,
      clientNumber,
      callerId,
      record,
      statusCallbackUrl,
      recordingStatusCallbackUrl,
      whisperUrl,
      creds: {
        accountSid: cred?.twilio_account_sid,
        keySid: cred?.twilio_api_key_sid,
        keySecret: cred?.twilio_api_key_secret,
        authToken: cred?.twilio_auth_token,
        from: cred?.twilio_number,
      },
    });

    // Stamp the Twilio call SID so the webhooks (and support) can cross-ref.
    await admin.from("calls").update({ twilio_call_sid: sid }).eq("id", rowId);

    return NextResponse.json({ ok: true, sid, rowId, agentNumber, clientNumber });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "call failed";
    console.error("callback call failed:", msg);
    // Mark the row failed so a dead attempt doesn't linger as "in progress".
    await admin
      .from("calls")
      .update({ status: "failed", ended_reason: msg.slice(0, 300) })
      .eq("id", rowId);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
