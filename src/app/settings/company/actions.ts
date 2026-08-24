"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createSupabaseServer } from "@/lib/supabase-server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { getActiveBusiness, isAdmin, isSuperAdmin } from "@/lib/tenant";

async function requireAdmin() {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { businessId, active } = await getActiveBusiness(supabase);
  if (!businessId || !isAdmin(active?.role)) redirect("/dashboard");
  return { supabase, businessId, userId: user.id };
}

// Stricter gate for account-level destructive actions: platform super admin.
async function requireSuper() {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { businessId } = await getActiveBusiness(supabase);
  if (!businessId) redirect("/dashboard");
  if (!(await isSuperAdmin(supabase))) redirect("/settings/company");
  return { supabase, businessId, userId: user.id };
}

export async function updateCompany(formData: FormData) {
  const { supabase, businessId } = await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const companyId = String(formData.get("company_id") ?? "").trim();
  // Default number to ring when returning a call from the dashboard.
  const callbackNumber = String(formData.get("callback_number") ?? "").trim();

  const { error } = await supabase
    .from("businesses")
    .update({ name, company_id: companyId, callback_number: callbackNumber })
    .eq("id", businessId);

  redirect(
    `/settings/company?saved=${error ? "err" : "1"}${
      error ? `&msg=${encodeURIComponent(error.message)}` : ""
    }`
  );
}

export async function addUser(formData: FormData) {
  const { businessId } = await requireAdmin();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "viewer");

  const admin = createSupabaseAdmin();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error || !data.user) {
    redirect(
      `/settings/company?saved=err&msg=${encodeURIComponent(
        error?.message ?? "could not create user"
      )}`
    );
  }

  const { error: memErr } = await admin.from("memberships").insert({
    business_id: businessId,
    user_id: data.user.id,
    role: role === "admin" ? "admin" : "viewer",
  });

  redirect(
    `/settings/company?saved=${memErr ? "err" : "user"}${
      memErr ? `&msg=${encodeURIComponent(memErr.message)}` : ""
    }`
  );
}

export async function removeUser(formData: FormData) {
  const { supabase, businessId, userId } = await requireAdmin();
  const target = String(formData.get("user_id") ?? "");
  if (!target) redirect("/settings/company");

  const isSuper = await isSuperAdmin(supabase);
  // Regular admins can't remove themselves; super admins can remove anyone.
  if (target === userId && !isSuper) {
    redirect(
      `/settings/company?saved=err&msg=${encodeURIComponent(
        "You can't remove yourself from the team."
      )}`
    );
  }

  const admin = createSupabaseAdmin();
  await admin
    .from("memberships")
    .delete()
    .eq("business_id", businessId)
    .eq("user_id", target);

  // If a super admin removed their own membership, re-scope cleanly.
  if (target === userId) {
    const store = await cookies();
    store.delete("active_business");
    redirect("/dashboard");
  }
  redirect("/settings/company?saved=removed");
}

// Super-admin only: permanently delete a user's login (auth account). Cascades
// to their memberships everywhere. Irreversible.
export async function deleteLogin(formData: FormData) {
  const { userId } = await requireSuper();
  const target = String(formData.get("user_id") ?? "");
  if (!target) redirect("/settings/company");

  const admin = createSupabaseAdmin();
  const { error } = await admin.auth.admin.deleteUser(target);
  if (error) {
    redirect(
      `/settings/company?saved=err&msg=${encodeURIComponent(error.message)}`
    );
  }

  // Deleting your own login ends your session — send to login.
  if (target === userId) {
    const store = await cookies();
    store.delete("active_business");
    redirect("/login");
  }
  redirect("/settings/company?saved=login_deleted");
}

// ---- Super-admin: disable / re-enable / delete the active company ----

export async function disableAccount() {
  const { businessId } = await requireSuper();
  const admin = createSupabaseAdmin();
  const { error } = await admin
    .from("businesses")
    .update({ disabled: true, disabled_at: new Date().toISOString() })
    .eq("id", businessId);
  redirect(
    `/settings/company?saved=${error ? "err" : "disabled"}${
      error ? `&msg=${encodeURIComponent(error.message)}` : ""
    }`
  );
}

export async function enableAccount() {
  const { businessId } = await requireSuper();
  const admin = createSupabaseAdmin();
  const { error } = await admin
    .from("businesses")
    .update({ disabled: false, disabled_at: null })
    .eq("id", businessId);
  redirect(
    `/settings/company?saved=${error ? "err" : "enabled"}${
      error ? `&msg=${encodeURIComponent(error.message)}` : ""
    }`
  );
}

export async function deleteAccount(formData: FormData) {
  const { businessId } = await requireSuper();
  const confirmName = String(formData.get("confirm_name") ?? "").trim();

  const admin = createSupabaseAdmin();
  const { data: biz } = await admin
    .from("businesses")
    .select("name")
    .eq("id", businessId)
    .maybeSingle();
  const name = (biz?.name as string | null)?.trim() ?? "";

  // Re-validate the type-to-confirm server-side.
  if (!name || confirmName !== name) {
    redirect(
      `/settings/company?saved=err&msg=${encodeURIComponent(
        "Confirmation name did not match. Nothing was deleted."
      )}`
    );
  }

  // Cascade removes calls, jobs, sources, dispatch_targets, credentials,
  // agents, and memberships. Login users are left intact.
  const { error } = await admin.from("businesses").delete().eq("id", businessId);
  if (error) {
    redirect(
      `/settings/company?saved=err&msg=${encodeURIComponent(error.message)}`
    );
  }

  // Clear the active-company cookie so the next page re-scopes cleanly.
  const store = await cookies();
  store.delete("active_business");
  redirect("/dashboard");
}
