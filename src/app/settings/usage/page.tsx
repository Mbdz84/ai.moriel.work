import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase-server";
import { getActiveBusiness, isAdmin } from "@/lib/tenant";
import { computeRange } from "@/lib/date-range";
import SettingsNav from "@/components/SettingsNav";
import RangePicker from "@/components/RangePicker";

type Row = {
  from_number: string | null;
  cost: number | null;
  duration_sec: number | null;
  created_at: string;
};

// Twilio telephony is billed separately from Vapi (we bring our own number),
// so it never appears in the Vapi `cost`. Estimate it from talk time: Twilio
// bills per started minute. Our call flow can have TWO metered legs of roughly
// equal duration — the inbound PSTN leg (caller -> Twilio number) and, if we
// bridge to Vapi with <Dial><Sip>, the outbound SIP leg (Twilio -> Vapi). Both
// rates are configurable and summed; check your Twilio console usage for a real
// call to set them (a single Elastic SIP Trunking origination charge would go
// entirely in the inbound rate with the SIP rate left at 0).
const TWILIO_INBOUND_RATE_PER_MIN =
  Number(process.env.TWILIO_INBOUND_RATE_PER_MIN) || 0.0085;
// Outbound SIP leg to Vapi. Default 0 so nothing changes until it's set to the
// real per-minute rate from your Twilio bill.
const TWILIO_SIP_RATE_PER_MIN =
  Number(process.env.TWILIO_SIP_RATE_PER_MIN) || 0;
const TWILIO_RATE_PER_MIN =
  TWILIO_INBOUND_RATE_PER_MIN + TWILIO_SIP_RATE_PER_MIN;

function twilioCost(sec: number | null) {
  if (!sec || sec <= 0) return 0;
  return Math.ceil(sec / 60) * TWILIO_RATE_PER_MIN;
}

function usd(n: number) {
  return `$${n.toFixed(2)}`;
}
function fmtTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
function mins(s: number | null) {
  if (!s) return "—";
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default async function UsagePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const supabase = await createSupabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { businessId, active } = await getActiveBusiness(supabase);
  if (!businessId) redirect("/dashboard");
  if (!isAdmin(active?.role)) redirect("/dashboard");

  const range =
    sp.from && sp.to
      ? { start: new Date(sp.from), end: new Date(sp.to) }
      : computeRange(sp.range ?? "this_month");

  const { data } = await supabase
    .from("calls")
    .select("from_number, cost, duration_sec, created_at")
    .eq("business_id", businessId)
    .gte("created_at", range.start.toISOString())
    .lte("created_at", range.end.toISOString())
    .order("created_at", { ascending: false })
    .limit(1000);

  const rows = (data ?? []) as Row[];
  const calls = rows.length;
  const vapiCost = rows.reduce((t, r) => t + (r.cost ?? 0), 0);
  const twilioTotal = rows.reduce((t, r) => t + twilioCost(r.duration_sec), 0);
  const totalCost = vapiCost + twilioTotal;
  const totalSec = rows.reduce((t, r) => t + (r.duration_sec ?? 0), 0);

  const card = "rounded-xl border border-neutral-200 bg-white shadow-sm p-4";
  const miniCard =
    "rounded-xl border border-neutral-200 bg-white shadow-sm px-4 py-3";

  return (
    <main className="mx-auto w-full max-w-[1100px] p-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-neutral-800">Usage</h1>
        <SettingsNav active="usage" admin={true} />
      </div>

      <div className="flex items-center justify-between">
        {active && (
          <p className="text-sm text-neutral-500">
            {active.name} · {active.company_id}
          </p>
        )}
        <RangePicker />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-neutral-400">
            Calls
          </div>
          <div className="mt-1 text-2xl font-bold text-neutral-800">{calls}</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-neutral-400">
            Total cost
          </div>
          <div className="mt-1 text-2xl font-bold text-indigo-600">
            {usd(totalCost)}
          </div>
          {/* Vapi + Twilio breakdown */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className={miniCard}>
              <div className="text-[10px] uppercase tracking-wide text-neutral-400">
                Vapi
              </div>
              <div className="mt-0.5 text-base font-semibold text-neutral-800">
                {usd(vapiCost)}
              </div>
            </div>
            <div className={miniCard}>
              <div className="text-[10px] uppercase tracking-wide text-neutral-400">
                Twilio
              </div>
              <div className="mt-0.5 text-base font-semibold text-neutral-800">
                {usd(twilioTotal)}
              </div>
            </div>
          </div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-neutral-400">
            Talk time
          </div>
          <div className="mt-1 text-2xl font-bold text-neutral-800">
            {Math.round(totalSec / 60)}m
          </div>
        </div>
      </div>

      <p className="text-xs text-neutral-500">
        Vapi cost is the raw usage Vapi reports per call. Twilio cost is an
        estimate from talk time at {usd(TWILIO_RATE_PER_MIN)}/min (inbound{" "}
        {usd(TWILIO_INBOUND_RATE_PER_MIN)} + SIP {usd(TWILIO_SIP_RATE_PER_MIN)};
        set TWILIO_INBOUND_RATE_PER_MIN / TWILIO_SIP_RATE_PER_MIN to change). Add
        your markup when billing clients.
      </p>

      <section className="space-y-2">
        <h2 className="font-semibold text-neutral-800">Calls in range</h2>
        <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-left text-neutral-400 border-b border-neutral-200">
                <th className="py-2 px-4 font-medium">When</th>
                <th className="py-2 px-4 font-medium">Caller</th>
                <th className="py-2 px-4 font-medium">Duration</th>
                <th className="py-2 px-4 font-medium text-right">Vapi cost</th>
                <th className="py-2 px-4 font-medium text-right">Twilio cost</th>
                <th className="py-2 px-4 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 50).map((r, i) => (
                <tr key={i} className="border-b border-neutral-100 last:border-0">
                  <td className="py-2 px-4">{fmtTime(r.created_at)}</td>
                  <td className="py-2 px-4">{r.from_number || "—"}</td>
                  <td className="py-2 px-4">{mins(r.duration_sec)}</td>
                  <td className="py-2 px-4 text-right">
                    {r.cost != null ? usd(r.cost) : "—"}
                  </td>
                  <td className="py-2 px-4 text-right">
                    {r.duration_sec ? usd(twilioCost(r.duration_sec)) : "—"}
                  </td>
                  <td className="py-2 px-4 text-right font-medium text-neutral-800">
                    {usd((r.cost ?? 0) + twilioCost(r.duration_sec))}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 px-4 text-neutral-500">
                    No calls in this range.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
