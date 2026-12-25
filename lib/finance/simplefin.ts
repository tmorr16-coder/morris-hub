import { mccToCategory } from "./mcc";

const SIMPLEFIN_CLAIM_HOSTS = new Set<string>([
  "beta-bridge.simplefin.org",
  "bridge.simplefin.org",
]);

/**
 * SimpleFIN bank-aggregation integration.
 *
 * SimpleFIN connections are stored in the SAME finance tables Plaid uses —
 * a connection is a `finance.plaid_items` row tagged `institution_id='simplefin'`,
 * with the SimpleFIN **access URL** (which embeds credentials) stored encrypted
 * in `access_token_encrypted`. Never log or return the access URL or setup token.
 *
 * Protocol:
 *  1. Setup token = base64 string that decodes to a one-time claim URL.
 *  2. Claim: POST the claim URL (empty body) → response body is the access URL.
 *  3. Fetch: GET {accessUrl}/accounts?start-date=<unixSeconds> → JSON.
 *
 * Sign convention differs from Plaid: SimpleFIN `amount` is negative for money
 * leaving the account (debit/spend), positive for money in (deposit). The
 * finance tables use Plaid's convention (positive = money OUT / expense), so
 * transaction amounts are sign-flipped when mapped (see mapSimpleFinTransaction).
 * Balances are stored as-is (NOT sign-flipped).
 */

const CLAIM_TIMEOUT_MS = 15_000;
const FETCH_TIMEOUT_MS = 40_000;

export interface SimpleFinTransaction {
  id: string;
  posted?: number;
  transacted_at?: number;
  amount: string;
  description?: string;
  payee?: string;
  memo?: string;
  mcc?: string;
  pending?: boolean;
}

export interface SimpleFinOrg {
  name?: string;
  domain?: string;
  id?: string;
}

export interface SimpleFinAccount {
  id: string;
  name: string;
  currency?: string;
  balance: string;
  "available-balance"?: string;
  "balance-date"?: number;
  org?: SimpleFinOrg;
  transactions?: SimpleFinTransaction[];
  holdings?: unknown[];
}

export interface SimpleFinAccountsResponse {
  errors: string[];
  accounts: SimpleFinAccount[];
  /** `errors` without advice about the request, normalised to strings — the accounts behind these are missing. */
  providerErrors: string[];
}

/**
 * Base64-decode a setup token to its one-time claim URL, POST it (empty body),
 * and return the resulting access URL. Throws on invalid token or non-2xx.
 */
