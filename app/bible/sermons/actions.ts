"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fromKey } from "@/lib/scripture";

export interface SermonInput {
  title: string; speaker: string; church: string; preached_on: string;
  passages: string[]; notes: string; action: string; link: string;
}

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.slice(0, n) : "");
const UUID = /^[0-9a-f-]{36}$/i;

function tidy(i: SermonInput) {
  const link = clip(i.link, 500).trim();
  return {
    title: clip(i.title, 200), speaker: clip(i.speaker, 120), church: clip(i.church, 160),
    preached_on: /^\d{4}-\d{2}-\d{2}$/.test(i.preached_on) ? i.preached_on : new Date().toISOString().slice(0, 10),
    // Only passages that exist are stored, so a key can always be opened later.
    passages: (Array.isArray(i.passages) ? i.passages : []).filter((k) => typeof k === "string" && fromKey(k)).slice(0, 60),
    notes: clip(i.notes, 60_000), action: clip(i.action, 1000),
    link: /^https?:\/\//i.test(link) ? link : "",
    updated_at: new Date().toISOString(),
  };
}

/** Saves through the caller's own session, so row-level security decides whose row it is. */
export async function saveSermon(id: string | null, input: SermonInput): Promise<{ id?: string; error?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "You’re signed out. Sign in again to save." };
  if (id && !UUID.test(id)) return { error: "These notes couldn’t be found." };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const table = (supabase as any).schema("bible").from("sermons");
  const row = tidy(input);
  const { data, error } = id
    ? await table.update(row).eq("id", id).eq("user_id", user.id).select("id").maybeSingle()
    : await table.insert({ ...row, user_id: user.id }).select("id").single();
  if (error || !data) {
    console.error("[sermons] save failed", error?.code);
    return { error: "These notes didn’t save. They’re kept on this device." };
  }
  revalidatePath("/bible/sermons");
  return { id: data.id as string };
}

export async function deleteSermon(id: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !UUID.test(id)) return { error: "These notes couldn’t be deleted." };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).schema("bible").from("sermons").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { error: "These notes couldn’t be deleted. Try again." };
  revalidatePath("/bible/sermons");
  return {};
}
