"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Story } from "@/lib/news-sections";

/** Saves or unsaves a story in the caller's own session, so RLS decides whose it is. */
export async function toggleSaved(story: Pick<Story, "headline" | "summary" | "source" | "url">, save: boolean): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "You’re signed out. Sign in again to save." };
  if (typeof story?.url !== "string" || !/^https?:\/\//i.test(story.url) || story.url.length > 1000) return { error: "This story couldn’t be saved." };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = (supabase as any).schema("hub").from("saved_news");
  const { error } = save
    ? await t.upsert({ user_id: user.id, url: story.url, headline: String(story.headline).slice(0, 200), source: String(story.source ?? "").slice(0, 80), summary: String(story.summary ?? "").slice(0, 500) }, { onConflict: "user_id,url" })
    : await t.delete().eq("user_id", user.id).eq("url", story.url);
  if (error) return { error: "That didn’t save. Try again." };
  revalidatePath("/news");
  return {};
}
