"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CallbackButton from "./CallbackButton";
import SendSmsButton from "./SendSmsButton";

export type Job = {
  customer_name: string | null;
  phone: string | null;
  address: string | null;
  property_type: string | null;
  service_type: string | null;
  qualified: boolean | null;
  notes: string | null;
  dispatched_sms: boolean | null;
  dispatched_json: boolean | null;
  details: Record<string, unknown> | null;
};

export type Call = {
  id: string;
  from_number: string | null;
  to_number: string | null;
  duration_sec: number | null;
  cost: number | null;
  status: string | null;
  ended_reason: string | null;
  recording_url: string | null;
  transcript: string | null;
  messages:
    | { role: string | null; message: string; secondsFromStart: number | null }[]
    | null;
  created_at: string;
  spam: boolean | null;
  source: string | null;
  source_phone: string | null;
  jobs: Job[];
};

type Status = "new" | "qualified" | "out_of_scope" | "callback" | "spam";

// The five display statuses, in the order shown in the checkbox menu. These
// mirror what <StatusBadge> renders on each call.
const STATUS_ORDER: Status[] = [
  "new",
  "qualified",
  "out_of_scope",
  "callback",
  "spam",
];
const STATUS_LABELS: Record<Status, string> = {
  new: "New",
  qualified: "Qualified",
  out_of_scope: "Out of scope",
  callback: "Callback",
  spam: "Spam",
};

// Bucket a call into exactly one status, using the same precedence as
// <StatusBadge> so the checkboxes match the badges the user sees.
function callStatus(call: Call): Status {
  if (call.spam) return "spam";
  if (call.source === "Callback") return "callback";
  const j = call.jobs?.[0];
  if (j?.qualified === false) return "out_of_scope";
  if (j?.qualified === true) return "qualified";
  return "new";
}

// Detail keys we never surface in the "Collected details" panel.
const HIDDEN_DETAIL_KEYS = new Set([
  "urgency",
  "address_verified",
  "address_validated",
]);

