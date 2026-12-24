"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Cell, Segmented, Sparkline, BarRows, RadialGauge } from "@/components/ios";
import type { RetirementProfile, RetirementAccount, RetirementIncome, RetirementScenario, RetirementExpense, RetirementDebt } from "../types";
import { retirementIncomeAt } from "../_lib/cashflow";
import { buildCtx, returnForAge, runProjection, project, projectForScenario } from "../_lib/projection";
import { runMonteCarlo, MC_SIMS, MC_STDEV, MC_INFLATION_STDEV } from "../_lib/montecarlo";

/** Earliest age retirement income meaningfully flows (SS claim age, else retirement). */
function ssStartAge(incomes: RetirementIncome[]): number {
  const ss = incomes.filter((i) => i.type === "social_security").map((i) => i.ss_claim_age ?? 67);
  return ss.length ? Math.min(...ss) : 0;
}

interface Props {
  profile: RetirementProfile;
  accounts: RetirementAccount[];
  incomes: RetirementIncome[];
  scenario: RetirementScenario;
  expenses: RetirementExpense[];
  debts: RetirementDebt[];
}

function fmtMoney(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(n);
}

function fmtLarge(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return fmtMoney(n);
}

/** Short enough for an axis: $1.2M, $850k. */
function fmtAxis(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}k`;
  return `$${Math.round(n)}`;
}

function getSelectedSpend(scenario: RetirementScenario): number {
  const sel = scenario.selected_scenario as
    | "lean"
    | "balanced"
    | "abundant"
    | "custom";
  const key = `${sel}_monthly_spend` as keyof RetirementScenario;
  return scenario[key] as number;
}

// Checked for contrast on the card and for telling apart with colour-blindness;
// two are dashed as well, so colour is never the only difference.
const INK = "light-dark(#8A5A00, #F0B94A)";
const SERIES = [
  { key: "jobIncome" as const, label: "Job income", color: "light-dark(#14833F, #3AA566)", dash: "6 4" },
  { key: "ss" as const, label: "Social Security", color: "light-dark(#007C9E, #1E9DB0)", dash: undefined },
  { key: "pension" as const, label: "Pension", color: "light-dark(#4A55C4, #7E87F0)", dash: undefined },
  { key: "expenses" as const, label: "Spending", color: "light-dark(#B4480F, #D9722F)", dash: "10 4" },
];

/** The next round number up that splits evenly, so the axis reads $500k, $1M, $1.5M. */
function niceMax(v: number, ticks: number): number {
  const raw = v / ticks, mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find((m) => m * mag >= raw) ?? 10) * mag * ticks;
}

/** The card's real width, so type in the chart is drawn at the size it says. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(340);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}

const SHOCK_OPTIONS = [
  { value: "0" as const, label: "None" },
  { value: "10" as const, label: "−10%" },
  { value: "20" as const, label: "−20%" },
  { value: "30" as const, label: "−30%" },
];


export default function ProjectionTab({ profile, accounts, incomes, scenario, expenses, debts }: Props) {
  const [shown, setShown] = useState<Record<string, boolean>>({
    jobIncome: true, ss: true, pension: true, expenses: true,
  });
  function toggle(key: string) { setShown((s) => ({ ...s, [key]: !s[key] })); }

  const [box, W] = useWidth();
  // The age being read. Starts at retirement, the year most questions are about.
  const [pickedAge, setPickedAge] = useState<number>(profile.retirement_age);

  // Sequence-of-returns controls
  const [shockPct, setShockPct] = useState<"0" | "10" | "20" | "30">("0");
  const [shockAge, setShockAge] = useState<number>(profile.retirement_age);
  const [showMC, setShowMC] = useState<boolean>(false);
  // Display in today's (real) dollars vs future (nominal) dollars.
  const [realDollars, setRealDollars] = useState<boolean>(false);
  // Zoom: restrict the chart x-axis to an age window (y-axis rescales to fit).
  const [zoomStart, setZoomStart] = useState<number>(profile.current_age);
  const [zoomEnd, setZoomEnd] = useState<number>(profile.life_expectancy);

  const rawResult = project(profile, accounts, incomes, expenses, debts, scenario);

  // Deflator: nominal $ at `age` → today's dollars.
  const inflAt = (age: number) => Math.pow(1 + profile.inflation_rate, age - profile.current_age);
  const dv = (v: number, age: number) => (realDollars ? v / inflAt(age) : v);
  function deflateMap(m: Map<number, number>): Map<number, number> {
    if (!realDollars) return m;
    const r = new Map<number, number>();
    m.forEach((v, k) => r.set(k, v / inflAt(k)));
    return r;
  }

  // Legacy is judged on nominal figures (goal is today's-$ → nominal at end of plan),
  // independent of the display toggle.
  const lifeInflFactor = Math.pow(1 + profile.inflation_rate, profile.life_expectancy - profile.current_age);
  const legacyGoalNominal = (scenario.legacy_goal ?? 0) * lifeInflFactor;
  const hasLegacyGoal = (scenario.legacy_goal ?? 0) > 0;
  const legacyMetRaw = !hasLegacyGoal || rawResult.finalBalance >= legacyGoalNominal;

  // Net worth today (incl. home): investable portfolio + home value − all debts.
  // The home is NOT part of the spendable retirement portfolio above.
  const currentPortfolio = accounts.reduce((s, a) => s + (a.balance ?? 0), 0);
  const totalUnvested = accounts.reduce((s, a) => s + (a.unvested_value ?? 0), 0);
  const homeValue = scenario.home_value ?? 0;
  const totalDebt = debts.reduce((s, d) => s + (d.balance ?? 0), 0);
  const netWorth = currentPortfolio + homeValue - totalDebt;
  const potentialNetWorth = netWorth + totalUnvested;

  // Roth-conversion impact: compare the current plan (conversions on) with an
  // identical plan that skips them. Lifetime tax = income tax + IRMAA in retirement.
  const rothOn = !!scenario.roth_convert_enabled && (scenario.roth_convert_annual ?? 0) > 0;
  const noRothResult = useMemo(
    () => (rothOn ? project(profile, accounts, incomes, expenses, debts, { ...scenario, roth_convert_enabled: false }) : null),
    [rothOn, profile, accounts, incomes, expenses, debts, scenario],
  );
  const lifetimeTax = (r: typeof rawResult) => {
    let s = 0;
    for (let a = profile.retirement_age; a <= profile.life_expectancy; a++) s += (r.taxByAge.get(a) ?? 0) + (r.irmaaByAge.get(a) ?? 0);
    return s;
  };

  const result = realDollars ? {
    ...rawResult,
    portfolioByAge: deflateMap(rawResult.portfolioByAge),
    jobIncomeByAge: deflateMap(rawResult.jobIncomeByAge),
    ssIncomeByAge: deflateMap(rawResult.ssIncomeByAge),
    pensionIncomeByAge: deflateMap(rawResult.pensionIncomeByAge),
    expensesByAge: deflateMap(rawResult.expensesByAge),
    nestEgg: rawResult.nestEgg / inflAt(profile.retirement_age),
    safeMonthlyWithdrawal: rawResult.safeMonthlyWithdrawal / inflAt(profile.retirement_age),
    finalBalance: rawResult.finalBalance / inflAt(profile.life_expectancy),
  } : rawResult;

  const { portfolioByAge, jobIncomeByAge, ssIncomeByAge, pensionIncomeByAge, expensesByAge,
          nestEgg, safeMonthlyWithdrawal, depletionAge, runway, weightedReturn, finalBalance } = result;
  const legacyMet = legacyMetRaw;

  // Net need = lifestyle spend LESS the retirement income (SS/pension/bridge) that
  // covers part of it — the portfolio only has to fund the remainder. Evaluated at
  // the first full retirement year the income actually flows (SS often starts later).
  const grossAnnualNeed = getSelectedSpend(scenario) * 12 + scenario.annual_travel + scenario.monthly_health_premium * 12;
  const retIncomeAtRet = retirementIncomeAt(incomes, Math.max(profile.retirement_age, ssStartAge(incomes)), profile);
  const annualWithdrawalNeed = Math.max(0, grossAnnualNeed - retIncomeAtRet);
  const safeAnnualWithdrawal = nestEgg * 0.04;
  const gap = annualWithdrawalNeed - safeAnnualWithdrawal;
  const gapMonthly = gap / 12;
  // The plan actually falls short only if the detailed year-by-year model depletes.
  // Otherwise never contradict it with a "shortfall" headline.
  const showGap = gap > 0 && depletionAge != null;

  // Scenario comparison
  const leanResult = projectForScenario(profile, accounts, incomes, expenses, debts, scenario, "lean");
  const gainFractionShown = buildCtx(profile, accounts, incomes, expenses, debts, scenario).taxableGainFraction;
  const balancedResult = projectForScenario(profile, accounts, incomes, expenses, debts, scenario, "balanced");
  const abundantResult = projectForScenario(profile, accounts, incomes, expenses, debts, scenario, "abundant");

  const ages = Array.from({ length: zoomEnd - zoomStart + 1 }, (_, i) => zoomStart + i);
  const values = ages.map((a) => portfolioByAge.get(a) ?? 0);

  // ── Market-shock path (deterministic returns + one-year hit) ──────────────
  const shockFraction = parseInt(shockPct, 10) / 100;
  const shockResult = useMemo(() => {
    if (shockFraction <= 0) return null;
    const ctx = buildCtx(profile, accounts, incomes, expenses, debts, scenario);
    return runProjection(ctx, (age) => returnForAge(ctx, age), {
      shockAge,
      shockMult: 1 - shockFraction,
    });
  }, [profile, accounts, incomes, expenses, debts, scenario, shockFraction, shockAge]);

  // ── Monte-Carlo band + success rate ───────────────────────────────────────
  // The simulation itself lives in _lib/montecarlo so the plan document reads
  // the same numbers this chart shows.
  const mc = useMemo(() => {
    const ctx = buildCtx(profile, accounts, incomes, expenses, debts, scenario);
    return runMonteCarlo(ctx, ages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, accounts, incomes, expenses, debts, scenario]);

  // ── Chart geometry ─────────────────────────────────────────────────────────
  const PAD_L = 58;
  const PAD_R = 10;
  const chartW = W - PAD_L - PAD_R;

  // Panel A — portfolio
  const HA = 300;
  const PAD_TA = 24;
  const PAD_BA = 30;
  const chartHA = HA - PAD_TA - PAD_BA;

  // Panel B — annual cash flow
  const HB = 230;
  const PAD_TB = 16;
  const PAD_BB = 40;
  const chartHB = HB - PAD_TB - PAD_BB;

  function xPos(age: number) {
    return PAD_L + ((age - zoomStart) / Math.max(1, zoomEnd - zoomStart)) * chartW;
  }

  // Panel A y-scale: exclude the housing-windfall spike so pre-retirement growth
  // stays visible; include the shock path and Monte-Carlo p90 when shown.
  const windfallAmount = scenario.housing_windfall ?? 0;
  const zBand = mc.band.filter((b) => b.age >= zoomStart && b.age <= zoomEnd);
  const scaleVals: number[] = ages.map((a) => {
    const v = portfolioByAge.get(a) ?? 0;
    return a === profile.retirement_age && windfallAmount > 0 ? v - dv(windfallAmount, profile.retirement_age) : v;
  });
  if (showMC) scaleVals.push(...zBand.map((b) => dv(b.p90, b.age)));
  if (shockResult) scaleVals.push(...ages.map((a) => dv(shockResult.byAge.get(a) ?? 0, a)));
  const maxValA = niceMax(Math.max(...scaleVals, 1000) * 1.02, 4);

  function yPosA(val: number) {
    return PAD_TA + chartHA - (val / maxValA) * chartHA;
  }

  // Panel B y-scale: income/expense magnitudes only.
  const cashVals = ages.flatMap((a) => [
    jobIncomeByAge.get(a) ?? 0,
    ssIncomeByAge.get(a) ?? 0,
    pensionIncomeByAge.get(a) ?? 0,
    expensesByAge.get(a) ?? 0,
  ]);
  const maxValB = niceMax(Math.max(...cashVals, 1000) * 1.02, 3);

  function yPosB(val: number) {
    return PAD_TB + chartHB - (val / maxValB) * chartHB;
  }

  function cashPath(map: Map<number, number>): string {
    return ages
      .map((a, i) => `${i === 0 ? "M" : "L"}${xPos(a).toFixed(1)},${yPosB(map.get(a) ?? 0).toFixed(1)}`)
      .join(" ");
  }

  // Portfolio segments (Panel A)
  const preRetirementPoints = ages.filter((a) => a <= profile.retirement_age);
  const retiredPoints = ages.filter((a) => a >= profile.retirement_age);
  const depletedPoints = depletionAge != null ? retiredPoints.filter((a) => a >= depletionAge!) : [];
  const healthyRetiredPoints = depletionAge != null
    ? retiredPoints.filter((a) => a <= depletionAge!)
    : retiredPoints;

  function portfolioPath(pts: number[]): string {
    return pts
      .map((a, i) => `${i === 0 ? "M" : "L"}${xPos(a).toFixed(1)},${yPosA(portfolioByAge.get(a) ?? 0).toFixed(1)}`)
      .join(" ");
  }

  // Monte-Carlo band (p90 across, back along p10) + median line
  const mcBandPath = (() => {
    if (!showMC || mc.band.length < 2) return "";
    const top = zBand.map((b, i) => `${i === 0 ? "M" : "L"}${xPos(b.age).toFixed(1)},${yPosA(dv(b.p90, b.age)).toFixed(1)}`).join(" ");
    const bottom = zBand.slice().reverse().map((b) => `L${xPos(b.age).toFixed(1)},${yPosA(dv(b.p10, b.age)).toFixed(1)}`).join(" ");
    return `${top} ${bottom} Z`;
  })();
  const mcMedianPath = showMC
    ? zBand.map((b, i) => `${i === 0 ? "M" : "L"}${xPos(b.age).toFixed(1)},${yPosA(dv(b.p50, b.age)).toFixed(1)}`).join(" ")
    : "";

  const shockPath = shockResult
    ? ages.map((a, i) => `${i === 0 ? "M" : "L"}${xPos(a).toFixed(1)},${yPosA(dv(shockResult.byAge.get(a) ?? 0, a)).toFixed(1)}`).join(" ")
    : "";

  // Panel A y-axis ticks
  const yTicks = 4;
  const yTickValues = Array.from({ length: yTicks + 1 }, (_, i) => (maxValA * i) / yTicks);
  // Panel B y-axis ticks
  const yTickValuesB = Array.from({ length: 4 }, (_, i) => (maxValB * i) / 3);

  // Bridge job note
  const hasBridgeJob = incomes.some(
    (inc) => inc.type === "part_time" && (inc.start_age ?? profile.retirement_age) >= profile.retirement_age
  );

  const age = Math.min(zoomEnd, Math.max(zoomStart, pickedAge));
  const at = (m: Map<number, number>) => m.get(age) ?? 0;
  // Touch, pen and mouse alike: the nearest year under the finger.
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.type === "pointermove" && e.pointerType !== "mouse" && e.buttons === 0) return;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setPickedAge(Math.round(zoomStart + Math.min(1, Math.max(0, (x - PAD_L) / chartW)) * (zoomEnd - zoomStart)));
  };
  const zoomed = zoomStart !== profile.current_age || zoomEnd !== profile.life_expectancy;
  const nearRetire = profile.retirement_age >= zoomStart && profile.retirement_age <= zoomEnd;

  // Key ages for table
  const tableAges = [
    profile.current_age,
    profile.retirement_age,
    70,
    75,
    80,
    85,
    profile.life_expectancy,
  ].filter((a, idx, arr) => a >= profile.current_age && a <= profile.life_expectancy && arr.indexOf(a) === idx);

  // Health hue for the headline sparkline / gauge.
  const healthColor = depletionAge != null || !legacyMet ? "var(--ios-red)" : "var(--ios-green)";

  // Plan-confidence ratio: share of retirement years the portfolio survives, and
  // — if a legacy goal is set — whether the plan also funds that bequest.
  const retirementSpan = profile.life_expectancy - profile.retirement_age;
  const survivedSpan =
    depletionAge != null ? Math.max(0, depletionAge - profile.retirement_age) : retirementSpan;
  let survivalRatio = retirementSpan > 0 ? Math.min(1, survivedSpan / retirementSpan) : 1;
  if (depletionAge == null && hasLegacyGoal && !legacyMet) {
    survivalRatio = Math.min(survivalRatio, legacyGoalNominal > 0 ? finalBalance / legacyGoalNominal : 1);
  }

  // Round ages, plus both ends, with room for each label.
  const step = [5, 10, 20].find((n) => (n / Math.max(1, zoomEnd - zoomStart)) * chartW >= 38) ?? 20;
  const xLabelAges = [zoomStart, ...ages.filter((a) => a % step === 0 && xPos(a) - xPos(zoomStart) > 30 && xPos(zoomEnd) - xPos(a) > 30), zoomEnd];

  return (
    <div>
      {/* Hero — projected nest egg + plan-confidence gauge + projection curve */}
      <div className="ios-list" style={{ margin: "0 0 8px", padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="ios-footnote" style={{ color: "var(--ios-label-2)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              Projected nest egg
            </div>
            <div className="ios-num" style={{ fontSize: 34, fontWeight: 700, letterSpacing: "-0.01em", marginTop: 2 }}>
              {fmtLarge(nestEgg)}
            </div>
            <div className="ios-subhead" style={{ marginTop: 2, color: healthColor }}>
              At age {profile.retirement_age} ·{" "}
              {depletionAge != null
                ? `funds run out at ${depletionAge}`
                : !legacyMet
                  ? `ends below your ${fmtLarge(scenario.legacy_goal)} legacy goal`
                  : "outlives your plan"}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
            <RadialGauge
              value={survivalRatio}
              color={healthColor}
              size={72}
              label="Years funded"
              center={
                <span className="ios-num" style={{ fontSize: 17, fontWeight: 700 }}>
                  {Math.round(survivalRatio * 100)}%
                </span>
              }
            />
            <div className="ios-caption" style={{ color: "var(--ios-label-2)", textAlign: "center" }}>
              {Math.round(mc.successRate * 100)}% of runs last to {profile.life_expectancy}
              {mc.medianDepletionAge != null && (
                <> · when they don&rsquo;t, money typically runs out at {Math.round(mc.medianDepletionAge)}</>
              )}
            </div>
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <Sparkline points={values} color={healthColor} width={320} height={52} />
        </div>
        <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 6 }}>
          Age {profile.current_age} → {profile.life_expectancy}
        </div>
      </div>

      {/* Net worth today (incl. home and/or unvested stock plan) */}
      {(homeValue > 0 || totalUnvested > 0) && (
        <div className="ios-list" style={{ margin: "0 0 8px", padding: 16 }}>
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            Net worth today{homeValue > 0 ? " · incl. home" : ""}
          </div>
          <div className="ios-num" style={{ fontSize: 28, fontWeight: 700, marginTop: 2 }}>{fmtLarge(netWorth)}</div>
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 4 }}>
            Portfolio {fmtLarge(currentPortfolio)}
            {homeValue > 0 ? <> + home {fmtLarge(homeValue)}</> : null}
            {totalDebt > 0 ? <> − debts {fmtLarge(totalDebt)}</> : null}
            {scenario.home_address ? <span style={{ color: "var(--ios-label-3)" }}> · {scenario.home_address}</span> : null}
          </div>
          {totalUnvested > 0 && (
            <div className="ios-footnote" style={{ color: "var(--ios-tint)", marginTop: 6, fontWeight: 500 }}>
              Potential {fmtLarge(potentialNetWorth)} · incl. {fmtLarge(totalUnvested)} unvested stock plan
            </div>
          )}
        </div>
      )}

      {/* Roth-conversion impact */}
      {rothOn && noRothResult && (() => {
        const taxWith = lifetimeTax(rawResult);
        const taxWithout = lifetimeTax(noRothResult);
        const endWith = rawResult.finalBalance;
        const endWithout = noRothResult.finalBalance;
        const taxSaved = taxWithout - taxWith;
        return (
          <div className="ios-list" style={{ margin: "0 0 8px", padding: 16 }}>
            <div className="ios-footnote" style={{ color: "var(--ios-label-2)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              Roth-conversion impact
            </div>
            <div className="ios-subhead" style={{ color: taxSaved >= 0 ? "var(--ios-green)" : "var(--ios-red)", marginTop: 4, lineHeight: 1.5 }}>
              <strong>{taxSaved >= 0 ? "Saves" : "Costs"} {fmtLarge(Math.abs(taxSaved))}</strong> in lifetime tax + IRMAA
              {" "}and ends with <strong>{fmtLarge(endWith - endWithout >= 0 ? endWith - endWithout : 0)}</strong> more.
            </div>
            <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 6 }}>
              Lifetime tax: {fmtLarge(taxWith)} with conversions vs {fmtLarge(taxWithout)} without · ending balance {fmtLarge(endWith)} vs {fmtLarge(endWithout)}
            </div>
          </div>
        );
      })()}

      {/* Gap / surplus callout */}
      {nestEgg > 0 && (
        <div className="ios-list" style={{ margin: "0 0 8px", padding: 16 }}>
          <div className="ios-subhead" style={{ color: "var(--ios-label)", lineHeight: 1.5 }}>
            {showGap ? (
              <>
                <strong style={{ color: "var(--ios-orange)" }}>Gap: {fmtMoney(gapMonthly)}/mo</strong> — after Social Security,
                pension and bridge income, your projected safe withdrawal still falls short and the plan depletes at{" "}
                {depletionAge}. Consider extending contributions, reducing scenario spend, or delaying retirement.
              </>
            ) : depletionAge != null ? (
              <>
                <strong style={{ color: "var(--ios-orange)" }}>Runs out at {depletionAge}</strong> — the first-year withdrawal looks
                affordable, but the year-by-year model (taxes, healthcare, required distributions, entered outflows) depletes the
                portfolio before {profile.life_expectancy}. Use the inspector to see which year turns.
              </>
            ) : (
              <>
                <strong style={{ color: "var(--ios-green)" }}>On track</strong> — after Social Security, pension and bridge
                income, your portfolio outlives your plan at this spending level.
              </>
            )}
          </div>
        </div>
      )}

      {/* Summary metrics */}
      <h2 className="sec-title" style={{ padding: "18px 0 10px" }}>Summary</h2>
      <div className="ios-list" style={{ margin: 0 }}>
        <Cell
          chevron={false}
          title="Safe monthly withdrawal"
          subtitle="4% rule"
          trailing={<span className="ios-num">{fmtMoney(safeMonthlyWithdrawal)}</span>}
        />
        <Cell
          chevron={false}
          title="Portfolio depletion"
          subtitle={depletionAge != null ? "funds exhausted" : "surplus at end of life"}
          trailing={
            <span className="ios-num" style={{ color: depletionAge != null ? "var(--ios-red)" : "var(--ios-green)" }}>
              {depletionAge != null ? `Age ${depletionAge}` : "Outlives plan"}
            </span>
          }
        />
        <Cell
          chevron={false}
          title="Retirement runway"
          subtitle={runway === "lifetime" ? "portfolio survives" : "from retirement"}
          trailing={<span className="ios-num">{runway === "lifetime" ? "Lifetime" : `${runway} years`}</span>}
        />
        <Cell
          chevron={false}
          title="Estate at end of plan"
          subtitle={hasLegacyGoal ? (legacyMet ? `meets your ${fmtLarge(scenario.legacy_goal)} goal` : `below your ${fmtLarge(scenario.legacy_goal)} goal`) : "no legacy goal set"}
          trailing={
            <span className="ios-num" style={{ color: hasLegacyGoal ? (legacyMet ? "var(--ios-green)" : "var(--ios-red)") : "var(--ios-label)" }}>
              {fmtLarge(finalBalance)}
            </span>
          }
        />
      </div>

      {/* Portfolio projection */}
      <h2 className="sec-title" style={{ padding: "18px 0 10px" }}>Portfolio projection</h2>
      <div className="plain-card" style={{ padding: 16 }}>
        <div ref={box}>
          {accounts.length === 0 && <p className="ios-subhead" style={{ marginBottom: 12 }}>No accounts are in this plan yet, so there’s nothing to grow. Add one under Accounts.</p>}
          <div aria-live="polite">
            <p className="ios-subhead muted">At age {age}{age === profile.retirement_age ? ", when you retire" : ""}</p>
            <p className="ios-num" style={{ fontSize: 32, lineHeight: "38px", fontWeight: 600, color: depletionAge != null && age >= depletionAge ? "var(--danger)" : undefined }}>{fmtLarge(at(portfolioByAge))}</p>
            {shockResult && <p className="ios-subhead">{fmtLarge(dv(shockResult.byAge.get(age) ?? 0, age))} after a {shockPct}% drop at {shockAge}</p>}
            <p className="ios-subhead muted">{realDollars ? "In today’s dollars" : "In future dollars, before adjusting for inflation"}</p>
          </div>

          <svg viewBox={`0 0 ${W} ${HA}`} width={W} height={HA} style={{ display: "block", width: "100%", height: HA, touchAction: "pan-y", cursor: "crosshair", marginTop: 8 }}
            role="img" aria-label={`Portfolio by age: ${fmtLarge(portfolioByAge.get(zoomStart) ?? 0)} at ${zoomStart}, ${fmtLarge(nestEgg)} at retirement, ${fmtLarge(portfolioByAge.get(zoomEnd) ?? 0)} at ${zoomEnd}`}
            onPointerDown={pick} onPointerMove={pick}>
            <defs><clipPath id="panelAClip"><rect x={PAD_L} y={PAD_TA - 4} width={chartW + PAD_R} height={chartHA + 6} /></clipPath></defs>
            {yTickValues.map((val, i) => (
              <g key={i}>
                <line x1={PAD_L} x2={W - PAD_R} y1={yPosA(val)} y2={yPosA(val)} stroke="var(--pf-rule-2)" strokeWidth={i === 0 ? 1.5 : 1} opacity={i === 0 ? 1 : 0.6} />
                <text x={PAD_L - 8} y={yPosA(val) + 4.5} textAnchor="end" fontSize="13" fill="var(--ios-label-2)">{fmtAxis(val)}</text>
              </g>
            ))}
            {profile.retirement_age > zoomStart && nearRetire && (() => {
              const x = xPos(profile.retirement_age), left = x > W - 110;
              return <g><line x1={x} x2={x} y1={PAD_TA - 8} y2={HA - PAD_BA} stroke="var(--ios-label-3)" strokeWidth="1.5" strokeDasharray="4 4" /><text x={x + (left ? -6 : 6)} y={PAD_TA - 9} textAnchor={left ? "end" : "start"} fontSize="13" fontWeight="600" fill="var(--ios-label)">Retire at {profile.retirement_age}</text></g>;
            })()}
            <g clipPath="url(#panelAClip)">
              {showMC && mcBandPath && <path d={mcBandPath} fill={INK} fillOpacity="0.18" />}
              {showMC && mcMedianPath && <path d={mcMedianPath} fill="none" stroke={INK} strokeWidth="1.5" strokeDasharray="2 4" />}
              <path d={`${portfolioPath(ages)} L${xPos(zoomEnd)},${yPosA(0)} L${xPos(zoomStart)},${yPosA(0)} Z`} fill={INK} fillOpacity={showMC ? 0 : 0.1} />
              {preRetirementPoints.length > 1 && <path d={portfolioPath(preRetirementPoints)} fill="none" stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />}
              {healthyRetiredPoints.length > 1 && <path d={portfolioPath(healthyRetiredPoints)} fill="none" stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />}
              {depletedPoints.length > 1 && <path d={portfolioPath(depletedPoints)} fill="none" stroke="var(--danger)" strokeWidth="3" strokeLinecap="round" />}
              {shockResult && shockPath && <path d={shockPath} fill="none" stroke="var(--danger)" strokeWidth="2" strokeDasharray="7 5" strokeLinecap="round" />}
            </g>
            {depletionAge != null && depletionAge >= zoomStart && depletionAge <= zoomEnd && (() => {
              const x = xPos(depletionAge), left = x > W - 120;
              return <g><circle cx={x} cy={yPosA(0)} r="5" fill="var(--danger)" /><text x={x + (left ? -8 : 8)} y={yPosA(0) - 10} textAnchor={left ? "end" : "start"} fontSize="13" fontWeight="600" fill="var(--danger)">Runs out at {depletionAge}</text></g>;
            })()}
            <line x1={xPos(age)} x2={xPos(age)} y1={PAD_TA} y2={HA - PAD_BA} stroke="var(--ios-label)" strokeWidth="1.5" />
            <circle cx={xPos(age)} cy={yPosA(Math.min(maxValA, at(portfolioByAge)))} r="6" fill={INK} stroke="var(--ios-bg-elevated)" strokeWidth="2.5" />
            {xLabelAges.map((a) => <text key={a} x={xPos(a)} y={HA - 9} textAnchor={a === zoomEnd ? "end" : "middle"} fontSize="13" fill="var(--ios-label-2)">{a}</text>)}
          </svg>

          <label className="ios-subhead muted" style={{ display: "block" }}>Slide to any age
            <input type="range" className="age-range" min={zoomStart} max={zoomEnd} value={age} onChange={(e) => setPickedAge(Number(e.target.value))} aria-valuetext={`Age ${age}, ${fmtLarge(at(portfolioByAge))}`} />
          </label>

          <div className="chip-row" style={{ marginTop: 6 }}>
            <button type="button" className="ios-chip" aria-pressed={realDollars} onClick={() => setRealDollars((v) => !v)}>Today’s dollars</button>
            <button type="button" className="ios-chip" aria-pressed={showMC} onClick={() => setShowMC((v) => !v)}>Good and bad markets</button>
          </div>
          {showMC && <p className="ios-subhead muted" style={{ marginTop: 10 }}>The shaded band holds the middle 80% of {MC_SIMS} simulated markets. The dotted line is the halfway result.</p>}

          <h3 style={{ fontSize: 16, fontWeight: 600, margin: "22px 0 8px" }}>Money in and out each year</h3>
          <div className="series-key" role="group" aria-label="Lines to show">
            {SERIES.map((x) => (
              <button type="button" key={x.key} aria-pressed={!!shown[x.key]} onClick={() => toggle(x.key)}>
                <svg width="22" height="10" aria-hidden><line x1="1" x2="21" y1="5" y2="5" stroke={x.color} strokeWidth="3" strokeDasharray={x.dash} /></svg>
                <span>{x.label}</span><b className="ios-num">{shown[x.key] ? fmtLarge(at({ jobIncome: jobIncomeByAge, ss: ssIncomeByAge, pension: pensionIncomeByAge, expenses: expensesByAge }[x.key])) : "Hidden"}</b>
              </button>
            ))}
          </div>
          <svg viewBox={`0 0 ${W} ${HB}`} width={W} height={HB} style={{ display: "block", width: "100%", height: HB, touchAction: "pan-y", cursor: "crosshair", marginTop: 8 }}
            role="img" aria-label="Yearly job income, Social Security, pension and spending by age" onPointerDown={pick} onPointerMove={pick}>
            <defs><clipPath id="panelBClip"><rect x={PAD_L} y={PAD_TB - 4} width={chartW + PAD_R} height={chartHB + 6} /></clipPath></defs>
            {yTickValuesB.map((val, i) => (
              <g key={i}>
                <line x1={PAD_L} x2={W - PAD_R} y1={yPosB(val)} y2={yPosB(val)} stroke="var(--pf-rule-2)" strokeWidth={i === 0 ? 1.5 : 1} opacity={i === 0 ? 1 : 0.6} />
                <text x={PAD_L - 8} y={yPosB(val) + 4.5} textAnchor="end" fontSize="13" fill="var(--ios-label-2)">{fmtAxis(val)}</text>
              </g>
            ))}
            <g clipPath="url(#panelBClip)">
              {SERIES.filter((x) => shown[x.key]).map((x) => <path key={x.key} d={cashPath({ jobIncome: jobIncomeByAge, ss: ssIncomeByAge, pension: pensionIncomeByAge, expenses: expensesByAge }[x.key])} fill="none" stroke={x.color} strokeWidth="2.5" strokeDasharray={x.dash} strokeLinejoin="round" />)}
            </g>
            <line x1={xPos(age)} x2={xPos(age)} y1={PAD_TB} y2={HB - PAD_BB} stroke="var(--ios-label)" strokeWidth="1.5" />
            {xLabelAges.map((a) => <text key={a} x={xPos(a)} y={HB - PAD_BB + 22} textAnchor={a === zoomEnd ? "end" : "middle"} fontSize="13" fill="var(--ios-label-2)">{a}</text>)}
          </svg>

          <details className="coach" open={shockFraction > 0 || zoomed || undefined}>
            <summary>Test a market drop, or zoom in</summary>
            <div className="stack" style={{ paddingBottom: 10 }}>
              <div className="stack" style={{ gap: 6 }}>
                <span className="ios-subhead">One-time market drop</span>
                <Segmented options={SHOCK_OPTIONS} value={shockPct} onChange={(v) => setShockPct(v)} ariaLabel="One-time market drop" style={{ margin: 0 }} />
              </div>
              {shockFraction > 0 && <label className="ios-subhead">At age {shockAge}<input type="range" className="age-range" min={profile.current_age} max={profile.life_expectancy} value={shockAge} onChange={(e) => setShockAge(Number(e.target.value))} /></label>}
              <label className="ios-subhead">Show from age {zoomStart}<input type="range" className="age-range" min={profile.current_age} max={profile.life_expectancy - 5} value={zoomStart} onChange={(e) => setZoomStart(Math.min(Number(e.target.value), zoomEnd - 5))} /></label>
              <label className="ios-subhead">To age {zoomEnd}<input type="range" className="age-range" min={profile.current_age + 5} max={profile.life_expectancy} value={zoomEnd} onChange={(e) => setZoomEnd(Math.max(Number(e.target.value), zoomStart + 5))} /></label>
              {zoomed && <button type="button" className="text-btn text-btn--start" onClick={() => { setZoomStart(profile.current_age); setZoomEnd(profile.life_expectancy); }}>Show the whole plan</button>}
            </div>
          </details>
        </div>

        {/* Shock outcome note */}
        {shockResult && (
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 8, lineHeight: 1.4 }}>
            With a one-time −{parseInt(shockPct, 10)}% market hit at age {shockAge}, the portfolio{" "}
            {shockResult.depletionAge != null
              ? <>now depletes at <strong style={{ color: "var(--ios-red)" }}>age {shockResult.depletionAge}</strong>.</>
              : <><strong style={{ color: "var(--ios-green)" }}>still survives</strong> your plan.</>}
          </div>
        )}
        {/* Every figure above is the output of these. A success rate carries the
            authority of a measurement while being the product of a dozen
            judgements — so the judgements are stated here rather than buried in
            the engine, with a link to the tab that changes each one. */}
        <details style={{ marginTop: 12, borderTop: "0.5px solid var(--ios-separator)", paddingTop: 10 }}>
          <summary className="ios-caption" style={{ color: "var(--ios-tint)", fontWeight: 700, cursor: "pointer" }}>
            What this assumes
          </summary>
          <div className="ios-caption" style={{ color: "var(--ios-label-2)", marginTop: 8, display: "flex", flexDirection: "column", gap: 5, lineHeight: 1.45 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Return, weighted across accounts</span>
              <span className="ios-num">{(weightedReturn * 100).toFixed(1)}%{profile.retirement_return != null && <> · {(profile.retirement_return * 100).toFixed(1)}% after retiring</>}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Return volatility (one standard deviation)</span>
              <span className="ios-num">{Math.round(MC_STDEV * 100)}%</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Inflation</span>
              <span className="ios-num">{(profile.inflation_rate * 100).toFixed(1)}% ± {Math.round(MC_INFLATION_STDEV * 100)}%</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Taxable withdrawals treated as gain</span>
              <span className="ios-num">{Math.round(gainFractionShown * 100)}%</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Life expectancy</span>
              <span className="ios-num">{profile.life_expectancy}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>Discretionary spending over time</span>
              <span className="ios-num">{scenario.spending_smile_enabled ? "declines mid-retirement" : "flat in real terms"}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <span>First death modelled</span>
              <span className="ios-num">{scenario.survivor_enabled ? `at ${scenario.survivor_age ?? "—"}` : "no"}</span>
            </div>
            <div style={{ color: "var(--ios-label-3)", marginTop: 4 }}>
              Returns, inflation and life expectancy are set on the Accounts and Scenarios tabs;
              cost basis is per account. Social Security thresholds are held at their statutory
              amounts, which are not indexed to inflation.
            </div>
          </div>
        </details>

        {showMC && (
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 6, lineHeight: 1.4 }}>
            <strong style={{ color: mc.successRate >= 0.8 ? "var(--ios-green)" : mc.successRate >= 0.5 ? "var(--ios-orange)" : "var(--ios-red)" }}>
              {Math.round(mc.successRate * 100)}%
            </strong>{" "}of {MC_SIMS} runs keep a positive balance to age {profile.life_expectancy}.{" "}
            {mc.failures > 0 ? (
              <>
                Of the {mc.failures} that don&rsquo;t, the money is gone by age{" "}
                <strong>{Math.round(mc.medianDepletionAge ?? 0)}</strong> in the typical case and by{" "}
                <strong>{Math.round(mc.earlyDepletionAge ?? 0)}</strong> in the worst tenth — the gap between
                those two is how much warning you would get.
              </>
            ) : (
              <>No run depletes the portfolio.</>
            )}{" "}
            A bad-but-not-broke run (10th percentile) ends with {fmtLarge(mc.p10Final)}; the median ends with {fmtLarge(mc.medianFinal)}.
          </div>
        )}
      </div>

      {/* Bridge job note */}
      {hasBridgeJob && (
        <div className="ios-footnote" style={{ color: "var(--ios-label-2)", padding: "7px 4px 0", lineHeight: 1.4 }}>
          Part-time / consulting income is modeled as a bridge job reducing portfolio withdrawals.
        </div>
      )}

      {/* Scenario comparison */}
      <h2 className="sec-title" style={{ padding: "18px 0 10px" }}>Scenario comparison</h2>
      <div className="ios-list" style={{ margin: 0 }}>
        <BarRows
          items={(
            [
              { key: "lean", label: "Lean & Purposeful", result: leanResult },
              { key: "balanced", label: "Balanced Living", result: balancedResult },
              { key: "abundant", label: "Abundant & Active", result: abundantResult },
            ] as const
          ).map(({ key, label, result: r }) => {
            const retirementYears = profile.life_expectancy - profile.retirement_age;
            const survivedYears =
              r.depletionAge != null
                ? Math.max(0, r.depletionAge - profile.retirement_age)
                : retirementYears;
            const active = scenario.selected_scenario === key;
            return {
              label: active ? `${label} · Current` : label,
              value: survivedYears,
              display:
                r.depletionAge != null
                  ? `Depletes age ${r.depletionAge}`
                  : `Survives to ${profile.life_expectancy}`,
              color: r.depletionAge != null ? "var(--ios-finance)" : "var(--ios-green)",
            };
          })}
        />
      </div>

      {/* Key age table */}
      <h2 className="sec-title" style={{ padding: "18px 0 10px" }}>Portfolio at key ages</h2>
      <div className="ios-list" style={{ margin: 0 }}>
        {tableAges.map((age) => {
          const val = portfolioByAge.get(age) ?? 0;
          const isRetired = age >= profile.retirement_age;
          const isDepleted = depletionAge != null && age >= depletionAge;
          return (
            <Cell
              key={age}
              chevron={false}
              title={
                <span className="ios-num">
                  Age {age}
                  {age === profile.retirement_age && (
                    <span className="ios-caption" style={{ color: "var(--ios-finance)", marginLeft: 8, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                      retire
                    </span>
                  )}
                </span>
              }
              subtitle={isRetired ? "Retirement" : "Accumulation"}
              trailing={
                <span
                  className="ios-num"
                  style={{ color: isDepleted ? "var(--ios-red)" : val > 0 ? "var(--ios-label)" : "var(--ios-label-2)" }}
                >
                  {isDepleted ? "Depleted" : fmtLarge(val)}
                </span>
              }
            />
          );
        })}
      </div>

      <div style={{ height: 12 }} />
    </div>
  );
}
