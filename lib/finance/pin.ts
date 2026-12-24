import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checkPin, hashPin, lockMinutes, makeUnlock, readUnlock, UNLOCK_MS, FREE_TRIES } from "./pin-core";

const COOKIE = "money_unlock";
const FRESH_SIGN_IN_MS = 10 * 60_000;

function secret(): string {
  const s = process.env.FINANCE_PIN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("No server secret for the finance PIN");
  return s;
}

interface PinRow { user_id: string; hash: string | null; salt: string | null; source: "set" | "legacy"; failed: number; locked_until: string | null; version: string }

const pins = () => (createServiceClient() as any).schema("hub").from("finance_pins"); // eslint-disable-line @typescript-eslint/no-explicit-any
const prefs = () => (createServiceClient() as any).schema("hub").from("preferences"); // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * The person's PIN record. Throws if it can't be read: callers treat that as
 * locked, never as "no PIN".
 *
 * The old plain-text PIN moves over by itself the first time it's seen. Until
 * this version is the live site, the old column is left alone, because the live
 * site still reads it; in production it is then erased.
 */
const loadPin = cache(async (userId: string): Promise<PinRow | null> => {
  const [{ data: row, error }, { data: old, error: oldError }] = await Promise.all([
    pins().select("*").eq("user_id", userId).maybeSingle(), // scoping-ok: user-scoped read
    prefs().select("finance_pin").eq("user_id", userId).maybeSingle(), // scoping-ok: user-scoped read
  ]);
  if (error || oldError) throw new Error(`finance PIN unavailable: ${(error ?? oldError).code}`);
  const legacy = (old?.finance_pin as string | null | undefined) || null;
  if (!legacy) return row ?? null;

  let current = row as PinRow | null;
  const live = process.env.VERCEL_ENV === "production";
  // A PIN changed on the old site after it was first copied is the newer one.
  const stale = current?.source === "legacy" && live && !(current.hash && await checkPin(legacy, current.salt!, current.hash, secret()));
  if (!current || stale) {
    const next = { user_id: userId, ...(await hashPin(legacy, secret())), source: "legacy", failed: current?.failed ?? 0, version: randomUUID(), updated_at: new Date().toISOString() };
    // Two tabs can arrive together; the first copy wins and both read it back.
    const { error: e } = await pins().upsert(next, { onConflict: "user_id", ignoreDuplicates: !stale });
    if (e) throw new Error(`finance PIN could not be moved: ${e.code}`);
    const { data, error: e2 } = await pins().select("*").eq("user_id", userId).single(); // scoping-ok: user-scoped read
    if (e2) throw new Error(`finance PIN unavailable: ${e2.code}`);
    current = data as PinRow;
  }
  if (live) {
    await prefs().update({ finance_pin: null }).eq("user_id", userId);
    await pins().update({ source: "set" }).eq("user_id", userId);
  }
  return current;
});

/** Who is asking, and which sign-in this is, from the verified token. */
async function session(): Promise<{ userId: string; sessionId: string; signedInAt: number } | null> {
  const { data } = await (await createClient()).auth.getClaims();
  const c = data?.claims as { sub?: string; session_id?: string; amr?: { timestamp?: number }[] } | undefined;
  if (!c?.sub) return null;
  return { userId: c.sub, sessionId: c.session_id ?? "", signedInAt: Math.max(0, ...(Array.isArray(c.amr) ? c.amr.map((a) => a.timestamp ?? 0) : [])) * 1000 };
}

export interface PinStatus { hasPin: boolean; locked: boolean; /** Milliseconds until it closes by itself; null when locked or there is no PIN. */ left: number | null; waitUntil: string | null; unavailable?: boolean }

export const pinStatus = cache(async (userId: string): Promise<PinStatus> => {
  try {
    const row = await loadPin(userId);
    if (!row?.hash) return { hasPin: false, locked: false, left: null, waitUntil: null };
    const s = await session();
    const until = s && s.userId === userId
      ? readUnlock((await cookies()).get(COOKIE)?.value, { userId, sessionId: s.sessionId, version: row.version }, Date.now(), secret()) : null;
    const wait = row.locked_until && Date.parse(row.locked_until) > Date.now() ? row.locked_until : null;
    return { hasPin: true, locked: until === null, left: until === null ? null : until - Date.now(), waitUntil: wait };
  } catch (e) {
    console.error("[finance-pin]", e instanceof Error ? e.message : "unavailable");
    return { hasPin: true, locked: true, left: null, waitUntil: null, unavailable: true };
  }
});

