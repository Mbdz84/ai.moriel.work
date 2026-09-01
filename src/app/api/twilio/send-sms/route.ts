import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase-server";
import { sendSms, normalizePhone } from "@/lib/twilio";

// Send a one-off SMS from the dashboard to the caller of a given call.
// The "From" is one of the business's own Twilio numbers (the source line the
// caller reached); the "To" is the client. Runs under the user's session so
// RLS guarantees they can only text on behalf of a business they belong to.
//
// Body: { callId: string, to: string, body: string, from?: string }
export async function POST(req: NextRequest) {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let callId = "";
  let toIn = "";
  let fromIn = "";
  let message = "";
  try {
    const b = await req.json();
    callId = String(b.callId ?? "").trim();
    toIn = String(b.to ?? "").trim();
    fromIn = String(b.from ?? "").trim();
    message = String(b.body ?? "").trim();
  } catch {
    /* no/invalid body */
  }
  if (!callId) {
    return NextResponse.json({ error: "missing callId" }, { status: 400 });
  }
  if (!message) {
    return NextResponse.json({ error: "Type a message to send." }, { status: 400 });
  }

  const to = normalizePhone(toIn);
  if (!to) {
    return NextResponse.json(
      { error: "Enter a valid recipient number." },
      { status: 400 }
    );
  }

  // Load the source call (RLS-scoped to the user's businesses).
  const { data: call } = await supabase
    .from("calls")
    .select("id, business_id, from_number, to_number, assistant_id")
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
  };
  const c = call as unknown as CallRow;

  // Twilio credentials for this business (per-tenant; env is the fallback).
  const { data: cred } = await supabase
    .from("credentials")
    .select(
      "twilio_account_sid, twilio_api_key_sid, twilio_api_key_secret, twilio_auth_token, twilio_number"
    )
    .eq("business_id", c.business_id)
    .maybeSingle();

  // The source's own inbound number (the line callers dial for this brand) is
  // the canonical From. Fall back to the number originally dialed, then the
  // account default.
  let sourceFrom = ""; // the source's outbound SMS number (matches dispatch.ts)
  let sourcePhone = ""; // the source's inbound line (the number callers dial)
  if (c.assistant_id) {
    const { data: src } = await supabase
      .from("sources")
      .select("from_number, phone_number")
      .eq("business_id", c.business_id)
      .eq("assistant_id", c.assistant_id)
      .maybeSingle();
    const srcRow = src as
      | { from_number?: string | null; phone_number?: string | null }
      | null;
    sourceFrom = normalizePhone(srcRow?.from_number);
    sourcePhone = normalizePhone(srcRow?.phone_number);
  }
  // The source's own number is what we text from (outbound wins, else inbound).
  const sourceNumber = sourceFrom || sourcePhone;

  // The numbers this business is allowed to text FROM. A From the user typed is
  // honored only if it matches one of these owned numbers (Twilio rejects any
  // other From anyway); otherwise we default to the source line.
  const allowed = new Set(
    [
      sourceFrom,
      sourcePhone,
      normalizePhone(c.to_number),
      normalizePhone(cred?.twilio_number),
    ].filter(Boolean)
  );
  const requested = normalizePhone(fromIn);
  const from =
    requested && allowed.has(requested)
      ? requested
      : sourceNumber || normalizePhone(c.to_number) || normalizePhone(cred?.twilio_number);

  if (!from) {
    return NextResponse.json(
      {
        error:
          "No business phone number found to send from. Add a Twilio From number in Settings.",
      },
      { status: 400 }
    );
  }

  try {
    const result = await sendSms(to, message, {
      accountSid: cred?.twilio_account_sid,
      keySid: cred?.twilio_api_key_sid,
      keySecret: cred?.twilio_api_key_secret,
      authToken: cred?.twilio_auth_token,
      from,
    });
    const sid = (result as { sid?: string } | null)?.sid;
    return NextResponse.json({ ok: true, sid, from, to });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "SMS failed";
    console.error("send-sms failed:", msg);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