export async function claimAccessUrl(setupToken: string): Promise<string> {
  const token = (setupToken ?? "").trim();
  if (!token) throw new Error("Setup token is required");

  let claimUrlRaw: string;
  try {
    claimUrlRaw = Buffer.from(token, "base64").toString("utf8").trim();
  } catch {
    throw new Error("Setup token is not valid base64");
  }

  let claimUrl: URL;
  try {
    claimUrl = new URL(claimUrlRaw);
  } catch {
    throw new Error("Setup token did not decode to a valid https claim URL");
  }

  if (claimUrl.protocol !== "https:") {
    throw new Error("Setup token did not decode to a valid https claim URL");
  }

  if (claimUrl.username || claimUrl.password) {
    throw new Error("Setup token did not decode to a valid claim URL");
  }

  if (!SIMPLEFIN_CLAIM_HOSTS.has(claimUrl.hostname.toLowerCase())) {
    throw new Error("Setup token did not decode to an allowed claim host");
  }
  // The request is rebuilt from a fixed origin rather than sent to the decoded
  // URL: only the claim path comes from the token, and only in its known shape.
  if (!/^\/simplefin\/claim\/[A-Za-z0-9._~%-]{4,512}$/.test(claimUrl.pathname) || claimUrl.search || claimUrl.hash) {
    throw new Error("Setup token did not decode to a SimpleFIN claim URL");
  }
  const origin = claimUrl.hostname.toLowerCase() === "beta-bridge.simplefin.org"
    ? "https://beta-bridge.simplefin.org"
    : "https://bridge.simplefin.org";

  const res = await fetch(`${origin}${claimUrl.pathname}`, {
    method: "POST",
    body: "",
    signal: AbortSignal.timeout(CLAIM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`SimpleFIN claim failed with status ${res.status}`);
  }

  const accessUrl = (await res.text()).trim();
  if (!/^https:\/\//i.test(accessUrl)) {
    throw new Error("SimpleFIN claim did not return a valid access URL");
  }
  return accessUrl;
}

/**
 * Fetch accounts (and their recent transactions) from a SimpleFIN access URL.
 * Pass startDateUnix (unix seconds) to bound the transaction window.
 */
export async function fetchSimpleFinAccounts(
  accessUrl: string,
  startDateUnix?: number
): Promise<SimpleFinAccountsResponse> {
  // The SimpleFIN access URL embeds credentials (https://user:pass@host/...).
  // fetch()/undici REJECTS a URL with credentials, so split them out and send
  // them as an Authorization: Basic header against a credential-free URL.
  const parsed = new URL(accessUrl);
  if (parsed.protocol !== "https:") throw new Error("SimpleFIN requires an HTTPS connection");
  const username = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  parsed.username = "";
  parsed.password = "";
  const base = parsed.toString().replace(/\/$/, "");

  let url = `${base}/accounts`;
  if (startDateUnix != null) {
    url += `?start-date=${Math.floor(startDateUnix)}`;
  }

  const headers: Record<string, string> = {};
  if (username || password) {
    headers.Authorization = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
  }

  const res = await fetch(url, {
    method: "GET",
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`SimpleFIN accounts fetch failed with status ${res.status}`);
  }

  const json = (await res.json()) as Partial<SimpleFinAccountsResponse> & { errlist?: { msg?: string; code?: string }[] };
  if (!Array.isArray(json.accounts)) throw new Error("SimpleFIN returned an incomplete account response");
  const errors = [...new Set([...(json.errors ?? []).map(String), ...(json.errlist ?? []).map(e => e.msg || e.code || "SimpleFIN connection needs attention")])];
  // `errors` is not an HTTP failure — the request succeeded. It is SimpleFIN
  // saying "these connections need attention", and the accounts behind them are
  // missing from `accounts`. Named explicitly because both callers previously
  // destructured past it.
  return {
    errors,
    providerErrors: errors.filter((e) => !isAdvice(e)),
    accounts: json.accounts ?? [],
  };
}

/**
 * Infer an account type. SimpleFIN doesn't expose type/subtype, so we guess:
 * credit-card-like names or a negative balance → "credit", else "depository".
 */
export function inferType(a: SimpleFinAccount): string {
  const name = (a.name ?? "").toLowerCase();
  const hay = `${name} ${a.org?.name ?? ""}`.toLowerCase();
  // Liability words are matched in the account name only: an institution
  // called "… Credit Union" made every checking account there a credit card,
  // and "auto" caught "Auto-Save". A card is subtracted from net worth, so a
  // wrong guess here doubled the error on every sync.
  if (/mortgage|\bloans?\b|\bauto (loan|finance|financing)\b|\bheloc\b|line of credit/.test(name)) return "loan";
  if (/\bcredit card\b|\bcard\b|\bvisa\b|\bmastercard\b|\bamex\b/.test(name)) return "credit";
  // Employer stock-plan accounts are investments, not cash. The brokerage names
  // them after the grant ("Restricted Stock - LLY", "Performance Grants - LLY"),
  // and none of those matched "stock plan" — so tens of thousands of dollars of
  // vested equity were filed as a depository balance. That is not a cosmetic
  // mislabel: Portfolio → Investment Accounts selects type = 'investment', so
  // the account was missing from the portfolio entirely, while the dashboard
  // counted it as cash and overstated months of runway.
  if (/brokerage|invest|401|\bira\b|roth|stock plan|\bhsa\b|retirement|restricted stock|performance grant|stock award|equity award|\bespp\b|\brsus?\b|deferred comp/.test(hay)) return "investment";
  const bal = parseFloat(a.balance);
  // A negative balance with no matching name is almost always a liability.
  if (!Number.isNaN(bal) && bal < 0) return "loan";
  return "depository";
}

/** Map a SimpleFIN account to a `finance.accounts` row (item_id added by caller). */
export function mapSimpleFinAccount(a: SimpleFinAccount) {
  const type = inferType(a);
  const isLiability = type === "credit" || type === "loan";
  const rawBal = parseFloat(a.balance);
  const availRaw = a["available-balance"] != null ? parseFloat(a["available-balance"]) : null;
  return {
    plaid_account_id: a.id,
    name: a.name,
    official_name: a.org?.name ?? null,
    type,
    subtype: null as string | null,
    mask: null as string | null,
    // Net-worth math negates credit/loan balances (Plaid's convention: a liability
    // is a POSITIVE amount owed). SimpleFIN reports liabilities as NEGATIVE, so store
    // the absolute value — otherwise a $634k mortgage gets ADDED instead of subtracted.
    current_balance: isLiability && !Number.isNaN(rawBal) ? Math.abs(rawBal) : rawBal,
    available_balance:
      availRaw != null ? (isLiability ? Math.abs(availRaw) : availRaw) : null,
    iso_currency_code: a.currency ?? "USD",
    balance_as_of: new Date((a["balance-date"] ?? 0) * 1000).toISOString(),
  };
}

/**
 * Map a SimpleFIN transaction to a `finance.transactions` row.
 *
 * `plaid_transaction_id` is namespaced (`sf:<accountId>:<txId>`) so it can never
 * collide with a Plaid transaction id. Amount is sign-flipped to Plaid's
 * convention: SimpleFIN debit "-55.50" → stored +55.50 (expense); deposit
 * "+2000" → stored -2000 (income).
 */
export function mapSimpleFinTransaction(
  accountId: string,
  acctCurrency: string,
  t: SimpleFinTransaction
) {
  const postedSec = t.posted ?? t.transacted_at ?? 0;
  return {
    plaid_transaction_id: `sf:${accountId}:${t.id}`,
    amount: -parseFloat(t.amount),
    iso_currency_code: acctCurrency,
    date: new Date(postedSec * 1000).toISOString().slice(0, 10),
    authorized_date: t.transacted_at
      ? new Date(t.transacted_at * 1000).toISOString().slice(0, 10)
      : null,
    merchant_name: t.payee ?? null,
    name: t.description ?? t.memo ?? "",
    payment_channel: null as string | null,
    pending: !!t.pending,
    category: null as string | null,
    // SimpleFIN has no Plaid-style category; derive one from the MCC so the
    // insights category breakdown works.
    personal_finance_category: mccToCategory(t.mcc) as unknown,
    location: null as unknown,
  };
}

/**
 * Where to start reading from. Always 44 days back, so one bank that was down
 * for a few weeks is caught up when it returns even though the others synced
 * daily; SimpleFIN warns above 45. A first sync, or one after a longer gap,
 * goes back as far as 90.
 */
export function simpleFinStartDate(lastSynced: string | null, now = Date.now()): number {
  const oldest = now - 90 * 86_400_000, usual = now - 44 * 86_400_000;
  const previous = lastSynced ? Date.parse(lastSynced) : NaN;
  if (!Number.isFinite(previous) || previous > now) return Math.floor(oldest / 1000);
  return Math.floor(Math.max(oldest, Math.min(usual, previous - 5 * 86_400_000)) / 1000);
}

/** Has this account been away longer than the usual window reaches, or never been seen? */
export function cameBack(known: boolean, lastBalance: string | null, balanceDate: number | undefined): boolean {
  if (!known) return true;
  const before = lastBalance ? Date.parse(lastBalance) : NaN, now = (balanceDate ?? 0) * 1000;
  return Number.isFinite(before) && now - before > 7 * 86_400_000;
}

/** Advice about the request itself. Nothing is missing, so it isn't a failure. */
export const isAdvice = (message: string) => /date range|recommended range|in the future, this may|deprecat/i.test(message);

/** A provider message, said the way a person needs to hear it. */
export function plainSyncProblem(message: string): string {
  const m = message.match(/^Connection to (.+?) may need attention\.?\s*(.*)$/i);
  if (m) return /upgrading/i.test(m[2]) ? "SimpleFIN is upgrading this connection. Nothing for you to do yet." : "It needs you to sign in again at SimpleFIN.";
  if (/status (401|403)/.test(message)) return "SimpleFIN turned this connection off. Connect it again.";
  if (/status 402/.test(message)) return "Your SimpleFIN plan needs renewing.";
  if (/status 429/.test(message)) return "SimpleFIN has had enough requests for today. Try again tomorrow.";
  if (/status 5|timeout|aborted|fetch failed/i.test(message)) return "SimpleFIN didn’t answer. Try again in a few minutes.";
  // Anything our own code threw is for the log, not for a person.
  if (/argument|undefined|not set|authenticate data|is not a function|unexpected token|could not be saved/i.test(message)) return "Something went wrong saving the update. Try again.";
  return message;
}
