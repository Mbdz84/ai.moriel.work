import { type NextRequest, NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase-server";

// Handles the redirect from a Supabase email link (password recovery, etc.).
// Exchanges the PKCE `code` for a session, then forwards to `next`.
// On any failure we send the user to /reset-password, which detects the
// missing session and prompts them to request a fresh link.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/dashboard";
  const fallback = `${origin}/reset-password`;

  if (code) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(fallback);
}
