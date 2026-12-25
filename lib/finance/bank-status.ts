// Whether each bank is actually up to date. A sync can succeed while one bank
// in it is stuck, so this goes by the date on the balances themselves, never by
// when the sync ran.
import { isAdvice, plainSyncProblem } from "./simplefin";

export interface StatusAccount { item_id: string; official_name: string | null; balance_as_of: string | null; is_hidden?: boolean }
export interface StatusItem { id: string; institution_name: string | null; last_error: string | null }
export interface BankStatus { key: string; itemId: string; name: string; accounts: number; /** Newest balance, YYYY-MM-DD…, or null */ asOf: string | null; behind: boolean; problem: string | null }

/** A long weekend passes without a new balance; longer than this is stuck. */
const OLD_DAYS = 5;
const day = 86_400_000;
const time = (iso: string | null) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) && t > 365 * day ? t : null; };

export const isOldBalance = (asOf: string | null, now = Date.now()) => { const t = time(asOf); return t === null || now - t > OLD_DAYS * day; };

export function bankStatuses(items: StatusItem[], accounts: StatusAccount[], now = Date.now()): BankStatus[] {
  const out: BankStatus[] = [];
  for (const it of items) {
    const messages = (it.last_error ?? "").split(" · ").filter((m) => m && !isAdvice(m));
    const named = new Map<string, string>(), other: string[] = [];
    for (const m of messages) { const n = m.match(/^Connection to (.+?) may need/i); if (n) named.set(n[1].toLowerCase(), m); else other.push(m); }
    const banks = new Map<string, StatusAccount[]>();
    for (const a of accounts) if (a.item_id === it.id && !a.is_hidden) { const n = a.official_name || it.institution_name || "Your bank"; banks.set(n, [...(banks.get(n) ?? []), a]); }
    for (const [name, list] of banks) {
      const asOf = list.map((a) => a.balance_as_of).filter((d) => time(d) !== null).sort((a, b) => time(b)! - time(a)!)[0] ?? null;
      const raw = named.get(name.toLowerCase()); named.delete(name.toLowerCase());
      const old = isOldBalance(asOf, now);
      out.push({ key: `${it.id}:${name}`, itemId: it.id, name, accounts: list.length, asOf, behind: old || !!raw, problem: raw ? plainSyncProblem(raw) : old ? "SimpleFIN hasn’t sent anything new. Check it there." : null });
    }
    // Trouble with a bank that has no accounts here, or with the whole connection.
    for (const m of named.values()) out.push({ key: `${it.id}:${m}`, itemId: it.id, name: m.match(/^Connection to (.+?) may need/i)![1], accounts: 0, asOf: null, behind: true, problem: plainSyncProblem(m) });
    if (other.length) out.push({ key: `${it.id}:all`, itemId: it.id, name: banks.size ? "The whole connection" : it.institution_name || "A connection", accounts: 0, asOf: null, behind: true, problem: plainSyncProblem(other[0]) });
  }
  return out.sort((a, b) => Number(b.behind) - Number(a.behind) || (time(a.asOf) ?? 0) - (time(b.asOf) ?? 0) || a.name.localeCompare(b.name));
}

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
