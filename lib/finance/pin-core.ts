// The parts of the finance PIN with no I/O, so they can be tested directly.
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const UNLOCK_MS = 15 * 60_000;
export const FREE_TRIES = 5;

/** Separate keys for separate jobs, all from one server-only secret. */
const key = (secret: string, use: string) => createHmac("sha256", secret).update(`finance-pin:${use}`).digest();

// A short PIN has few possibilities, so a hash alone could be guessed offline by
// anyone who copied the table. Keying it first means the table is not enough.
const stretch = (pin: string, salt: string, secret: string) => new Promise<Buffer>((ok, no) =>
  scrypt(createHmac("sha256", key(secret, "hash")).update(pin).digest(), salt, 32, (e, b) => (e ? no(e) : ok(b))));

export async function hashPin(pin: string, secret: string) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: (await stretch(pin, salt, secret)).toString("hex") };
}
export async function checkPin(pin: string, salt: string, hash: string, secret: string): Promise<boolean> {
  const a = await stretch(pin, salt, secret), b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** How long to wait after this many wrong tries in a row: 5 min, 15, 45 … up to a day. */
export function lockMinutes(failed: number): number {
  return failed < FREE_TRIES ? 0 : Math.min(24 * 60, 5 * 3 ** (failed - FREE_TRIES));
}

/** Null when it's a good new PIN, otherwise what's wrong with it. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{6}$/.test(pin)) return "Use 6 digits.";
  const d = [...pin].map(Number), step = d[1] - d[0];
  if (Math.abs(step) <= 1 && d.every((n, i) => i === 0 || n - d[i - 1] === step)) return "That one is too easy to guess.";
  if (/^(\d\d)\1\1$|^(\d{3})\2$/.test(pin)) return "That one is too easy to guess.";
  return null;
}

/** An unlock belongs to one person, one signed-in session and one PIN. */
export interface UnlockFor { userId: string; sessionId: string; version: string }
const sign = (f: UnlockFor, until: number, secret: string) =>
  createHmac("sha256", key(secret, "unlock")).update([f.userId, f.sessionId, f.version, until].join("|")).digest("base64url");

export const makeUnlock = (f: UnlockFor, now: number, secret: string) => `${now + UNLOCK_MS}.${sign(f, now + UNLOCK_MS, secret)}`;

/** When this unlock ends, or null if it isn't one we issued, has ended, or is for someone else. */
export function readUnlock(token: string | undefined, f: UnlockFor, now: number, secret: string): number | null {
  const m = /^(\d{1,16})\.([\w-]{43})$/.exec(token ?? "");
  if (!m) return null;
  const until = Number(m[1]);
  if (until <= now || until > now + UNLOCK_MS) return null;
  const a = Buffer.from(m[2]), b = Buffer.from(sign(f, until, secret));
  return a.length === b.length && timingSafeEqual(a, b) ? until : null;
}

/** Only ever back into Money, never to an address someone put in a link. */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/finance(\/[\w\-/]*)?$/.test(next) && !next.includes("//") ? next : "/finance/dashboard";
}
