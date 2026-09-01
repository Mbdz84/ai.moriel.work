import { redirect } from "next/navigation";
import Link from "next/link";
import { createSupabaseServer } from "@/lib/supabase-server";
import { getActiveBusiness, isSuperAdmin } from "@/lib/tenant";
import { computeRange } from "@/lib/date-range";
import AutoRefresh from "@/components/AutoRefresh";
import RangePicker from "@/components/RangePicker";
import CallsView, { type Call } from "@/components/CallsView";

export default async function DashboardPage({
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
  const business = active
    ? { name: active.name, company_id: active.company_id }
    : undefined;

  if (!businessId) {
    return (
      <main className="mx-auto w-full max-w-[1100px] p-8">
        <p className="text-amber-600">
          No company linked to your account.{" "}
          <Link href="/setup" className="underline">
            Finish setup
          </Link>
          .
        </p>
      </main>
    );
  }

  // Disabled account: lock out everyone except platform super admins.
  if (active?.disabled && !(await isSuperAdmin(supabase))) {
    return (
      <main className="mx-auto w-full max-w-[1100px] p-8">
        <div className="rounded-lg border border-rose-300 bg-rose-50 p-6 space-y-2">
          <h1 className="text-xl font-bold text-rose-700">Account disabled</h1>
          <p className="text-sm text-rose-700/90">
            {business?.name ? `${business.name} ` : "This account "}
            has been disabled. Please contact your administrator to restore
            access.
          </p>
        </div>
      </main>
    );
  }

  const range =
    sp.from && sp.to
      ? { start: new Date(sp.from), end: new Date(sp.to) }
      : computeRange(sp.range ?? "last_7_days");

  const { data: calls } = await supabase
    .from("calls")
    .select(
      "id, assistant_id, from_number, to_number, duration_sec, cost, status, ended_reason, recording_url, transcript, messages, created_at, spam, source, jobs(*)"
    )
    .eq("business_id", businessId)
    .gte("created_at", range.start.toISOString())
    .lte("created_at", range.end.toISOString())
    .order("created_at", { ascending: false })
    .limit(200);

  const rowsRaw = (calls ?? []) as (Call & { assistant_id?: string | null })[];

  // Map each source (by assistant_id) to the number we text from — the
  // source's outbound SMS number, else its inbound line. Used to prefill the
  // "From" in the Send SMS dialog so it shows the source's own number.
  const { data: sourceRows } = await supabase
    .from("sources")
    .select("assistant_id, from_number, phone_number")
    .eq("business_id", businessId);
  const sourceNumberByAssistant = new Map<string, string>();
  for (const sr of (sourceRows ?? []) as {
    assistant_id: string | null;
    from_number: string | null;
    phone_number: string | null;
  }[]) {
    if (!sr.assistant_id) continue;
    const num = sr.from_number || sr.phone_number;
    if (num) sourceNumberByAssistant.set(sr.assistant_id, num);
  }
  const rows: Call[] = rowsRaw.map((r) => ({
    ...r,
    source_phone: r.assistant_id
      ? sourceNumberByAssistant.get(r.assistant_id) ?? null
      : null,
  }));

  // Default number to ring when returning a call (set on Company settings).
  const { data: biz } = await supabase
    .from("businesses")
    .select("callback_number")
    .eq("id", businessId)
    .maybeSingle();
  const defaultCallback =
    (biz as { callback_number?: string | null } | null)?.callback_number ?? "";

  return (
    <main className="mx-auto w-full max-w-[1100px] px-[5px] py-4 md:p-8 space-y-6">
      <AutoRefresh seconds={15} />

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h1 className="text-2xl font-bold text-neutral-800">
          Calls{business?.name ? ` ${business.name}` : ""}
        </h1>
        <div className="self-start md:self-auto">
          <RangePicker />
        </div>
      </div>

      <CallsView
        calls={rows}
        businessName={business?.name ?? ""}
        defaultCallback={defaultCallback}
      />
    </main>
  );
}
