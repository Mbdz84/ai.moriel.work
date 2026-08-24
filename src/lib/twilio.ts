// Send SMS + place calls + read balance via Twilio's REST API using fetch
// (no SDK).
//
// Auth: prefers a Twilio API Key (Key SID "SK..." + Secret) over the account
// Auth Token. API keys are the recommended, more secure option — they can be
// revoked/rotated independently and (as Restricted keys) scoped to just
// Messaging. The Account SID is always required (it's in the request URL).
// A legacy Auth Token is still honored as a fallback so existing setups keep
// working during the switch to keys.

export type TwilioCreds = {
  accountSid?: string | null; // AC... — used in the URL (and as the user for token auth)
  keySid?: string | null; // SK... — API key SID (preferred)
  keySecret?: string | null; // API key secret (preferred)
  authToken?: string | null; // legacy fallback
  from?: string | null;
};

type Resolved = { accountSid: string; user: string; pass: string };

// Resolve which credentials to use. Per-tenant values win; env is the fallback.
function resolveAuth(c: TwilioCreds): Resolved | null {
  const accountSid = c.accountSid || process.env.TWILIO_ACCOUNT_SID || "";
  const keySid = c.keySid || process.env.TWILIO_API_KEY_SID || "";
  const keySecret = c.keySecret || process.env.TWILIO_API_KEY_SECRET || "";
  const authToken = c.authToken || process.env.TWILIO_AUTH_TOKEN || "";
  if (!accountSid) return null;
  if (keySid && keySecret) return { accountSid, user: keySid, pass: keySecret };
  if (authToken) return { accountSid, user: accountSid, pass: authToken };
  return null;
}

// True when we have enough to authenticate (API key or auth token + account SID).
export function twilioConnected(c: TwilioCreds): boolean {
  return resolveAuth(c) !== null;
}

// Best-effort E.164 normalization for US/CA numbers. The dashboard mixes
// numbers from Twilio (already +1XXXXXXXXXX) with numbers spoken to the agent
// or typed by an admin (e.g. "(555) 123-4567"). Returns "" when we can't make
// a plausible number so callers can reject it before hitting Twilio.
export function normalizePhone(input?: string | null): string {
  if (!input) return "";
  const raw = String(input).trim();
  // Already E.164 (a leading + followed by digits): keep the digits after +.
  if (raw.startsWith("+")) {
    const d = raw.slice(1).replace(/\D/g, "");
    return d.length >= 8 ? `+${d}` : "";
  }
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`; // US/CA local
  if (d.length === 11 && d.startsWith("1")) return `+${d}`; // 1 + 10
  if (d.length >= 8) return `+${d}`; // some other country code, dialed with 00 stripped
  return "";
}

// Build the "Basic ..." Authorization header for Twilio REST / media calls.
// Returns null when there aren't enough credentials. Exported so routes that
// stream Twilio recording media (which requires auth) can reuse the same
// credential resolution the rest of this module uses.
export function twilioAuthHeader(creds?: TwilioCreds): string | null {
  const a = resolveAuth(creds ?? {});
  if (!a) return null;
  return `Basic ${Buffer.from(`${a.user}:${a.pass}`).toString("base64")}`;
}

// Escape a value for safe inclusion in a TwiML XML attribute / node.
function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function sendSms(to: string, body: string, creds?: TwilioCreds) {
  const a = resolveAuth(creds ?? {});
  const from = creds?.from || process.env.TWILIO_FROM_NUMBER;
  if (!a || !from) {
    throw new Error(
      "Twilio credentials missing (need Account SID + API key, and a From number)"
    );
  }

  const auth = Buffer.from(`${a.user}:${a.pass}`).toString("base64");
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${a.accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ From: from, To: to, Body: body }),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Twilio SMS failed (${res.status}): ${text}`);
  }
  return res.json();
}

