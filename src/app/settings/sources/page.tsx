import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase-server";
import { getActiveBusiness, isAdmin } from "@/lib/tenant";
import { listVapiAssistants, getAssistantPhoneNumbers } from "@/lib/vapi";
import { listTwilioNumbers } from "@/lib/twilio";
import SettingsNav from "@/components/SettingsNav";
import SourceCard, { type SourceCfg } from "@/components/SourceCard";
import { saveSources } from "./actions";

export default async function SourcesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { businessId, active } = await getActiveBusiness(supabase);
  if (!businessId) redirect("/dashboard");
  if (!isAdmin(active?.role)) redirect("/dashboard");

  // Voice agents from Vapi.
  const [vapiAgents, vapiPhones] = await Promise.all([
    listVapiAssistants(),
    getAssistantPhoneNumbers(),
  ]);
  const assistants = vapiAgents.map((a) => ({ ...a, platform: "vapi" as const }));
  const phoneByAssistant = vapiPhones;

  const { data: existing } = await supabase
    .from("sources")
    .select(
      "assistant_id, label, agent_name, from_number, extra_sms_to, extra_json_url, extra_json_enabled, extra_json_key, extra_json_format, exclude_from_global, notify_spam, caller_sms_enabled, caller_link, caller_link_label, caller_sms_template"
    )
    .eq("business_id", businessId);
  // Never send the raw API key to the browser — only whether one is set and
  // its last 5 characters, for a masked display in the source card.
  const cfgFor = new Map<string, SourceCfg>(
    (
      (existing ?? []) as Array<
        Omit<SourceCfg, "extra_json_key_set" | "extra_json_key_last5"> & {
          assistant_id: string;
          extra_json_key?: string | null;
        }
      >
    ).map((r) => {
      const { extra_json_key, assistant_id, ...rest } = r;
      const key = extra_json_key || "";
      return [
        assistant_id,
        {
          ...rest,
          extra_json_key_set: key.length > 0,
          extra_json_key_last5: key ? key.slice(-5) : "",
        },
      ];
    })
  );

  const { data: cred } = await supabase
    .from("credentials")
    .select(
      "twilio_number, twilio_account_sid, twilio_api_key_sid, twilio_api_key_secret, twilio_auth_token"
    )
    .eq("business_id", businessId)
    .maybeSingle();
  const accountNumber = (cred?.twilio_number as string | null) || "";
  const twilioNumbers = await listTwilioNumbers({
    accountSid: (cred?.twilio_account_sid as string | null) ?? undefined,
    keySid: (cred?.twilio_api_key_sid as string | null) ?? undefined,
    keySecret: (cred?.twilio_api_key_secret as string | null) ?? undefined,
    authToken: (cred?.twilio_auth_token as string | null) ?? undefined,
  });

  return (
    <main className="mx-auto w-full max-w-[1100px] p-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-neutral-800">Sources</h1>
        <SettingsNav active="sources" admin={true} />
      </div>

      <p className="text-sm text-neutral-500">
        Each source is one Vapi voice agent. Its
        prompt, voice, and behavior are managed on that platform &mdash; here you
        set how its calls are
        routed: the brand it represents, the name it signs texts with, the number
        it texts from, who gets notified, and whether it texts the caller a link.
      </p>

      {saved && (
        <p className="rounded bg-green-50 text-green-700 text-sm px-3 py-2">
          Saved.
        </p>
      )}

      {assistants.length === 0 ? (
        <p className="rounded bg-amber-50 text-amber-700 text-sm px-3 py-2">
          No assistants found. Make sure VAPI_API_KEY is set on the server.
        </p>
      ) : (
        <form action={saveSources} className="space-y-4">
          <div className="space-y-4">
            {assistants.map((a) => (
              <SourceCard
                key={`${a.platform}:${a.id}`}
                assistant={a}
                platform={a.platform}
                cfg={cfgFor.get(a.id)}
                accountNumber={accountNumber}
                assignedNumber={phoneByAssistant[a.id]?.number || ""}
                assignedProvider={phoneByAssistant[a.id]?.provider || ""}
                twilioNumbers={twilioNumbers}
              />
            ))}
          </div>
          <button
            type="submit"
            className="rounded bg-black text-white px-4 py-2 text-sm"
          >
            Save sources
          </button>
        </form>
      )}
    </main>
  );
}
