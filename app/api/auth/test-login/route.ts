import { NextRequest, NextResponse } from "next/server";
import { publicOrigin } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

// Test login bypass — only active when ENABLE_TEST_AUTH=true in server env.
// Lets internal team sign in without Google OAuth for testing.
export async function POST(req: NextRequest) {
  if (process.env.ENABLE_TEST_AUTH !== "true") {
    return NextResponse.json({ error: "Test auth not enabled" }, { status: 403 });
  }

  const { email, password } = await req.json().catch(() => ({}));
  if (!email || !password) {
    return NextResponse.json({ error: "email and password required" }, { status: 400 });
  }

  // Sign in via standard password auth (requires email+password enabled in Supabase)
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    const hint = error.message.includes("Email logins are disabled")
      ? "Enable Email/Password in Supabase Auth → Providers, then try again."
      : error.message.includes("Invalid login credentials")
      ? "Wrong email or password."
      : error.message;
    return NextResponse.json({ error: hint }, { status: 401 });
  }

  return NextResponse.json({ ok: true, redirectTo: `${publicOrigin()}/home`, userId: data.user?.id });
}