// Place a click-to-call "callback bridge":
//   1. Twilio calls `agentNumber` (your cell) FROM the business line.
//   2. When you answer, the inline TwiML dials `clientNumber`, showing the
//      business line as the caller ID, and bridges the two calls.
// This never exposes your personal number to the client, and reuses the same
// per-tenant Twilio credentials the SMS path uses.
export async function placeCallbackCall(opts: {
  agentNumber: string; // rings first (your phone) — the To of the outbound call
  clientNumber: string; // dialed after you answer
  callerId: string; // the business number shown to both parties (must be Twilio-owned)
  creds?: TwilioCreds;
  // When true, record the bridged conversation (dual-channel).
  record?: boolean;
  // Twilio POSTs the parent call's final status/duration here.
  statusCallbackUrl?: string | null;
  // Twilio POSTs the finished recording's URL/duration here.
  recordingStatusCallbackUrl?: string | null;
  // TwiML URL played to the client when they answer, before bridging
  // (e.g. a "this call may be recorded" notice).
  whisperUrl?: string | null;
}): Promise<{ sid: string }> {
  const a = resolveAuth(opts.creds ?? {});
  if (!a) {
    throw new Error(
      "Twilio credentials missing (need Account SID + API key or Auth Token)"
    );
  }
  const agent = normalizePhone(opts.agentNumber);
  const client = normalizePhone(opts.clientNumber);
  const callerId = normalizePhone(opts.callerId) || opts.creds?.from || "";
  if (!agent) throw new Error("Your callback number is missing or invalid.");
  if (!client) throw new Error("The client's number is missing or invalid.");
  if (!callerId) {
    throw new Error(
      "No business caller ID available for this call (set a From number)."
    );
  }

  // <Dial> attributes. answerOnBridge=true so you hear ringing while the client
  // is dialed and the leg isn't billed as answered until they actually pick up.
  const dialAttrs = [
    `answerOnBridge="true"`,
    `callerId="${escapeXml(callerId)}"`,
    `timeout="30"`,
  ];
  if (opts.record) {
    dialAttrs.push(`record="record-from-answer-dual"`);
    if (opts.recordingStatusCallbackUrl) {
      dialAttrs.push(
        `recordingStatusCallback="${escapeXml(opts.recordingStatusCallbackUrl)}"`
      );
      dialAttrs.push(`recordingStatusCallbackEvent="completed"`);
    }
  }
  // A <Number url="..."> plays TwiML to the CLIENT when they answer, before the
  // two calls are joined — used for the recording announcement.
  const numberOpen = opts.whisperUrl
    ? `<Number url="${escapeXml(opts.whisperUrl)}">`
    : `<Number>`;
  const twiml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<Response><Dial ${dialAttrs.join(" ")}>` +
    `${numberOpen}${escapeXml(client)}</Number></Dial></Response>`;

  const auth = Buffer.from(`${a.user}:${a.pass}`).toString("base64");
  const body = new URLSearchParams({ From: callerId, To: agent, Twiml: twiml });
  if (opts.statusCallbackUrl) {
    body.append("StatusCallback", opts.statusCallbackUrl);
    body.append("StatusCallbackEvent", "completed");
    body.append("StatusCallbackMethod", "POST");
  }
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${a.accountSid}/Calls.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Twilio call failed (${res.status}): ${text}`);
  }
  const d = await res.json();
  return { sid: d.sid as string };
}

// Current Twilio account balance, e.g. "12.34 USD". null if unavailable.
export async function getTwilioBalance(
  creds?: TwilioCreds
): Promise<string | null> {
  const a = resolveAuth(creds ?? {});
  if (!a) return null;
  try {
    const auth = Buffer.from(`${a.user}:${a.pass}`).toString("base64");
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${a.accountSid}/Balance.json`,
      { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" }
    );
    if (!res.ok) return null;
    const d = await res.json();
    const bal = parseFloat(d.balance);
    if (isNaN(bal)) return null;
    return `${bal.toFixed(2)} ${d.currency || "USD"}`;
  } catch {
    return null;
  }
}


// List the account's owned phone numbers (SMS-capable) for the From-number
// picker. Best-effort: returns [] when unauthenticated or on any error.
export async function listTwilioNumbers(
  creds?: TwilioCreds
): Promise<{ phoneNumber: string; label: string }[]> {
  const a = resolveAuth(creds ?? {});
  if (!a) return [];
  try {
    const auth = Buffer.from(`${a.user}:${a.pass}`).toString("base64");
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${a.accountSid}/IncomingPhoneNumbers.json?PageSize=100`,
      { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" }
    );
    if (!res.ok) return [];
    const d = await res.json();
    const list = (d?.incoming_phone_numbers ?? []) as {
      phone_number?: string;
      friendly_name?: string;
      capabilities?: { sms?: boolean };
    }[];
    return list
      .filter((n) => n.phone_number && n.capabilities?.sms !== false)
      .map((n) => ({
        phoneNumber: n.phone_number as string,
        label: (n.friendly_name || "").trim(),
      }))
      .sort((x, y) => x.phoneNumber.localeCompare(y.phoneNumber));
  } catch {
    return [];
  }
}