/** The one question every finance page, action and route asks. */
export const financeLocked = async (userId: string) => (await pinStatus(userId)).locked;

/** For API routes: the reply to send when Money is locked, or null to go on. */
export async function lockedResponse(userId: string): Promise<Response | null> {
  return (await financeLocked(userId)) ? Response.json({ error: "Money is locked. Open Money and enter your PIN." }, { status: 423 }) : null;
}

async function openUnlock(userId: string, sessionId: string, version: string) {
  (await cookies()).set(COOKIE, makeUnlock({ userId, sessionId, version }, Date.now(), secret()), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: UNLOCK_MS / 1000,
  });
}

type Tried = { ok: true; row: PinRow } | { ok: false; error: string; waitUntil?: string };

/**
 * One try at the PIN. The try is counted before it is checked, and only if
 * nobody else has counted one since it was read, so a burst of guesses sent at
 * once still gets one check each and hits the limit.
 */
async function tryPin(userId: string, pin: string): Promise<Tried> {
  const row = await loadPin(userId);
  if (!row?.hash || !row.salt) return { ok: false, error: "There’s no PIN to check." };
  if (row.locked_until && Date.parse(row.locked_until) > Date.now()) return { ok: false, error: "Too many wrong tries.", waitUntil: row.locked_until };
  const failed = row.failed + 1, mins = lockMinutes(failed);
  const locked_until = mins ? new Date(Date.now() + mins * 60_000).toISOString() : null;
  const { data: counted, error } = await pins().update({ failed, locked_until }).eq("user_id", userId).eq("failed", row.failed).eq("version", row.version).select("user_id");
  if (error || !counted?.length) return { ok: false, error: "That didn’t go through. Try again." };
  if (!/^\d{4,6}$/.test(pin) || !(await checkPin(pin, row.salt, row.hash, secret()))) {
    const left = FREE_TRIES - failed;
    return { ok: false, error: left > 0 ? `That’s not it. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong tries.", waitUntil: locked_until ?? undefined };
  }
  await pins().update({ failed: 0, locked_until: null }).eq("user_id", userId);
  return { ok: true, row };
}

export async function unlock(pin: string): Promise<{ ok?: true; error?: string; waitUntil?: string }> {
  const s = await session();
  if (!s) return { error: "You’re signed out. Sign in again." };
  const t = await tryPin(s.userId, pin);
  if (!t.ok) return { error: t.error, waitUntil: t.waitUntil };
  await openUnlock(s.userId, s.sessionId, t.row.version);
  return { ok: true };
}

/** Keeps Money open while it's in use. Never opens it once it has closed. */
export async function extend(): Promise<{ left: number | null }> {
  const s = await session();
  if (!s) return { left: null };
  const row = await loadPin(s.userId).catch(() => null);
  if (!row?.hash) return { left: null };
  if (readUnlock((await cookies()).get(COOKIE)?.value, { ...s, version: row.version }, Date.now(), secret()) === null) return { left: null };
  await openUnlock(s.userId, s.sessionId, row.version);
  return { left: UNLOCK_MS };
}

export async function lockNow() { (await cookies()).delete(COOKIE); }

/**
 * Set, change or remove (`next: null`) the PIN. An existing PIN has to be given
 * first, unless the person has just signed in again to replace a forgotten one.
 */
export async function writePin(next: string | null, current: string | null, forgot = false): Promise<{ ok?: true; error?: string; waitUntil?: string }> {
  const s = await session();
  if (!s) return { error: "You’re signed out. Sign in again." };
  const row = await loadPin(s.userId);
  if (row?.hash) {
    if (forgot) {
      if (Date.now() - s.signedInAt > FRESH_SIGN_IN_MS) return { error: "Sign in again first, then choose a new PIN within 10 minutes." };
    } else {
      const t = await tryPin(s.userId, current ?? "");
      if (!t.ok) return { error: t.error, waitUntil: t.waitUntil };
    }
  }
  const version = randomUUID();
  const { error } = await pins().upsert({
    user_id: s.userId, ...(next ? await hashPin(next, secret()) : { hash: null, salt: null }),
    source: "set", failed: 0, locked_until: null, version, updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) return { error: "That didn’t save. Try again." };
  if (next) await openUnlock(s.userId, s.sessionId, version); else await lockNow();
  return { ok: true };
}

export async function justSignedIn(): Promise<boolean> {
  const s = await session();
  return !!s && Date.now() - s.signedInAt <= FRESH_SIGN_IN_MS;
}