function titleize(s: string | null | undefined) {
  if (!s) return "";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function samePhone(a?: string | null, b?: string | null) {
  const n = (s?: string | null) => (s || "").replace(/\D/g, "").slice(-10);
  return n(a) && n(a) === n(b);
}

function isRealPhone(s?: string | null) {
  return !!s && (s || "").replace(/\D/g, "").length >= 7;
}

// Normalized last-10-digit key for a phone number; "" if not a real number.
// Used to count how many times the same caller has called.
function phoneKey(s?: string | null): string {
  const d = (s || "").replace(/\D/g, "");
  return d.length >= 7 ? d.slice(-10) : "";
}

// Small "N calls" pill shown next to a caller's number when that same number
// has called more than once. Hidden for first-time callers (count < 2).
function RepeatBadge({ count }: { count?: number }) {
  if (!count || count < 2) return null;
  return (
    <span
      title={`This number has called ${count} times`}
      className="flex-none inline-block rounded-full bg-amber-100 text-amber-700 text-[11px] font-medium px-1.5 py-0.5"
    >
      {count} calls
    </span>
  );
}

function fmtDuration(s: number | null) {
  if (!s) return "—";
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

// Total talk time across calls: minutes, and hours once it reaches an hour.
function fmtTotalDuration(totalSec: number) {
  if (!totalSec) return "0m";
  const h = Math.floor(totalSec / 3600);
  const m = Math.round((totalSec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Full date + time + timezone abbreviation, e.g. "Aug 17, 2026, 3:45 PM CDT".
// Rendered client-side, so it uses the viewer's local time zone.
function fmtDateTimeTz(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

// "2 hr ago" style — hours since the call.
function relTime(iso: string) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 48) return `${hr} hr ago`;
  return `${Math.floor(hr / 24)} days ago`;
}

// Split "2123 N 75th Ave, Ellenwood, IL 60707" into street + "city, ST zip".
function splitAddress(addr: string): { street: string; rest: string } {
  const i = addr.indexOf(",");
  if (i === -1) return { street: addr.trim(), rest: "" };
  return { street: addr.slice(0, i).trim(), rest: addr.slice(i + 1).trim() };
}

function callbackOf(call: Call) {
  const j = call.jobs?.[0];
  return isRealPhone(j?.phone) ? j?.phone : call.from_number || j?.phone;
}

// Up to two distinct real phone numbers for a call (callback # + caller ID),
// deduped by last-10-digits. Used by both the card's phone lines and the SMS.
function phonesOf(call: Call): string[] {
  const j = call.jobs?.[0];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const n of [callbackOf(call), call.from_number, j?.phone]) {
    if (!isRealPhone(n)) continue;
    const key = (n || "").replace(/\D/g, "").slice(-10);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(n as string);
  }
  return out;
}

function buildSms(businessName: string, call: Call): string {
  const j = call.jobs?.[0];
  const phones = phonesOf(call);
  const lines = [
    call.source || businessName,
    `Name: ${j?.customer_name || "—"}`,
    `Address: ${j?.address || "—"}`,
    `Phone: ${phones[0] || "—"}`,
  ];
  if (phones[1]) lines.push(`Phone 2: ${phones[1]}`);
  lines.push(`Type: ${titleize(j?.service_type) || "—"}`);
  lines.push(`Description: ${j?.notes || titleize(j?.property_type) || "—"}`);
  return lines.join("\n");
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}

function Field({
  label,
  value,
  check,
}: {
  label: string;
  value: string | null | undefined;
  check?: boolean;
}) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-neutral-400">
        {label}
      </div>
      <div className="text-neutral-800">
        {value || "—"}
        {check && value && (
          <span
            className="text-emerald-600 ml-1"
            title="Address is Google verified"
          >
            ✓
          </span>
        )}
      </div>
    </div>
  );
}

function Avatar({ name, spam }: { name: string; spam?: boolean }) {
  return (
    <div
      className={`flex-none w-9 h-9 rounded-lg grid place-items-center text-sm font-semibold ${
        spam ? "bg-rose-100 text-rose-600" : "bg-indigo-50 text-indigo-600"
      }`}
    >
      {spam ? "!" : initials(name)}
    </div>
  );
}

function StatusBadge({ call }: { call: Call }) {
  const job = call.jobs?.[0];
  const cls =
    "rounded-full text-xs font-medium px-2.5 py-0.5 whitespace-nowrap";
  if (call.spam) {
    return <span className={`${cls} bg-rose-100 text-rose-700`}>Spam</span>;
  }
  if (call.source === "Callback") {
    return <span className={`${cls} bg-sky-100 text-sky-700`}>Callback</span>;
  }
  if (job?.qualified === false) {
    return <span className={`${cls} bg-amber-100 text-amber-700`}>Out of scope</span>;
  }
  if (job?.qualified === true) {
    return <span className={`${cls} bg-emerald-100 text-emerald-700`}>Qualified</span>;
  }
  return <span className={`${cls} bg-indigo-100 text-indigo-700`}>New</span>;
}

function DeliveryPills({ job }: { job?: Job }) {
  if (!job) return null;
  const pill = "rounded-full px-2 py-0.5 text-[11px] font-medium";
  return (
    <span className="flex items-center gap-1.5">
      <span
        className={`${pill} ${
          job.dispatched_sms
            ? "bg-emerald-50 text-emerald-700"
            : "bg-neutral-100 text-neutral-500"
        }`}
      >
        {job.dispatched_sms ? "SMS ✓" : "SMS —"}
      </span>
      {job.dispatched_json && (
        <span className={`${pill} bg-emerald-50 text-emerald-700`}>CRM ✓</span>
      )}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={`transition-transform ${open ? "rotate-180" : ""}`}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function CallCard({
  call,
  businessName,
  defaultCallback,
  repeatCount,
  open,
  onToggle,
}: {
  call: Call;
  businessName: string;
  defaultCallback?: string | null;
  repeatCount?: number;
  open: boolean;
  onToggle: () => void;
}) {
  const j = call.jobs?.[0];
  const sms = buildSms(businessName, call);
  const [copied, setCopied] = useState(false);

  const name = j?.customer_name || call.from_number || "Unknown caller";
  const service = titleize(j?.service_type);
  const property = titleize(j?.property_type);
  const durCost = `${fmtDuration(call.duration_sec)}${
    call.cost != null ? ` · $${call.cost.toFixed(2)}` : ""
  }`;
  const detailEntries = j?.details
    ? Object.entries(j.details).filter(
        ([k, v]) => v != null && v !== "" && !HIDDEN_DETAIL_KEYS.has(k)
      )
    : [];
  const addrVerified =
    (j?.details as Record<string, unknown> | null)?.address_verified === true;
  const secondNumber =
    j?.phone && isRealPhone(j.phone) && !samePhone(j.phone, call.from_number)
      ? j.phone
      : null;
  const addr = j?.address ? splitAddress(j.address) : null;

  // The best number to reach this client at, and whether a callback makes
  // sense (real number + not a spam row).
  const clientNumber = callbackOf(call) ?? null;
  const canCallBack = !call.spam && isRealPhone(clientNumber);

  // Spam presentation. A "blocked" call (failed the press-1 gate) collapses to
  // a single status line; a call that came in but was tagged spam keeps only
  // duration + cost. Everything else renders the full detail.
  const isBlocked = call.status === "blocked";
  const isPlainSpam = !!call.spam && !isBlocked;
  // A click-to-call "Callback" row: from_number = client, to_number = the
  // business/source line we dialed from. Shown as From (source) -> To (client).
  const isCallback = call.source === "Callback";

  // Up to two distinct real phone numbers for the caller (callback + caller ID).
  const phoneNumbers = phonesOf(call);
  const phone1 = phoneNumbers[0] ?? null;
  const phone2 = phoneNumbers[1] ?? null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(sms);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  }

  return (
    <li className="rounded-xl border border-neutral-200 bg-white shadow-sm overflow-hidden">
      {/* ============ DESKTOP: list row ============ */}
      <div
        onClick={onToggle}
        className="hidden md:grid grid-cols-[auto_minmax(9rem,1fr)_2fr_auto_auto_auto] items-center gap-4 px-4 py-3 cursor-pointer hover:bg-neutral-50"
      >
        <Avatar name={name} spam={!!call.spam} />

        {/* Caller — name + numbers. A callback shows the direction of the
            returned call: From the business/source line, To the client. */}
        {isCallback ? (
          <div className="min-w-0">
            <div className="font-medium truncate">
              From: {call.to_number || "—"}
            </div>
            <div className="text-sm text-neutral-500 truncate flex items-center gap-1">
              <span className="truncate">To: {call.from_number || "—"}</span>
              <RepeatBadge count={repeatCount} />
            </div>
          </div>
        ) : (
        <div className="min-w-0">
          <div className="font-medium truncate">{name}</div>
          <div className="text-sm text-neutral-500 truncate flex items-center gap-1">
            <span className="truncate">{call.from_number || "—"}</span>
            <RepeatBadge count={repeatCount} />
          </div>
          {secondNumber && (
            <div className="text-sm text-neutral-500 truncate">
              {secondNumber}
            </div>
          )}
          {call.source && (
            <div className="mt-0.5">
              <span className="inline-block rounded bg-indigo-50 text-indigo-700 text-[11px] px-1.5 py-0.5 truncate max-w-full">
                {call.source}
              </span>
            </div>
          )}
        </div>
        )}

        {/* Job — service, then address on two lines. Spam/blocked rows drop
            these details: blocked shows the status line, plain spam shows
            nothing (duration + cost stay in the date column). */}
        {isBlocked ? (
          <div className="min-w-0 text-sm text-neutral-500 truncate">
            {call.ended_reason || "—"}
          </div>
        ) : isPlainSpam || isCallback ? (
          <div className="min-w-0" />
        ) : (
        <div className="min-w-0">
          <div className="font-medium truncate">
            {service || "—"}
          </div>
          {addr ? (
            <>
              <div className="text-sm text-neutral-500 truncate">
                {addr.street}
              </div>
              {addr.rest && (
                <div className="text-sm text-neutral-500 truncate">
                  {addr.rest}
                  {addrVerified && (
                    <span
                      className="text-emerald-600 ml-1"
                      title="Address is Google verified"
                    >
                      ✓
                    </span>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="text-sm text-neutral-500 truncate">
              {property || "—"}
            </div>
          )}
        </div>
        )}

        {/* Date / time */}
        <div
          className="text-right text-sm text-neutral-500 whitespace-nowrap"
          title={fmtDateTimeTz(call.created_at)}
        >
          <div>{fmtTime(call.created_at)}</div>
          <div className="tabular-nums">{durCost}</div>
        </div>

        {/* Relative time + status */}
        <div className="flex flex-col items-end gap-1">
          <span
            className="text-xs text-neutral-400 whitespace-nowrap"
            suppressHydrationWarning
          >
            {relTime(call.created_at)}
          </span>
          <StatusBadge call={call} />
        </div>

        <div className="flex items-center justify-end text-neutral-500">
          <span className="p-1.5">
            <Chevron open={open} />
          </span>
        </div>
      </div>

      {/* ============ MOBILE: card ============ */}
      <div className="md:hidden p-4 space-y-2.5">
        {/* Header: left = timestamp + caller ID ; right = status */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div
              className="text-xs text-neutral-500"
              title={fmtDateTimeTz(call.created_at)}
              suppressHydrationWarning
            >
              {fmtTime(call.created_at)}
            </div>
            {isCallback ? (
              <>
                <div className="font-semibold text-neutral-900 truncate">
                  From: {call.to_number || "—"}
                </div>
                <div className="text-sm text-neutral-500 truncate flex items-center gap-1">
                  <span className="truncate">To: {call.from_number || "—"}</span>
                  <RepeatBadge count={repeatCount} />
                </div>
              </>
            ) : (
              <div className="font-semibold text-neutral-900 truncate flex items-center gap-1">
                <span className="truncate">{call.from_number || "—"}</span>
                <RepeatBadge count={repeatCount} />
              </div>
            )}
          </div>
          {/* Right: status on top, source under it */}
          <div className="flex flex-none flex-col items-end gap-1">
            <StatusBadge call={call} />
            {call.source && (
              <span className="inline-block rounded bg-indigo-50 text-indigo-700 text-[11px] px-1.5 py-0.5 max-w-[45vw] truncate">
                {call.source}
              </span>
            )}
          </div>
        </div>

        <div className="border-t border-neutral-200" />

        {/* Body: compact labelled fields — labels always show, "—" when empty.
            Blocked calls show only the status line; plain-spam calls show only
            Duration + Cost. */}
        {isCallback ? null : isBlocked ? (
          <div className="text-sm text-neutral-500">
            {call.ended_reason || "—"}
          </div>
        ) : isPlainSpam ? (
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <Field label="Duration" value={fmtDuration(call.duration_sec)} />
            </div>
            <div className="text-right">
              <Field
                label="Cost"
                value={call.cost != null ? `$${call.cost.toFixed(2)}` : null}
              />
            </div>
          </div>
        ) : (
        <div className="space-y-1.5 text-sm">
          {/* Name + Service on the left; Phone / Phone 2 stacked on the right */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <Field label="Name" value={j?.customer_name} />
              <Field label="Service" value={service} />
            </div>
            <div className="flex-none text-right space-y-1.5">
              <Field label="Phone" value={phone1} />
              <Field label="Phone 2" value={phone2} />
            </div>
          </div>

          <Field label="Address" value={j?.address} check={addrVerified} />

          {/* Duration (left) · Cost (right) on one row */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Field label="Duration" value={fmtDuration(call.duration_sec)} />
            </div>
            <div className="text-right">
              <Field
                label="Cost"
                value={call.cost != null ? `$${call.cost.toFixed(2)}` : null}
              />
            </div>
          </div>

          <Field label="Notes" value={j?.notes} />
        </div>
        )}

        {/* Footer: delivery pills + call back + copy + show/hide.
            Blocked calls have nothing to act on, so no footer; a plain-spam
            call keeps only the Details/Hide toggle (recording + transcript). */}
        {isBlocked ? null : isPlainSpam ? (
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              onClick={onToggle}
              className="flex items-center gap-0.5 text-xs text-neutral-600 hover:text-neutral-900"
            >
              {open ? "Hide" : "Details"}
              <Chevron open={open} />
            </button>
          </div>
        ) : (
        <div className="flex items-center justify-between gap-2 pt-1">
          <DeliveryPills job={j} />
          <div className="flex items-center gap-2">
            {canCallBack && (
              <CallbackButton
                callId={call.id}
                clientNumber={clientNumber}
                defaultNumber={defaultCallback}
                label="Call"
                className="rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-2 py-1 whitespace-nowrap"
              />
            )}
            {canCallBack && (
              <SendSmsButton
                callId={call.id}
                toNumber={clientNumber}
                fromNumber={call.source_phone || call.to_number}
                label="SMS"
                className="rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-2 py-1 whitespace-nowrap"
              />
            )}
            <button
              onClick={copy}
              title={sms}
              className="rounded-md bg-black text-white text-xs px-2 py-1 whitespace-nowrap"
            >
              {copied ? "Copied!" : "Copy as SMS"}
            </button>
            <button
              onClick={onToggle}
              className="flex items-center gap-0.5 text-xs text-neutral-600 hover:text-neutral-900"
            >
              {open ? "Hide" : "Details"}
              <Chevron open={open} />
            </button>
          </div>
        </div>
        )}
      </div>

      {/* ============ SHARED expandable detail ============ */}
      {open && (
        <div className="border-t border-neutral-200 bg-neutral-50 p-4 space-y-4">
          {isCallback ? (
            <>
              <Field
                label="Date / time"
                value={fmtDateTimeTz(call.created_at)}
              />
              {call.recording_url && <Recording callId={call.id} />}
            </>
          ) : (
            <>
          <div className="hidden md:grid grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 text-sm">
            <Field label="Date / time" value={fmtDateTimeTz(call.created_at)} />
            {call.source && <Field label="Source" value={call.source} />}
            <Field label="Caller ID" value={call.from_number} />
            {j?.phone && !samePhone(j.phone, call.from_number) && (
              <Field label="Callback #" value={j.phone} />
            )}
            <Field label="Service" value={service} />
            <Field label="Property" value={property} />
            <Field label="Duration" value={fmtDuration(call.duration_sec)} />
            <Field
              label="Cost"
              value={call.cost != null ? `$${call.cost.toFixed(2)}` : null}
            />
            <div className="col-span-2 lg:col-span-3">
              <Field label="Address" value={j?.address} check={addrVerified} />
            </div>
            {j?.notes && (
              <div className="col-span-2 lg:col-span-3">
                <Field label="Notes" value={j.notes} />
              </div>
            )}
          </div>

          {/* Extra details the agent collected */}
          {detailEntries.length > 0 && (
            <div className="rounded-lg border border-neutral-200 bg-white p-3">
              <div className="text-xs uppercase tracking-wide text-neutral-400 mb-2">
                Collected details
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-sm">
                {detailEntries.map(([k, v]) => (
                  <Field key={k} label={titleize(k)} value={String(v)} />
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
                <span>
                  {call.status}
                  {call.ended_reason ? ` · ${call.ended_reason}` : ""}
                </span>
                <DeliveryPills job={j} />
              </div>
              <div className="hidden md:flex items-center gap-2">
                {canCallBack && (
                  <CallbackButton
                    callId={call.id}
                    clientNumber={clientNumber}
                    defaultNumber={defaultCallback}
                  />
                )}
                {canCallBack && (
                  <SendSmsButton
                    callId={call.id}
                    toNumber={clientNumber}
                    fromNumber={call.source_phone || call.to_number}
                  />
                )}
                <button
                  onClick={copy}
                  title={sms}
                  className="rounded-lg bg-black text-white text-sm px-3 py-1.5 whitespace-nowrap"
                >
                  {copied ? "Copied!" : "Copy as SMS"}
                </button>
              </div>
            </div>

            {call.recording_url && <Recording callId={call.id} />}

            {(call.transcript ||
              (call.messages && call.messages.length > 0)) && (
              <details className="text-sm">
                <summary className="cursor-pointer text-neutral-500">
                  Transcript
                </summary>
                <div className="mt-2 space-y-1">
                  {renderTranscriptTimeline(call.messages, call.transcript)}
                </div>
              </details>
            )}
          </div>
            </>
          )}
        </div>
      )}
    </li>
  );
}

// Audio player for a call recording, with playback-speed buttons.
const SPEEDS = [1, 1.25, 1.5, 2, 3];
function Recording({ callId }: { callId: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [rate, setRate] = useState(1);

  const setSpeed = (r: number) => {
    setRate(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
  };

  return (
    <div className="space-y-2">
      <audio
        ref={audioRef}
        controls
        preload="none"
        className="w-full"
        onLoadedMetadata={() => {
          if (audioRef.current) audioRef.current.playbackRate = rate;
        }}
      >
        <source src={`/api/recording/${callId}`} />
      </audio>
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-neutral-500">Speed</span>
        {SPEEDS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setSpeed(r)}
            className={`rounded px-2 py-0.5 text-xs transition-colors ${
              rate === r
                ? "bg-black text-white"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
            }`}
          >
            {r}x
          </button>
        ))}
      </div>
    </div>
  );
}

// Format seconds-from-call-start as m:ss for the transcript timeline.
function fmtClock(sec: number | null): string {
  if (sec == null || !isFinite(sec)) return "";
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Render the transcript with a timestamp on each line. Prefers the structured
// messages array (role + secondsFromStart) when present; falls back to the
// plain transcript string for calls recorded before messages were stored.
function renderTranscriptTimeline(
  messages:
    | { role: string | null; message: string; secondsFromStart: number | null }[]
    | null,
  transcript: string | null
) {
  if (!messages || messages.length === 0) {
    return transcript ? renderTranscript(transcript) : null;
  }
  const isAi = (role: string | null) =>
    !!role && /^(ai|bot|assistant|agent)$/i.test(role);
  return messages.map((m, i) => (
    <p
      key={i}
      className={`flex gap-2 whitespace-pre-wrap ${
        isAi(m.role) ? "text-blue-600" : "text-neutral-900"
      }`}
    >
      <span className="shrink-0 font-mono text-xs text-neutral-400 tabular-nums pt-0.5">
        {fmtClock(m.secondsFromStart)}
      </span>
      <span>{m.message}</span>
    </p>
  ));
}

// Render a Vapi transcript string with the AI's lines in blue and the
// caller's lines in black. Lines are prefixed "AI:" / "User:" (case-insensitive,
// also Bot/Assistant/Agent and Customer/Caller); continuation lines without a
// prefix inherit the previous speaker's color.
function renderTranscript(transcript: string) {
  const AI = /^(ai|bot|assistant|agent)\s*:/i;
  const USER = /^(user|customer|caller|human)\s*:/i;
  let lastRole: "ai" | "user" = "ai";
  return transcript.split(/\r?\n/).map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-1" aria-hidden />;
    if (AI.test(trimmed)) lastRole = "ai";
    else if (USER.test(trimmed)) lastRole = "user";
    return (
      <p
        key={i}
        className={`whitespace-pre-wrap ${
          lastRole === "ai" ? "text-blue-600" : "text-neutral-900"
        }`}
      >
        {line}
      </p>
    );
  });
}

function Kpi({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white shadow-sm p-4">
      <div className="text-xs uppercase tracking-wide text-neutral-400 whitespace-nowrap">
        {label}
      </div>
      <div className={`mt-1 text-2xl font-bold ${accent ?? "text-neutral-800"}`}>
        {value}
      </div>
    </div>
  );
}

function toCsv(calls: Call[]): string {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    "When",
    "Caller",
    "Callback",
    "Name",
    "Service",
    "Property",
    "Address",
    "Duration (s)",
    "Cost",
    "Status",
    "Spam",
    "Notes",
  ];
  const rows = calls.map((c) => {
    const j = c.jobs?.[0];
    const status = STATUS_LABELS[callStatus(c)];
    return [
      new Date(c.created_at).toISOString(),
      c.from_number ?? "",
      callbackOf(c) ?? "",
      j?.customer_name ?? "",
      titleize(j?.service_type),
      titleize(j?.property_type),
      j?.address ?? "",
      c.duration_sec ?? "",
      c.cost ?? "",
      status,
      c.spam ? "yes" : "",
      j?.notes ?? "",
    ]
      .map(esc)
      .join(",");
  });
  return [header.join(","), ...rows].join("\n");
}

// Multi-select status filter: a button that opens a checkbox menu, one box per
// status. All are checked by default; unchecking one hides those calls.
function StatusMenu({
  counts,
  visible,
  onChange,
}: {
  counts: Record<Status, number>;
  visible: Set<Status>;
  onChange: (next: Set<Status>) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close the menu when clicking anywhere outside it.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const allOn = STATUS_ORDER.every((sKey) => visible.has(sKey));
  const summary = allOn
    ? "All statuses"
    : STATUS_ORDER.filter((sKey) => visible.has(sKey))
        .map((sKey) => STATUS_LABELS[sKey])
        .join(", ") || "None shown";

  function toggle(sKey: Status) {
    const next = new Set(visible);
    if (next.has(sKey)) next.delete(sKey);
    else next.add(sKey);
    onChange(next);
  }

  return (
    <div ref={ref} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700"
      >
        <span className="truncate">{summary}</span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="absolute left-0 z-20 mt-1 w-full min-w-[13rem] rounded-lg border border-neutral-200 bg-white p-1 shadow-lg">
          {STATUS_ORDER.map((sKey) => (
            <label
              key={sKey}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-neutral-50"
            >
              <input
                type="checkbox"
                checked={visible.has(sKey)}
                onChange={() => toggle(sKey)}
                className="h-4 w-4 rounded border-neutral-300 accent-indigo-600"
              />
              <span className="flex-1 text-neutral-700">
                {STATUS_LABELS[sKey]}
              </span>
              <span className="tabular-nums text-xs text-neutral-400">
                {counts[sKey]}
              </span>
            </label>
          ))}
          <div className="mt-1 flex items-center justify-between border-t border-neutral-200 px-2 pt-1.5">
            <button
              type="button"
              onClick={() => onChange(new Set(STATUS_ORDER))}
              className="text-xs text-indigo-600 hover:underline"
            >
              Show all
            </button>
            <button
              type="button"
              onClick={() => onChange(new Set())}
              className="text-xs text-neutral-500 hover:underline"
            >
              Hide all
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CallsView({
  calls,
  businessName,
  defaultCallback,
}: {
  calls: Call[];
  businessName: string;
  defaultCallback?: string | null;
}) {
  const [q, setQ] = useState("");
  const [visibleStatuses, setVisibleStatuses] = useState<Set<Status>>(
    () => new Set(STATUS_ORDER)
  );
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  // Mobile only: collapse the stats + search + filters + actions behind a toggle
  // so the call list sits near the top. Always shown on desktop.
  const [showPanel, setShowPanel] = useState(false);

  function toggle(id: string) {
    setOpenIds((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  // How many times each caller (client number) has called in, keyed by
  // normalized last-10 digits. Outbound Callback rows are excluded so the
  // count reflects inbound calls only.
  const callerCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of calls) {
      if (c.source === "Callback") continue;
      const key = phoneKey(c.from_number);
      if (!key) continue;
      m.set(key, (m.get(key) ?? 0) + 1);
    }
    return m;
  }, [calls]);

  const kpis = useMemo(() => {
    const uniq = new Set(
      calls
        .map((c) => (c.from_number || "").replace(/\D/g, "").slice(-10))
        .filter(Boolean)
    );
    const withDur = calls.filter((c) => c.duration_sec);
    const totalSec = withDur.reduce((t, c) => t + (c.duration_sec ?? 0), 0);
    const avg = withDur.length ? Math.round(totalSec / withDur.length) : 0;
    return {
      total: calls.length,
      jobs: calls.filter((c) => !c.spam && c.jobs?.length > 0).length,
      unique: uniq.size,
      avg: fmtDuration(avg || null),
      spam: calls.filter((c) => c.spam).length,
      totalTime: fmtTotalDuration(totalSec),
    };
  }, [calls]);

  // Distinct sources in the data, with per-source counts, for the Source
  // dropdown. "All sources" is added in the UI.
  const sources = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of calls) {
      const s = c.source || "";
      if (!s) continue;
      map.set(s, (map.get(s) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [calls]);

  // Calls narrowed to the chosen source (before status/search). Status counts
  // and the list both build on this, so the numbers always match what's shown.
  const sourceScoped = useMemo(
    () =>
      sourceFilter === "all"
        ? calls
        : calls.filter((c) => (c.source || "") === sourceFilter),
    [calls, sourceFilter]
  );

  const counts = useMemo(() => {
    const c: Record<Status, number> = {
      new: 0,
      qualified: 0,
      out_of_scope: 0,
      callback: 0,
      spam: 0,
    };
    for (const call of sourceScoped) c[callStatus(call)]++;
    return c;
  }, [sourceScoped]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sourceScoped.filter((call) => {
      if (!visibleStatuses.has(callStatus(call))) return false;
      const j = call.jobs?.[0];
      if (!needle) return true;
      const hay = [
        j?.customer_name,
        call.from_number,
        j?.phone,
        titleize(j?.service_type),
        titleize(j?.property_type),
        j?.address,
        j?.notes,
        fmtTime(call.created_at),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [sourceScoped, q, visibleStatuses]);

  const allOpen =
    filtered.length > 0 && filtered.every((c) => openIds.has(c.id));

  function expandAll() {
    setOpenIds(new Set(filtered.map((c) => c.id)));
  }
  function collapseAll() {
    setOpenIds(new Set());
  }

  function exportCsv() {
    const blob = new Blob([toCsv(filtered)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "calls.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  // Ordered so a 2-column grid pairs them: Calls|Unique, Jobs|Spam, Avg|Total.
  const kpiItems: { label: string; value: string | number; accent?: string }[] =
    [
      { label: "Calls", value: kpis.total },
      { label: "Unique callers", value: kpis.unique },
      { label: "Jobs captured", value: kpis.jobs, accent: "text-emerald-600" },
      { label: "Spam", value: kpis.spam, accent: "text-rose-600" },
      { label: "Avg. duration", value: kpis.avg },
      { label: "Total time", value: kpis.totalTime },
    ];

  const ghostBtn =
    "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-100 whitespace-nowrap";

  return (
    <div className="space-y-5">
      {/* Mobile: toggle to show/hide stats + filters + actions */}
      <button
        onClick={() => setShowPanel((v) => !v)}
        className={`md:hidden flex w-full items-center justify-between ${ghostBtn}`}
      >
        <span>{showPanel ? "Hide stats & filters" : "Stats & filters"}</span>
        <Chevron open={showPanel} />
      </button>

      {/* Collapsible on mobile (via showPanel); always shown on desktop */}
      <div className={`${showPanel ? "" : "hidden"} md:block space-y-5`}>
      {/* KPIs — 2-per-row list on mobile, tiles on desktop */}
      <div className="md:hidden grid grid-cols-2 gap-2">
        {kpiItems.map((k) => (
          <div
            key={k.label}
            className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-white shadow-sm px-3 py-2"
          >
            <span className="text-sm text-neutral-500">{k.label}</span>
            <span
              className={`text-base font-semibold ${k.accent ?? "text-neutral-800"}`}
            >
              {k.value}
            </span>
          </div>
        ))}
      </div>
      <div className="hidden md:grid grid-cols-3 lg:grid-cols-6 gap-3">
        {kpiItems.map((k) => (
          <Kpi key={k.label} label={k.label} value={k.value} accent={k.accent} />
        ))}
      </div>

      {/* Search — own row */}
      <div className="relative w-full">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name, phone, service, address, notes…"
          className="w-full rounded-lg border border-neutral-300 bg-white pl-3 pr-8 py-2 text-sm"
        />
        {q && (
          <button
            onClick={() => setQ("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
          >
            ×
          </button>
        )}
      </div>

      {/* Status + Source — always one row, all widths */}
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-sm text-neutral-500">
          <span className="hidden sm:inline">Status</span>
          <StatusMenu
            counts={counts}
            visible={visibleStatuses}
            onChange={setVisibleStatuses}
          />
        </div>

        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-neutral-500">
          <span className="hidden sm:inline">Source</span>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700"
          >
            <option value="all">All sources ({calls.length})</option>
            {sources.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} ({s.count})
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Actions — Export on the left, Expand all on the right */}
      <div className="flex items-center justify-between gap-2">
        <button onClick={exportCsv} className={ghostBtn}>
          Export CSV
        </button>
        {filtered.length > 0 && (
          <button
            onClick={allOpen ? collapseAll : expandAll}
            className={ghostBtn}
          >
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>
      </div>

      {/* List */}
      {calls.length === 0 ? (
        <p className="text-neutral-500">
          No calls yet. When your Vapi number takes a call, it will appear here.
        </p>
      ) : filtered.length === 0 ? (
        <p className="text-neutral-500">No calls match your search or filter.</p>
      ) : (
        <ul className="space-y-3">
          {filtered.map((call) => (
            <CallCard
              key={call.id}
              call={call}
              businessName={businessName}
              defaultCallback={defaultCallback}
              repeatCount={callerCounts.get(phoneKey(call.from_number)) ?? 0}
              open={openIds.has(call.id)}
              onToggle={() => toggle(call.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
