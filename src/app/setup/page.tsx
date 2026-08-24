import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase-server";
import { isSuperAdmin } from "@/lib/tenant";
import SetupForm from "@/components/SetupForm";

export default async function SetupPage() {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Creating/adding a company is a super-admin-only action. Everyone else is
  // provisioned into a company by the platform, so send them to the dashboard.
  if (!(await isSuperAdmin(supabase))) redirect("/dashboard");

  // Reachable only by super admins, to add another company.
  return (
    <main className="min-h-screen flex items-center justify-center p-8">
      <div className="w-full max-w-sm space-y-4">
        <div>
          <h1 className="text-2xl font-bold">Finish setup</h1>
          <p className="text-sm text-neutral-500">
            Create your company to start receiving calls.
          </p>
        </div>
        <SetupForm />
      </div>
    </main>
  );
}
