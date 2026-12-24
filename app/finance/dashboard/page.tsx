export const maxDuration = 300;
export const revalidate = 1800; // cache for 30 minutes

import { createServiceClient } from "@/lib/supabase/server";
import { requireFinanceAccess } from "@/lib/finance/access";
import { getUserTimezone, formatTodayHeader } from "@/lib/timezone";
import type { SharedWithMe } from "./settings/share-actions";
import { LargeTitle, Group, Cell, IconBadge, Sparkline, Icons } from "@/components/ios";
import SyncNowButton from "./_components/SyncNowButton";
import ImportedAccounts from "./_components/ImportedAccounts";
import SimpleFinConnect from "./_components/SimpleFinConnect";
import { summariseCashflow, monthsOfRunway } from "@/lib/finance/spending";
import { freeToSpend } from "@/lib/finance/free-to-spend";
import type { InsightTx } from "@/lib/finance/insights";

/* This dashboard reads many finance-schema tables through the service-role
   client, which is untyped — `as any` casts are used throughout the data layer. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const BUCKETS = [
  { key: "cash", label: "Cash & savings", color: "var(--ios-green)" },
  { key: "investment", label: "Investments", color: "#C97A3A" },
  { key: "credit", label: "Credit", color: "var(--ios-red)" },
  { key: "loan", label: "Loans", color: "var(--ios-red)" },
  { key: "other", label: "Other", color: "#8E8E93" },
] as const;

interface AccountRow {
  id: string;
  item_id: string;
  name: string;
  official_name: string | null;
  type: string;
  subtype: string | null;
  mask: string | null;
  current_balance: number | null;
  iso_currency_code: string;
  is_hidden: boolean;
}

interface ItemRow {
  id: string;
  institution_name: string;
  status: string;
  last_synced_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
}

interface TxRow {
  id: string;
  account_id: string;
  date: string;
  amount: number;
  merchant_name: string | null;
  name: string;
  pending: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  personal_finance_category: any;
}

function fmtMoney(n: number | null, currency = "USD"): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

function relativeTime(iso: string | null): string {
  if (!iso) return "never";
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// How fresh a balance timestamp is, for the account-status card.
function freshnessTone(iso: string | null): "fresh" | "aging" | "stale" {
  if (!iso) return "stale";
  const days = (Date.now() - new Date(iso).getTime()) / 86_400_000;
  if (days <= 2) return "fresh";
  if (days <= 5) return "aging";
  return "stale";
}
function normName(s: string | null): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);
}

export default async function DashboardPage() {
  const { user } = await requireFinanceAccess();

  const service = createServiceClient();

  // Round 1: fetch user-scoped data that doesn't depend on other results.
  // accounts and transactions are fetched in round 2 once we know itemIds.
  const [
    { data: itemRows },
    { data: manualRows },
    { data: sharedWithMeRaw },
  ] = await Promise.all([
    service
      .schema("finance")
      .from("plaid_items")
      .select("id, institution_name, status, last_synced_at, last_error, last_error_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    service
      .schema("finance")
      .from("manual_accounts")
      .select("id, name, institution, account_type, balance, unvested_value, as_of_date, currency, holdings, source, visible_to_family")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (service as any)
      .schema("finance")
      .from("account_shares")
      .select("id, account_id, owner_user_id, include_in_portfolio, created_at")
      .eq("grantee_user_id", user.id),
  ]);

  // Round 2: accounts scoped to this user's plaid items only.
  // Without this filter the service-role client (bypasses RLS) would return
  // every account from every user — a data-isolation bug when multiple
  // platform members log in.
  const userItemIds = ((itemRows ?? []) as { id: string }[]).map((r) => r.id);
  const { data: accountRowsRaw, error: accountsError } = userItemIds.length > 0
    ? await service
        .schema("finance")
        .from("accounts")
        .select("id, item_id, name, official_name, type, subtype, mask, current_balance, iso_currency_code, is_hidden")
        .in("item_id", userItemIds)
        .is("deleted_at", null)
        .order("type", { ascending: true })
        .order("name", { ascending: true })
    : { data: [], error: null };

  // Round 3: transactions filtered to this user's account IDs.
  const userAccountIds = ((accountRowsRaw ?? []) as { id: string }[]).map((r) => r.id);
  const { data: txRowsRaw } = userAccountIds.length > 0
    ? await service
        .schema("finance")
        .from("transactions")
        .select("id, account_id, date, amount, merchant_name, name, pending, personal_finance_category, category")
        .in("account_id", userAccountIds)
        // Three whole months plus the current one — enough to average monthly
        // spending without asking the user to wait for a year of history. The
        // old 100-row cap was fine for "recent activity" and far too small to
        // summarise cash flow for an active household.
        .gte("date", new Date(new Date().getFullYear(), new Date().getMonth() - 3, 1).toISOString().slice(0, 10))
        .order("date", { ascending: false })
        .limit(2000)
    : { data: [] };

  // Debt rates, so liabilities can be shown with their cost. The retirement
  // module already stores these; the dashboard drew every balance the same red
  // whether it cost 4% or 24%.
  //
  // Scoped by deriving this user's profile ids first rather than filtering on an
  // embedded resource. The service client bypasses RLS, so the scope has to be
  // obvious in the query chain — both to a reader and to check:scoping, which
  // cannot see through a PostgREST embed and flagged the earlier version.
  let debtRowsRaw: { name: string; rate_pct: number | null }[] = [];
  try {
    const { data: profRows } = await service
      .schema("finance")
      .from("retirement_profiles")
      .select("id")
      .eq("user_id", user.id);
    const profileIds = ((profRows ?? []) as { id: string }[]).map((r) => r.id);
    if (profileIds.length > 0) {
      const { data } = await service
        .schema("finance")
        .from("retirement_debts")
        .select("name, rate_pct")
        .in("profile_id", profileIds);
      debtRowsRaw = (data ?? []) as { name: string; rate_pct: number | null }[];
    }
  } catch { /* retirement not set up — liabilities simply show no rate */ }

  const items: ItemRow[] = (itemRows as ItemRow[]) ?? [];
  const allAccounts: AccountRow[] = (accountRowsRaw as AccountRow[]) ?? [];
  const accounts = allAccounts.filter((a) => !a.is_hidden);
  const hiddenIds = new Set(allAccounts.filter((a) => a.is_hidden).map((a) => a.id));
  const txAll: TxRow[] = (txRowsRaw as TxRow[]) ?? [];
  const transactions = txAll.filter((t) => !hiddenIds.has(t.account_id));

  interface ManualAccountRow {
    id: string;
    name: string;
    institution: string | null;
    account_type: string;
    balance: number | null;
    unvested_value: number | null;
    as_of_date: string | null;
    currency: string;
    holdings: { name: string; value: number; pct: number | null }[] | null;
    source: string;
    visible_to_family: boolean;
    sharedBy?: string; // owner's name when viewing another member's shared account
  }
  const ownManualAccounts: ManualAccountRow[] = (manualRows as ManualAccountRow[]) ?? [];

  // Fetch manual accounts shared with this user via manual_account_shares (auto-accepted only)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: receivedShareRows } = await (service as any)
    .schema("finance")
    .from("manual_account_shares")
    .select("account_id, owner_user_id, mode")
    .eq("recipient_user_id", user.id)
    .eq("accepted", true);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sharedManual: ManualAccountRow[] = [];
  if (receivedShareRows && (receivedShareRows as any[]).length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const accountIds = (receivedShareRows as any[]).map((r) => r.account_id);
    const { data: sharedAccounts } = await (service as any)
      .schema("finance")
      .from("manual_accounts")
      .select("id, name, institution, account_type, balance, as_of_date, currency, holdings, source")
      .in("id", accountIds);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((sharedAccounts ?? []) as any[]).forEach((a) => {
      sharedManual.push({ ...a, visible_to_family: true });
    });
  }

  const manualAccounts: ManualAccountRow[] = [...ownManualAccounts, ...sharedManual];

  // ── Shared accounts (where this user is the grantee) ─────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawSharedShares: any[] = (sharedWithMeRaw as any[]) ?? [];
  let sharedWithMe: SharedWithMe[] = [];
  if (rawSharedShares.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const svc = service as any;
    const sharedAccountIds = rawSharedShares.map((s) => s.account_id);
    const ownerIds = new Set(rawSharedShares.map((s) => s.owner_user_id));
    // Fetch shared accounts + the full auth user list in parallel.
    // We use auth.admin.listUsers() for owner names because public.profiles
    // is RLS-blocked to the service role.
    const [{ data: sharedAcctRows }, usersResult] = await Promise.all([
      svc.schema("finance").from("accounts")
        .select("id, item_id, name, type, subtype, mask, current_balance")
        .in("id", sharedAccountIds)
        .is("deleted_at", null),
      svc.auth.admin.listUsers({ perPage: 200 }),
    ]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const itemIds = ((sharedAcctRows ?? []) as any[]).map((a) => a.item_id);
    const { data: institutionRows } = itemIds.length > 0
      ? await svc.schema("finance").from("plaid_items").select("id, institution_name").in("id", itemIds)
      : { data: [] };
    const acctMap = new Map((sharedAcctRows ?? []).map((a: any) => [a.id, a]));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ownerMap = new Map(
      ((usersResult?.data?.users ?? []) as any[])
        .filter((u) => ownerIds.has(u.id))
        .map((u) => [u.id, {
          id: u.id,
          full_name: u.user_metadata?.full_name ?? u.user_metadata?.name ?? null,
          email: u.email ?? null,
          avatar_url: u.user_metadata?.avatar_url ?? u.user_metadata?.picture ?? null,
        }])
    );
    const instMap = new Map((institutionRows ?? []).map((i: any) => [i.id, i.institution_name]));
    sharedWithMe = rawSharedShares.map((s: any) => {
      const acct = acctMap.get(s.account_id) as any;
      return {
        id: s.id,
        account_id: s.account_id,
        owner_user_id: s.owner_user_id,
        include_in_portfolio: s.include_in_portfolio,
        created_at: s.created_at,
        account: acct ? { ...acct, institution_name: instMap.get(acct.item_id) ?? null } : null,
        owner: ownerMap.get(s.owner_user_id) ?? null,
      } as SharedWithMe;
    });
  }
  // Add shared accounts where include_in_portfolio=true to net position
  const sharedPortfolioTotal = sharedWithMe
    .filter((s) => s.include_in_portfolio && s.account)
    .reduce((sum, s) => {
      const bal = s.account!.current_balance ?? 0;
      return sum + (s.account!.type === "credit" || s.account!.type === "loan" ? -bal : bal);
    }, 0);

  const name = user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? "there";

  // Group visible accounts by type for the dashboard layout.
  // Investments are split into their own section so spending-side totals
  // (the Net position) treat brokerage balances correctly.
  function bucket(t: string): "cash" | "credit" | "loan" | "investment" | "other" {
    if (t === "depository") return "cash";
    if (t === "credit") return "credit";
    if (t === "loan") return "loan";
    if (t === "investment" || t === "brokerage") return "investment";
    return "other";
  }
  const accountsByBucket = {
    cash: accounts.filter((a) => bucket(a.type) === "cash"),
    credit: accounts.filter((a) => bucket(a.type) === "credit"),
    loan: accounts.filter((a) => bucket(a.type) === "loan"),
    investment: accounts.filter((a) => bucket(a.type) === "investment"),
    other: accounts.filter((a) => bucket(a.type) === "other"),
  };

  // ── Net position calculation ──────────────────────────────────────────────
  // LIABILITY_TYPES: manual accounts of these types subtract from net position
  // (matching the sign logic applied to Plaid credit/loan accounts above).
  const LIABILITY_ACCOUNT_TYPES = new Set(["credit_card", "mortgage", "loan", "other_liability"]);

  // Build the set of Plaid account IDs already counted above so we can
  // exclude any manual account that is the SAME real-world account imported
  // as a PDF statement. Without this, a Fidelity 401k synced via Plaid AND
  // also imported as a statement would count twice.
  const plaidAccountIds = new Set(accounts.map((a) => a.id));

  const manualTotal = manualAccounts.reduce((sum, a) => {
    // Skip manual accounts explicitly linked to a Plaid account we already counted
    if ((a as ManualAccountRow & { plaid_account_id?: string }).plaid_account_id &&
        plaidAccountIds.has((a as ManualAccountRow & { plaid_account_id?: string }).plaid_account_id!)) {
      return sum;
    }
    const bal = a.balance ?? 0;
    // Liabilities subtract; all other manual accounts (assets, investments) add
    return sum + (LIABILITY_ACCOUNT_TYPES.has(a.account_type) ? -Math.abs(bal) : bal);
  }, 0);

  const ownLinkedTotal = accounts.reduce((sum, a) => {
    const bal = a.current_balance ?? 0;
    return sum + (a.type === "credit" || a.type === "loan" ? -bal : bal);
  }, 0);
  const netPosition = ownLinkedTotal + manualTotal + sharedPortfolioTotal;
  // Stock-plan "potential value": unvested grants held on your own accounts.
  const totalUnvested = ownManualAccounts.reduce((s, a) => s + (a.unvested_value ?? 0), 0);

  // ── Cash flow, runway and concentration ───────────────────────────────────
  // The dashboard reported what the household has and never what it earns,
  // spends or keeps — while already fetching the category on every transaction
  // and discarding it.
  const cashflow = summariseCashflow(transactions, 3);
  const cashTotal = accountsByBucket.cash.reduce((sum, a) => sum + (a.current_balance ?? 0), 0);
  // Checking only: savings are not for spending. An account the bank didn't
  // label counts unless it is plainly savings.
  const checking = accountsByBucket.cash.filter((a) => (a.subtype ? a.subtype === "checking" : !/sav|money market|\bcd\b/i.test(a.name)));
  const spendDay = new Intl.DateTimeFormat("en-CA", { timeZone: getUserTimezone(user.user_metadata) }).format(new Date());
  const free = checking.length > 0 ? freeToSpend({
    checking: checking.reduce((s, a) => s + (a.current_balance ?? 0), 0),
    cashAccountIds: new Set(checking.map((a) => a.id)),
    txns: transactions as unknown as InsightTx[],
    today: spendDay,
  }) : null;
  const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const runwayMonths = monthsOfRunway(cashTotal, cashflow.monthlySpending);

  // Employer stock is the concentration that matters here: the plan already
  // tracks vested and unvested grants, so salary and portfolio ride on one
  // company. Vested value sits in the imported stock-plan accounts.
  // ── Household investments ─────────────────────────────────────────────────
  // Two 401(k)s and two stock-plan accounts in one household are one
  // retirement balance and one employer-stock position. Every investment
  // account counted in the net position — your own and the family accounts
  // you have switched on — is rolled up here by what it is, not whose it is.
  const STOCK_PLAN_RE = /restricted stock|performance grant|stock plan|stock award|equity award|\bespp\b|\brsus?\b/i;
  const RETIREMENT_PLAN_RE = /401\s?\(?k\)?|403\s?\(?b\)?|\b457\b|\bira\b|retirement|tax deferred|pension|\bhsa\b/i;
  type HouseholdAccount = { name: string; owner: string; balance: number };
  const householdInvestments: HouseholdAccount[] = [
    ...accountsByBucket.investment.map((a) => ({ name: a.name, owner: "you", balance: a.current_balance ?? 0 })),
    ...sharedWithMe
      .filter((s) => s.include_in_portfolio && s.account && bucket(s.account.type) === "investment")
      .map((s) => ({ name: s.account!.name, owner: s.owner?.full_name?.split(" ")[0] ?? "family", balance: s.account!.current_balance ?? 0 })),
    ...ownManualAccounts
      .filter((a) => !LIABILITY_ACCOUNT_TYPES.has(a.account_type) && /401k|roth_ira|traditional_ira|hsa|brokerage|pension|other_investment|stock/i.test(a.account_type ?? ""))
      .map((a) => ({ name: a.name, owner: "you", balance: a.balance ?? 0 })),
  ];
  const kindOf = (a: HouseholdAccount) => STOCK_PLAN_RE.test(a.name) ? "stock" : RETIREMENT_PLAN_RE.test(a.name) ? "retirement" : "other";
  const householdGroups = (["retirement", "stock", "other"] as const).map((kind) => {
    const list = householdInvestments.filter((a) => kindOf(a) === kind);
    return { kind, list, total: list.reduce((s, a) => s + a.balance, 0) };
  }).filter((g) => g.list.length > 0);
  const householdInvestTotal = householdInvestments.reduce((s, a) => s + a.balance, 0);
  const householdHasFamily = householdInvestments.some((a) => a.owner !== "you");

  // Employer stock as a share of everything invested: the stock-plan accounts
  // (yours and the family's that are counted) over the household total. The
  // old figure looked only at imported statements, so a linked E*TRADE stock
  // plan never counted and the warning never appeared.
  const employerVested = householdInvestments.filter((a) => kindOf(a) === "stock").reduce((s, a) => s + a.balance, 0);
  const concentrationPct = householdInvestTotal > 0 ? employerVested / householdInvestTotal : 0;

  // Debt rates by lowercased name, for matching against liability accounts.
  const rateByName = new Map<string, number>();
  for (const d of debtRowsRaw) {
    if (d.rate_pct != null && d.name) rateByName.set(d.name.trim().toLowerCase(), d.rate_pct);
  }
  const rateFor = (name: string): number | null => {
    const key = name.trim().toLowerCase();
    if (rateByName.has(key)) return rateByName.get(key)!;
    for (const [k, v] of rateByName) if (k.includes(key) || key.includes(k)) return v;
    return null;
  };
  const potentialNetPosition = netPosition + totalUnvested;

  // High-level math for the net-position box: gross assets (+) vs liabilities (−)
  // across ALL sources (linked, imported, shared) so nothing is hidden.
  let grossAssets = 0;
  let grossLiabilities = 0;
  const addToSplit = (bal: number, isLiability: boolean) => {
    if (isLiability) grossLiabilities += Math.abs(bal);
    else grossAssets += bal;
  };
  for (const a of accounts) addToSplit(a.current_balance ?? 0, a.type === "credit" || a.type === "loan");
  for (const a of manualAccounts) {
    const linkedId = (a as ManualAccountRow & { plaid_account_id?: string }).plaid_account_id;
    if (linkedId && plaidAccountIds.has(linkedId)) continue;
    addToSplit(a.balance ?? 0, LIABILITY_ACCOUNT_TYPES.has(a.account_type));
  }
  for (const s of sharedWithMe) {
    if (!s.include_in_portfolio || !s.account) continue;
    addToSplit(s.account.current_balance ?? 0, s.account.type === "credit" || s.account.type === "loan");
  }
  const sharedCount = sharedWithMe.filter((s) => s.include_in_portfolio && s.account).length;

  // ── Net position delta via snapshots ──────────────────────────────────────
  // Read previous snapshot, then store today's so next load shows the delta.
  let netDelta: number | null = null;
  let netSeries: number[] = [];
  try {
    // Last 30 daily snapshots (oldest→newest) for the trend line + the delta.
    const { data: snaps } = await (service as any)
      .schema("finance").from("net_position_snapshots")
      .select("net_position, captured_at")
      .eq("user_id", user.id)
      .order("captured_at", { ascending: false })
      .limit(30);

    const ordered = ((snaps ?? []) as { net_position: number | string }[]).slice().reverse();
    if (ordered.length > 0) {
      const prev = ordered[ordered.length - 1];
      if (prev?.net_position != null) netDelta = netPosition - Number(prev.net_position);
      // Series ends with today's live net position
      netSeries = [...ordered.map((s) => Number(s.net_position)), netPosition];
    }

    // Store today's snapshot (upsert on user_id + date to avoid spam)
    const today_date = new Date().toISOString().slice(0, 10);
    await (service as any).schema("finance").from("net_position_snapshots")
      .upsert({ user_id: user.id, net_position: netPosition, date: today_date, captured_at: new Date().toISOString() },
        { onConflict: "user_id,date" });
  } catch { /* table not yet created — skip trend */ }

  const lastSyncAcrossItems = items.reduce<string | null>((latest, it) => {
    if (!it.last_synced_at) return latest;
    if (!latest || it.last_synced_at > latest) return it.last_synced_at;
    return latest;
  }, null);

  // ── Account status: freshness + duplicate detection ───────────────────────
  const itemById = new Map(items.map((it) => [it.id, it]));

  // An institution is not updating if the last sync FAILED, regardless of when
  // it last succeeded. Judging on age alone missed exactly the case that
  // matters — a connection that broke months ago but whose stale timestamp was
  // still inside the window, so its balances read as current.
  const isBroken = (it: ItemRow) => it.status === "error";
  const isStale = (it: ItemRow) => isBroken(it) || freshnessTone(it.last_synced_at) === "stale";
  const staleLinked = items.filter(isStale);
  const brokenLinked = items.filter(isBroken);

  // Which accounts are affected, and how much of the net position rests on
  // numbers that are no longer being refreshed. The headline figure was
  // presented with no hint that part of it had stopped moving.
  const staleItemIds = new Set(staleLinked.map((it) => it.id));
  const staleAccounts = accounts.filter((a) => staleItemIds.has(a.item_id));
  const staleValue = staleAccounts.reduce((sum, a) => sum + Math.abs(a.current_balance ?? 0), 0);

  // Candidate accounts for duplicate detection (linked + imported/manual not
  // already linked to a Plaid account).
  const dupCandidates = [
    ...accounts.map((a) => ({
      label: a.name, inst: itemById.get(a.item_id)?.institution_name ?? "", mask: a.mask ?? null,
      bal: a.current_balance ?? 0, source: "Linked",
    })),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ...manualAccounts.filter((a) => !(a as any).plaid_account_id).map((a) => ({
      label: a.name, inst: a.institution ?? "", mask: null as string | null,
      bal: a.balance ?? 0, source: a.source === "statement" ? "Imported" : "Manual",
    })),
  ];
  const duplicates: { a: string; b: string; reason: string }[] = [];
  for (let i = 0; i < dupCandidates.length; i++) {
    for (let j = i + 1; j < dupCandidates.length; j++) {
      const x = dupCandidates[i], y = dupCandidates[j];
      const nx = normName(x.label), ny = normName(y.label);
      let reason = "";
      if (x.mask && y.mask && x.mask === y.mask) reason = `share ····${x.mask}`;
      else if (nx && ny && (nx === ny || (nx.length >= 6 && (nx.includes(ny) || ny.includes(nx))))) {
        const instClose = !x.inst || !y.inst || normName(x.inst) === normName(y.inst);
        const balClose = Math.abs(x.bal - y.bal) < Math.max(1, Math.abs(x.bal)) * 0.02;
        if (instClose || balClose) reason = balClose ? "same name & balance" : "same name";
      }
      if (reason) duplicates.push({ a: `${x.label} (${x.source})`, b: `${y.label} (${y.source})`, reason });
    }
  }

  // Use the user's saved timezone so the date agrees with every other module.
  const userTz = getUserTimezone(user.user_metadata);
  const todayDisplay = formatTodayHeader(userTz);
  return (
    <div className="ios-scroll">
      <LargeTitle title="Money" subtitle={todayDisplay} avatarInitial={(name || "T")[0]?.toUpperCase()} />

      <nav className="page-tabs" aria-label="Money" style={{ "--section": "#8A5A00" } as React.CSSProperties}>
        <a href="/finance/dashboard" aria-current="page">Overview</a>
        <a href="/finance/dashboard/settings">Accounts</a>
        <a href="/finance/dashboard/insights">Spending</a>
        <a href="/finance/retirement">Plan</a>
      </nav>

      {free && (
        <div className="page-pad stack" style={{ paddingBottom: 0 }}>
          <div className="hero hero--money">
            <div>
              <p>{free.payday ? `Free to spend until payday, ${shortDate(free.payday)}` : "Free to spend for the next two weeks"}</p>
              <strong className="hero-num">{fmtMoney(free.free)}</strong>
              <p>{fmtMoney(free.checking)} in checking, minus {fmtMoney(free.dueTotal)} expected to come out first</p>
            </div>
          </div>
          {free.due.length > 0 && (
            <section className="stack"><h2 className="sec-title">{free.payday ? "Before payday" : "Next two weeks"}</h2>
              <div className="ios-list" style={{ margin: 0 }}>
                {free.due.map((d) => <Cell key={`${d.name}${d.date}`} title={d.name} subtitle={`${d.date < spendDay ? "Expected" : "Due about"} ${shortDate(d.date)}`} trailing={<span className="ios-num">{d.estimated ? "About " : ""}{fmtMoney(d.amount)}</span>} />)}
              </div>
            </section>
          )}
          <p className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>Worked out from your past transactions. A new bill won’t show here until it has come out at least twice.</p>
        </div>
      )}

      {/* Net position hero — hidden for brand-new users (no accounts) so they
          don't see a $0 net worth above the "Get started" card. */}
      {accounts.length + manualAccounts.length > 0 && (
      <div className="ios-list" style={{ margin: "8px 16px 0", padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>Net position</div>
          <SyncNowButton />
        </div>
        <div className="ios-num ios-hero-num" style={{ fontSize: 36, marginTop: 4 }}>
          {fmtMoney(netPosition)}
        </div>
        {totalUnvested > 0 && (
          <div className="ios-subhead" style={{ marginTop: 3, color: "var(--ios-label-2)" }}>
            Potential <span className="ios-num" style={{ fontWeight: 600, color: "var(--ios-label)" }}>{fmtMoney(potentialNetPosition)}</span>
            <span className="ios-footnote" style={{ color: "var(--ios-label-3)" }}> · incl. {fmtMoney(totalUnvested)} unvested stock plan</span>
          </div>
        )}
        {netDelta != null && netDelta !== 0 && (
          <div className="ios-subhead" style={{ marginTop: 2, color: netDelta >= 0 ? "var(--ios-green)" : "var(--ios-red)" }}>
            {netDelta >= 0 ? "▲" : "▼"} {fmtMoney(Math.abs(netDelta))} since last visit
          </div>
        )}
        {netSeries.length >= 2 && (
          <div style={{ marginTop: 12 }}>
            <Sparkline points={netSeries} color={netDelta != null && netDelta < 0 ? "var(--ios-red)" : "var(--ios-green)"} width={320} height={44} />
          </div>
        )}
        <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 6 }}>
          {accounts.length + manualAccounts.length} accounts{lastSyncAcrossItems ? ` · synced ${relativeTime(lastSyncAcrossItems)}` : ""}
        </div>
        {/* The headline figure is the number people trust. If part of it has
            stopped updating, saying so here is the difference between a
            slightly-old total and a quietly wrong one. */}
        {staleValue > 0 && (
          <div className="ios-footnote" style={{ color: brokenLinked.length ? "var(--ios-red)" : "var(--ios-orange)", marginTop: 4, lineHeight: 1.45 }}>
            {fmtMoney(staleValue)} of this hasn&rsquo;t been refreshed
            {brokenLinked.length ? " — a connection is failing" : ""}.
          </div>
        )}

        {/* High-level math — assets (+) minus liabilities (−), and every source that
            feeds the total so imported and shared accounts are clearly counted. */}
        <div style={{ marginTop: 12, borderTop: "1px solid var(--ios-separator)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 5 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="ios-subhead" style={{ color: "var(--ios-label-2)" }}>Assets</span>
            <span className="ios-num" style={{ color: "var(--ios-green)", fontWeight: 600 }}>+{fmtMoney(grossAssets)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="ios-subhead" style={{ color: "var(--ios-label-2)" }}>Liabilities</span>
            <span className="ios-num" style={{ color: "var(--ios-red)", fontWeight: 600 }}>−{fmtMoney(grossLiabilities)}</span>
          </div>
          <div style={{ borderTop: "1px dashed var(--ios-separator)", margin: "5px 0 3px" }} />
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="ios-footnote" style={{ color: "var(--ios-label-3)" }}>Linked accounts</span>
            <span className="ios-num ios-footnote" style={{ color: "var(--ios-label-2)" }}>{fmtMoney(ownLinkedTotal)}</span>
          </div>
          {manualAccounts.length > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="ios-footnote" style={{ color: "var(--ios-label-3)" }}>Imported · {manualAccounts.length}</span>
              <span className="ios-num ios-footnote" style={{ color: "var(--ios-label-2)" }}>{fmtMoney(manualTotal)}</span>
            </div>
          )}
          {sharedCount > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="ios-footnote" style={{ color: "var(--ios-label-3)" }}>Shared with me · {sharedCount}</span>
              <span className="ios-num ios-footnote" style={{ color: "var(--ios-label-2)" }}>{fmtMoney(sharedPortfolioTotal)}</span>
            </div>
          )}
        </div>
      </div>
      )}

      {/* ── Quick actions ───────────────────────────────────────────────────
          The common jobs — manage accounts, connect a bank, deal with whatever
          is broken — all lived behind the last two tabs of an eight-tab subnav
          that scrolls off a phone screen, or on an admin page in another
          module. One tap each, at the top, where the balances are. */}
      {(accounts.length + manualAccounts.length) > 0 && (
        <div style={{ display: "flex", gap: 8, margin: "12px 16px 0" }}>
          <a href="/finance/dashboard/settings" className="ios-caption"
            style={{ flex: 1, textAlign: "center", padding: "10px 6px", borderRadius: 10, background: "var(--ios-cell)", color: "var(--ios-tint)", fontWeight: 600, textDecoration: "none" }}>
            Accounts
          </a>
          <a href="/finance/dashboard/import" className="ios-caption"
            style={{ flex: 1, textAlign: "center", padding: "10px 6px", borderRadius: 10, background: "var(--ios-cell)", color: "var(--ios-tint)", fontWeight: 600, textDecoration: "none" }}>
            Add / connect
          </a>
          <a href="/finance/dashboard/insights" className="ios-caption"
            style={{ flex: 1, textAlign: "center", padding: "10px 6px", borderRadius: 10, background: "var(--ios-cell)", color: "var(--ios-tint)", fontWeight: 600, textDecoration: "none" }}>
            Spending
          </a>
        </div>
      )}

      {/* ── Cash flow ───────────────────────────────────────────────────────
          Net position answers "what do I have". This answers "what do I keep",
          which is the number that actually moves the retirement projection. */}
      {cashflow.spending > 0 && (
        <div className="ios-list" style={{ margin: "12px 16px 0", padding: 16 }}>
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginBottom: 8 }}>
            Cash flow · last {cashflow.months} months
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {cashflow.income > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="ios-subhead" style={{ color: "var(--ios-label-2)" }}>Money in</span>
                <span className="ios-num" style={{ color: "var(--ios-green)", fontWeight: 600 }}>+{fmtMoney(cashflow.income)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="ios-subhead" style={{ color: "var(--ios-label-2)" }}>Money out</span>
              <span className="ios-num" style={{ color: "var(--ios-red)", fontWeight: 600 }}>−{fmtMoney(cashflow.spending)}</span>
            </div>
            <div style={{ borderTop: "1px dashed var(--ios-separator)", margin: "5px 0 3px" }} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span className="ios-subhead" style={{ color: "var(--ios-label)", fontWeight: 600 }}>
                {cashflow.savingsRate != null ? "Kept" : "Spending per month"}
              </span>
              <span className="ios-num" style={{ fontWeight: 700, color: cashflow.net >= 0 ? "var(--ios-green)" : "var(--ios-red)" }}>
                {cashflow.savingsRate != null
                  ? `${Math.round(cashflow.savingsRate * 100)}%`
                  : fmtMoney(cashflow.monthlySpending)}
              </span>
            </div>
          </div>
          <div className="ios-footnote" style={{ color: "var(--ios-label-3)", marginTop: 8, lineHeight: 1.45 }}>
            {cashflow.savingsRate != null ? (
              <>
                {fmtMoney(cashflow.monthlySpending)} a month out.{" "}
                {cashflow.savingsRate >= 0.2
                  ? "At this rate the plan's contributions hold up."
                  : cashflow.savingsRate >= 0
                  ? "Saving less than a fifth of income — worth a look against the retirement plan."
                  : "Spending more than comes in over this window."}
              </>
            ) : (
              <>Income isn&rsquo;t categorised in this window, so the savings rate can&rsquo;t be worked out — only spending is shown.</>
            )}
          </div>
        </div>
      )}

      {/* A failed query is not an empty account list. Without this the dashboard
          would greet an established household with the connect-a-bank card. */}
      {accountsError && (
        <div className="ios-list" style={{ margin: "12px 16px 0", padding: 16, border: "1.5px solid var(--ios-red)" }}>
          <div className="ios-subhead" style={{ color: "var(--ios-red)", fontWeight: 700, marginBottom: 4 }}>
            Couldn&rsquo;t load your accounts
          </div>
          <div className="ios-caption" style={{ color: "var(--ios-label-2)", lineHeight: 1.5 }}>
            {accountsError.message}
            <div style={{ marginTop: 6 }}>
              Nothing has been lost — this screen just couldn&rsquo;t read them. If it mentions a
              missing column, a database migration still needs to be applied.
            </div>
          </div>
        </div>
      )}

      {/* The connect form used to appear only when there were no accounts at
          all — linked *or* imported. Disconnecting every bank while keeping a
          single imported account therefore left no way to reconnect from this
          screen, which is exactly the state disconnecting puts you in. What
          matters is whether any *bank connection* exists, not whether any
          number is on the page. */}
      {!accountsError && items.length === 0 && (
        <Group
          header={accounts.length + manualAccounts.length === 0 ? "Get started" : "Connect a bank"}
          footer={
            manualAccounts.length > 0
              ? "Your imported accounts stay as they are. Linking a bank adds live balances and transactions alongside them."
              : "Securely link a bank or brokerage with SimpleFIN to pull in balances and transactions automatically."
          }
        >
          <div className="ios-cell" style={{ padding: "14px 16px" }}>
            <SimpleFinConnect label={manualAccounts.length > 0 ? "Reconnect a bank" : "Connect a bank"} />
          </div>
        </Group>
      )}

      {(accounts.length + manualAccounts.length) > 0 && (
        <div className="ios-list" style={{ margin: "0 16px 8px", padding: 14 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ width: 9, height: 9, borderRadius: "50%", flexShrink: 0, background: brokenLinked.length ? "var(--ios-red)" : staleLinked.length ? "var(--ios-orange)" : "var(--ios-green)" }} />
              <div>
                <div className="ios-subhead" style={{ fontWeight: 600 }}>
                  {/* Counting institutions but saying "accounts" understated it:
                      one dead connection can hold several accounts. Name both. */}
                  {brokenLinked.length
                    ? `${brokenLinked.length} connection${brokenLinked.length > 1 ? "s are" : " is"} not syncing`
                    : staleLinked.length
                    ? `${staleLinked.length} connection${staleLinked.length > 1 ? "s" : ""} may be out of date`
                    : "Balances up to date"}
                </div>
                <div className="ios-caption" style={{ color: "var(--ios-label-2)" }}>
                  {staleAccounts.length > 0
                    ? `${staleAccounts.length} account${staleAccounts.length > 1 ? "s" : ""} · ${fmtMoney(staleValue)} of the total isn't being refreshed`
                    : lastSyncAcrossItems ? `Linked accounts synced ${relativeTime(lastSyncAcrossItems)}` : "Manual & imported balances only"}
                </div>
                {/* Name them, so nobody has to open each account to find out
                    which ones stopped. */}
                {staleLinked.length > 0 && (
                  <div className="ios-caption" style={{ color: "var(--ios-label-3)", marginTop: 3, lineHeight: 1.45 }}>
                    {staleLinked.map((it) => `${it.institution_name}${it.last_synced_at ? ` (${relativeTime(it.last_synced_at)})` : " (never synced)"}`).join(" · ")}
                  </div>
                )}
              </div>
            </div>
            {items.length > 0 && <SyncNowButton />}
          </div>
          {/* Reporting a broken connection without a route to fixing it just
              moves the problem. This is where the fix lives. */}
          {staleLinked.length > 0 && (
            <a href="/finance/dashboard/settings" className="ios-caption"
              style={{ display: "inline-block", marginTop: 9, color: "var(--ios-tint)", fontWeight: 700, textDecoration: "none" }}>
              Review connections &amp; reconnect →
            </a>
          )}
          {duplicates.length > 0 && (
            <div style={{ marginTop: 11, paddingTop: 10, borderTop: "1px solid var(--ios-separator)" }}>
              <div className="ios-footnote" style={{ color: "var(--ios-orange)", fontWeight: 700, marginBottom: 4 }}>⚠ Possible duplicate{duplicates.length > 1 ? "s" : ""}</div>
              {duplicates.slice(0, 4).map((d, i) => (
                <div key={i} className="ios-caption" style={{ color: "var(--ios-label-2)", lineHeight: 1.55 }}>
                  {d.a} ↔ {d.b} <span style={{ color: "var(--ios-label-3)" }}>· {d.reason}</span>
                </div>
              ))}
              <a href="/finance/dashboard/settings" className="ios-caption" style={{ color: "var(--ios-tint)", fontWeight: 600, display: "inline-block", marginTop: 6 }}>Review &amp; hide duplicates →</a>
            </div>
          )}
        </div>
      )}

      {/* ── Plan ────────────────────────────────────────────────────────────
          These answer "will I be all right", which is the question people open
          a money app carrying. They used to sit at the very bottom in a list
          called More, ranked level with "Add or import accounts". */}
      {accounts.length + manualAccounts.length > 0 && (
        <Group header="Plan">
          <Cell lead={<IconBadge color="var(--ios-green)"><Icons.ChartIcon /></IconBadge>} title="Retirement" subtitle="Model income, drawdown & scenarios" href="/finance/retirement" />
          <Cell lead={<IconBadge color="#8E5A3A"><Icons.SparkleIcon /></IconBadge>} title="Tax" subtitle="Your tax picture & AI tax advisor" href="/finance/tax" />
          <Cell lead={<IconBadge color="var(--ios-tint)"><Icons.SparkleIcon /></IconBadge>} title="Spending insights" subtitle="Where the money went, and what repeats" href="/finance/dashboard/insights" />
          <Cell lead={<IconBadge color="var(--ios-orange)"><Icons.BellIcon /></IconBadge>} title="Budgets" subtitle="Monthly limits, with alerts on Today" href="/finance/dashboard/budgets" />
        </Group>
      )}

      {householdGroups.length > 0 && (
        <Group
          header={`Household investments · ${fmtMoney(householdInvestTotal)}`}
          footer={householdHasFamily
            ? "Your accounts plus the family accounts switched on under Shared with me, added by what they are."
            : "Switch a family member's shared account on below to count it here."}
        >
          {householdGroups.map((g) => (
            <Cell
              key={g.kind}
              chevron={false}
              lead={<IconBadge color={g.kind === "stock" ? "#B5651D" : g.kind === "retirement" ? "var(--ios-green)" : "#C97A3A"}><Icons.TrendUpIcon /></IconBadge>}
              title={g.kind === "retirement" ? "Retirement plans" : g.kind === "stock" ? "Employer stock plans" : "Brokerage & other"}
              // Two spouses at one employer hold two plans with one name. A
              // family member's was already labelled; yours was not, so the
              // pair read as the same account listed twice.
              subtitle={g.list.map((a) => {
                const twin = g.list.some((b) => b !== a && b.name === a.name);
                const whose = a.owner !== "you" ? ` (${a.owner})` : twin ? " (yours)" : "";
                return `${a.name}${whose} ${fmtMoney(a.balance)}`;
              }).join(" · ")}
              trailing={<span className="ios-num">{fmtMoney(g.total)}</span>}
            />
          ))}
        </Group>
      )}

      {BUCKETS.map((b) => {
        const list = accountsByBucket[b.key];
        if (!list.length) return null;
        const isLiab = b.key === "credit" || b.key === "loan";
        const subtotal = list.reduce((s, a) => s + (a.current_balance ?? 0), 0);
        return (
          <Group
            key={b.key}
            header={`${b.label} · ${isLiab ? "−" : ""}${fmtMoney(Math.abs(subtotal))}`}
            footer={
              // A cash balance means nothing without the spending it has to
              // cover; an investment total means nothing without knowing how
              // much of it rides on one employer.
              b.key === "cash" && runwayMonths != null
                ? `${runwayMonths.toFixed(1)} months of spending at ${fmtMoney(cashflow.monthlySpending)}/mo`
                : b.key === "investment" && concentrationPct >= 0.1
                ? `${Math.round(concentrationPct * 100)}% of investable assets is employer stock — the same company that pays the salary`
                : undefined
            }
          >
            {list.map((a) => (
              <Cell
                key={a.id}
                chevron={false}
                lead={<IconBadge color={b.color}><Icons.WalletIcon /></IconBadge>}
                title={a.name}
                subtitle={[
                  a.subtype || a.type,
                  // $30k at 4% and $30k at 24% are different problems; the
                  // retirement module already knows which this is.
                  isLiab && rateFor(a.name) != null ? `${rateFor(a.name)!.toFixed(2)}% APR` : null,
                  a.mask ? `····${a.mask}` : null,
                  // "updated 3 days ago" buried among the other fragments read
                  // as detail rather than a warning. A stale account now says
                  // it plainly, because you cannot tell by looking at a balance.
                  staleItemIds.has(a.item_id)
                    ? (itemById.get(a.item_id)?.status === "error"
                        ? "⚠ not syncing"
                        : `⚠ stale · ${itemById.get(a.item_id)?.last_synced_at ? relativeTime(itemById.get(a.item_id)!.last_synced_at) : "never synced"}`)
                    : itemById.get(a.item_id)?.last_synced_at ? `updated ${relativeTime(itemById.get(a.item_id)!.last_synced_at)}` : null,
                ].filter(Boolean).join(" · ") || undefined}
                trailing={<span className="ios-num" style={isLiab ? { color: "var(--ios-red)" } : undefined}>{isLiab ? `−${fmtMoney(Math.abs(a.current_balance ?? 0))}` : fmtMoney(a.current_balance ?? 0)}</span>}
              />
            ))}
          </Group>
        );
      })}

      <ImportedAccounts
        accounts={[
          ...ownManualAccounts.map((a) => ({
            id: a.id, name: a.name, account_type: a.account_type ?? null, institution: a.institution ?? null,
            balance: a.balance ?? null, unvested_value: a.unvested_value ?? null, currency: a.currency ?? "USD", editable: true,
          })),
          ...sharedManual.map((a) => ({
            id: a.id, name: a.name, account_type: a.account_type ?? null, institution: a.institution ?? null,
            balance: a.balance ?? null, unvested_value: null, currency: a.currency ?? "USD", editable: false,
          })),
        ]}
      />

      {sharedWithMe.length > 0 && (
        <Group header="Shared with me">
          {sharedWithMe.map((s) => (
            <Cell
              key={s.id}
              chevron={false}
              lead={<IconBadge color="#B565A7"><Icons.PeopleIcon /></IconBadge>}
              title={s.account?.name ?? "Account"}
              subtitle={[s.owner?.full_name ? `from ${s.owner.full_name}` : null, s.include_in_portfolio ? "counted in net position" : "not counted"].filter(Boolean).join(" · ")}
              trailing={<span className="ios-num">{fmtMoney(s.account?.current_balance ?? null)}</span>}
            />
          ))}
        </Group>
      )}


      {transactions.length > 0 && (
        <Group header="Recent activity">
          {transactions.slice(0, 6).map((t) => (
            <Cell
              key={t.id}
              chevron={false}
              lead={<IconBadge color="#8E8E93"><Icons.WalletIcon /></IconBadge>}
              title={t.merchant_name || t.name}
              subtitle={new Date(`${t.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              trailing={<span className="ios-num" style={{ color: t.amount < 0 ? "var(--ios-green)" : "var(--ios-label)" }}>{t.amount < 0 ? "+" : "−"}{fmtMoney(Math.abs(t.amount))}</span>}
            />
          ))}
        </Group>
      )}

      {/* Plumbing, at the foot where plumbing belongs. */}
      <Group header="Manage">
        {items.length > 0 && (
          <Cell
            lead={<IconBadge color="var(--ios-green)"><Icons.WalletIcon /></IconBadge>}
            title="Connect another bank"
            subtitle="Add a second SimpleFIN connection"
            href="/finance/dashboard/import"
          />
        )}
        <Cell lead={<IconBadge color="#C97A3A"><Icons.TrendUpIcon /></IconBadge>} title="Investments" href="/investments" />
        <Cell lead={<IconBadge color="#8E8E93"><Icons.PlusIcon /></IconBadge>} title="Add or import accounts" href="/finance/dashboard/import" />
      </Group>

      {items.length > 0 && (
        <Group header="Institutions">
          {items.map((it) => (
            <Cell
              key={it.id}
              chevron={false}
              lead={<IconBadge color="var(--ios-tint)"><Icons.WalletIcon /></IconBadge>}
              title={it.institution_name}
              // A raw status token told nobody anything. Say whether it works,
              // and when it broke it now says why.
              subtitle={it.status === "error" && it.last_error
                ? it.last_error
                : it.status === "active" || it.status === "good" ? "Connected" : (it.status ?? "Unknown")}
              trailing={
                <span style={{ color: it.status === "error" ? "var(--ios-red)" : "var(--ios-label-2)" }}>
                  {it.status === "error" ? "Not syncing" : relativeTime(it.last_synced_at)}
                </span>
              }
            />
          ))}
        </Group>
      )}

      <div style={{ height: 12 }} />
    </div>
  );
}
