import { NextResponse } from "next/server";

// TwiML played to the CLIENT when they answer a returned call, just before
// they're bridged to the caller. Gives a recording notice (two-party-consent
// states such as Illinois require all parties be informed). Twilio fetches
// this via the <Number url="..."> attribute; it may use GET or POST.
const TWIML =
  `<?xml version="1.0" encoding="UTF-8"?>` +
  `<Response><Say voice="alice">You are being connected. ` +
  `This call may be recorded.</Say></Response>`;

function twiml() {
  return new NextResponse(TWIML, {
    status: 200,
    headers: { "Content-Type": "text/xml" },
  });
}

export function GET() {
  return twiml();
}

export function POST() {
  return twiml();
}
