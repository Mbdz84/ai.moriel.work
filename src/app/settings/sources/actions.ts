"use server";

import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase-server";
import { getActiveBusiness, isAdmin, isSuperAdmin } from "@/lib/tenant";
import { assignVapiAssistant, getVapiAssistantBusinessId } from "@/lib/vapi";

// Assign a Vapi assistant to a company (tenant) by stamping its
// metadata.businessId in Vapi — the source of truth for which company owns it.
// Super-admin only: tenants must not be able to claim or steal each other's
// assistants. We also refuse to reassign an assistant that already belongs to a
// company unless the caller is a super admin (which is the only role allowed
// here anyway) — the getVapiAssistantBusinessId check keeps the action honest
// even if the UI is bypassed.
export async function assignAssistant(formData: FormData) {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const superAdmin = await isSuperAdmin(supabase);
  if (!superAdmin) redirect("/dashboard");

  const assistantId = String(formData.get("assistant_id") ?? "").trim();
  const targetBusinessId = String(
    formData.get("target_business_id") ?? ""
  ).trim();
  if (!assistantId || !targetBusinessId) {
    redirect("/settings/sources");
  }

  // Verify the chosen company exists (defense-in-depth against a forged id).
  const { data: biz } = await supabase
    .from("businesses")
    .select("id")
    .eq("id", targetBusinessId)
    .maybeSingle();
  if (!biz) redirect("/settings/sources");

  // Idempotent: skip the Vapi round-trip if already owned by the target.
  const current = await getVapiAssistantBusinessId(assistantId);
  if (current !== targetBusinessId) {
    await assignVapiAssistant(assistantId, targetBusinessId);
  }

  redirect("/settings/sources?saved=1");
}

// Save per-source config. Each source (a Vapi assistant) carries its own
// brand label, agent name, outbound number, extra recipients, caller-SMS
// link, and spam-notify preference. Fields are keyed by assistant id
// ("field::<id>") so rows never misalign; extra numbers are collected with
// getAll (a dynamic list of inputs sharing one name).
export async function saveSources(formData: FormData) {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { businessId, active } = await getActiveBusiness(supabase);
  if (!businessId || !isAdmin(active?.role)) redirect("/dashboard");

  const ids = formData.getAll("assistant_id").map((v) => String(v)).filter(Boolean);
  const get = (field: string, id: string) =>
    String(formData.get(`${field}::${id}`) ?? "").trim();
  const bool = (field: string, id: string) =>
    formData.get(`${field}::${id}`) === "on";
  const numbers = (id: string) =>
    formData
      .getAll(`extra_sms_to::${id}`)
      .map((v) => String(v).trim())
      .filter(Boolean)
      .join(", ");

  // The API key field is left blank unless the admin is changing it, so keep
  // the stored key when no new value is submitted (one-time insert).
  const { data: existingCfg } = await supabase
    .from("sources")
    .select("assistant_id, extra_json_key, extra_json_url, extra_json_format")
    .eq("business_id", businessId);
  const keyByAssistant = new Map(
    (existingCfg ?? []).map((r) => [
      r.assistant_id as string,
      (r.extra_json_key as string | null) || "",
    ])
  );
  // The CRM URL/format inputs sit inside a card that renders `hidden` when the
  // toggle is off, so a save with the toggle loaded-off submits them blank.
  // Preserve the stored value on a blank submit (same protection the key has)
  // so one save can't wipe every source's CRM endpoint.
  const urlByAssistant = new Map(
    (existingCfg ?? []).map((r) => [
      r.assistant_id as string,
      (r.extra_json_url as string | null) || "",
    ])
  );
  const fmtByAssistant = new Map(
    (existingCfg ?? []).map((r) => [
      r.assistant_id as string,
      (r.extra_json_format as string | null) || "",
    ])
  );

  const rows = ids.map((assistant_id) => ({
    business_id: businessId,
    assistant_id,
    provider: "vapi",
    label: get("label", assistant_id),
    agent_name: get("agent_name", assistant_id) || null,
    from_number: get("from_number", assistant_id) || null,
    phone_number: get("phone_number", assistant_id) || null,
    extra_sms_to: numbers(assistant_id),
    extra_json_url:
      get("extra_json_url", assistant_id) ||
      (urlByAssistant.get(assistant_id) ?? ""),
    extra_json_enabled: bool("extra_json_enabled", assistant_id),
    extra_json_key:
      get("extra_json_key", assistant_id) ||
      (keyByAssistant.get(assistant_id) ?? ""),
    extra_json_format:
      get("extra_json_format", assistant_id) ||
      (fmtByAssistant.get(assistant_id) || "crm"),
    exclude_from_global: bool("exclude_from_global", assistant_id),
    notify_spam: bool("notify_spam", assistant_id),
    caller_sms_enabled: bool("caller_sms_enabled", assistant_id),
    caller_link: get("caller_link", assistant_id),
    caller_link_label: get("caller_link_label", assistant_id),
    caller_sms_template: get("caller_sms_template", assistant_id),
  }));

  if (rows.length) {
    await supabase
      .from("sources")
      .upsert(rows, { onConflict: "business_id,assistant_id" });
  }

  redirect("/settings/sources?saved=1");
}
