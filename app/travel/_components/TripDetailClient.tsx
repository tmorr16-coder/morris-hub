"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { endZone, groupByDay, startZone, tripState, type TripSegment } from "@/lib/trips";
import { formatInZone, localZone } from "@/lib/travel-timezones";
import { dueLabel, nextTask, openNights, tripTasks, addDays, daysBetween, type TripTask } from "@/lib/trip-tasks";

import { cleanPlan, suggestPacking, type TripPlan } from "@/lib/trip-plan";

const KINDS: [TripSegment["kind"], string][] = [["flight", "Flight"], ["hotel", "Hotel"], ["car", "Car"], ["rail", "Train"], ["activity", "Tickets or dinner"]];
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });
const shortDay = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const uid = () => Math.random().toString(36).slice(2, 10);
const clock = (t: string) => new Date(`2000-01-01T${t}:00`).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

interface Trip {
  plan?: unknown;
  id: string; name: string; origin: string | null; destination: string | null;
  depart_date: string | null; return_date: string | null; travelers: number | null; status: string | null;
  checklist?: Record<string, boolean> | null;
}
type Segment = TripSegment & { id: string };
interface Alert { id: string; segment_id: string | null; kind: string; send_at: string; sent_at: string | null; title: string }

const ALERT_LABEL: Record<string, string> = {
  checkin: "Check-in reminder",
  leave_for_airport: "Leave for the airport",
  hotel_checkin: "Hotel check-in",
  trip_tomorrow: "Trip starts tomorrow",
};

/** A time on the clock of wherever it happens ("8:15 PM EDT"). */
function time(iso?: string | null, tz?: string | null): string {
  return formatInZone(iso, tz);
}
function dayLabel(day: string): string {
  if (day === "unscheduled") return "No time set";
  // `day` is already a local calendar date; render it without re-zoning.
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

const TABS = ["Overview", "Days", "Bookings", "Packing"] as const;

export default function TripDetailClient({ trip, segments, alerts, today }: { trip: Trip; segments: Segment[]; alerts: Alert[]; today: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [adding, setAdding] = useState<TripSegment["kind"] | null>(null);
  const [ticked, setTicked] = useState<Record<string, boolean>>(trip.checklist ?? {});
  const [plan, setPlan] = useState<TripPlan>(() => cleanPlan(trip.plan));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [dayForm, setDayForm] = useState<{ id: string | null; d: string; time: string; t: string } | null>(null);
  const [packing, setPacking] = useState("");
  const [cost, setCost] = useState({ t: "", amount: "" });
  const [budget, setBudget] = useState(plan.budget ? String(plan.budget) : "");
  const state = tripState(trip, segments);
  const tasks = tripTasks(trip, segments, ticked);
  const next = nextTask(tasks);
  const gaps = ticked.no_hotel ? [] : openNights(trip, segments);
  const nights = trip.depart_date && trip.return_date ? Math.max(0, daysBetween(trip.depart_date, trip.return_date)) : 0;

  const patch = (body: unknown) => fetch(`/api/travel/trips/${trip.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.ok).catch(() => false);

  // Saves go one at a time and the newest list wins, so ticking fast can't put an older one back.
  const waiting = useRef<TripPlan | null>(null), saving = useRef(false), saved = useRef(plan);
  async function save(p: TripPlan) {
    setPlan(p); setErr(""); waiting.current = p;
    if (saving.current) return;
    saving.current = true;
    while (waiting.current) {
      const now: TripPlan = waiting.current; waiting.current = null;
      if (await patch({ plan: now })) saved.current = now;
      else { waiting.current = null; setPlan(saved.current); setErr("That didn’t save. Check your connection and try again."); }
    }
    saving.current = false;
  }

  async function tick(key: string, done: boolean) {
    const before = ticked;
    setTicked({ ...ticked, [key]: done }); setErr("");
    if (!(await patch({ check: { key, done } }))) { setTicked(before); setErr("That didn’t save. Try again."); }
  }
  const book = (k: TripSegment["kind"]) => { setTab("Bookings"); setAdding(k); setTimeout(() => document.getElementById("add-booking")?.scrollIntoView({ block: "center" }), 50); };
  const act = (t: TripTask, cls: string) => t.auto
    ? <button type="button" className={cls} onClick={() => book(t.add!)}>Add booking</button>
    : t.key === "pack" && !t.done ? <button type="button" className={cls} onClick={() => setTab("Packing")}>Open list</button>
    : <button type="button" className={cls} onClick={() => tick(t.key, !t.done)}>{t.done ? "Undo" : "Done"}</button>;

  async function removeSegment(id: string) {
    if (!confirm("Remove this booking?")) return;
    setBusy(true); setErr("");
    const ok = await fetch(`/api/travel/trips/${trip.id}?segment=${id}`, { method: "DELETE" }).then((r) => r.ok).catch(() => false);
    setBusy(false);
    if (!ok) setErr("That didn’t save. Try again.");
    router.refresh();
  }

  const name = (s: Segment) => s.title || [s.carrier, s.number].filter(Boolean).join(" ") || KINDS.find(([k]) => k === s.kind)?.[1] || "Booking";
  const booked = groupByDay(segments);
  const dates = trip.depart_date ? Array.from({ length: Math.min(nights, 60) + 1 }, (_, i) => addDays(trip.depart_date!, i)) : [];
  const packed = plan.pack?.filter((x) => x.on).length ?? 0;
  const spent = plan.costs.reduce((n, c) => n + c.amount, 0);
  const togo = trip.depart_date ? daysBetween(today, trip.depart_date) : null;

  const saveDay = () => {
    if (!dayForm?.t.trim()) return;
    const item = { id: dayForm.id ?? uid(), d: dayForm.d, time: dayForm.time || null, t: dayForm.t.trim() };
    save({ ...plan, days: [...plan.days.filter((x) => x.id !== item.id), item] }); setDayForm(null);
  };

  return (
    <>
      <div className="page-pad" style={{ paddingTop: 0, paddingBottom: 0 }}>
        <p className="muted">{[trip.destination, trip.depart_date ? `${shortDay(trip.depart_date)}${trip.return_date && trip.return_date !== trip.depart_date ? ` to ${shortDay(trip.return_date)}` : ""}` : "No dates yet", (trip.travelers ?? 0) > 1 ? `${trip.travelers} people` : ""].filter(Boolean).join(", ")}</p>
      </div>
      <nav className="page-tabs" aria-label="Trip" style={{ "--section": "light-dark(#0B6E7C, #6FD0DD)" } as React.CSSProperties}>
        {TABS.map((t) => <button key={t} type="button" aria-current={t === tab ? "page" : undefined} onClick={() => setTab(t)}>{t}</button>)}
      </nav>
      <div className="page-pad wide stack stack--lg" style={{ "--section": "light-dark(#0B6E7C, #6FD0DD)" } as React.CSSProperties}>
        {err && <p className="err" role="alert">{err}</p>}

        {tab === "Overview" && (
          <>
            {!trip.depart_date && <p>Add dates to this trip and its checklist builds itself.</p>}
            {state === "active" && (
              <section className="stack"><h2 className="sec-title">Today</h2>{dayList(today)}</section>
            )}
            {state !== "past" && tasks.length > 0 && (
              <>
                <div className="hero hero--travel">
                  <div>
                    <p>{togo !== null && togo > 0 ? `${togo} day${togo === 1 ? "" : "s"} to go. ` : ""}{tasks.filter((t) => t.done).length} of {tasks.length} done</p>
                    <strong>{next ? next.title : "You’re ready"}</strong>
                    <p>{next ? dueLabel(next.due, today) : "Nothing left on the list."}</p>
                  </div>
                  {next && act(next, "btn2")}
                </div>
                <section className="stack">
                  <h2 className="sec-title">Checklist</h2>
                  <div className="plain-card">
                    {tasks.map((t) => (
                      <div key={t.key} className="line">
                        <span className="line-main"><b style={t.done ? { fontWeight: 500, color: "var(--ios-label-2)" } : undefined}>{t.title}</b><small style={!t.done && t.due < today ? { color: "var(--danger)" } : undefined}>{t.done ? "Done" : dueLabel(t.due, today)}</small></span>
                        {!(t.auto && t.done) && act(t, t.done ? "text-btn" : "btn2 btn2--sm")}
                      </div>
                    ))}
                  </div>
                  <div className="chip-row">
                    <button type="button" className="ios-chip" aria-pressed={!!ticked.not_flying} onClick={() => tick("not_flying", !ticked.not_flying)}>We’re driving</button>
                    <button type="button" className="ios-chip" aria-pressed={!!ticked.no_hotel} onClick={() => tick("no_hotel", !ticked.no_hotel)}>We don’t need a hotel</button>
                  </div>
                </section>
              </>
            )}
            {alerts.length > 0 && (
              <section className="stack">
                <h2 className="sec-title">Reminders</h2>
                <div className="plain-card">{alerts.map((a) => <div key={a.id} className="line"><span className="line-main"><b>{ALERT_LABEL[a.kind] ?? a.title}</b><small>{a.sent_at ? "Sent" : `${new Date(a.send_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time(a.send_at, localZone())}`}</small></span></div>)}</div>
              </section>
            )}
          </>
        )}

        {tab === "Days" && (dates.length === 0 ? <p>Add dates to this trip first.</p> : <div className="day-grid">{dates.map((d, i) => (
          <section key={d} className="stack" style={{ gap: 8 }}>
            <div className="row-between"><h2 className="sec-title">Day {i + 1}, {new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}</h2>
              <button type="button" className="text-btn" aria-label={`Add to day ${i + 1}`} onClick={() => setDayForm({ id: null, d, time: "", t: "" })}>Add</button></div>
            {dayForm?.d === d && (
              <form className="plain-card stack" style={{ padding: 16 }} onSubmit={(e) => { e.preventDefault(); saveDay(); }}>
                <label className="field-lg field-lg--sm">What<input autoFocus value={dayForm.t} maxLength={120} onChange={(e) => setDayForm({ ...dayForm, t: e.target.value })} /></label>
                <label className="field-lg field-lg--sm">Time (optional)<input type="time" value={dayForm.time} onChange={(e) => setDayForm({ ...dayForm, time: e.target.value })} /></label>
                <div className="two-up"><button type="button" className="btn2" onClick={() => setDayForm(null)}>Cancel</button><button type="submit" className="btn2 btn2--primary" disabled={!dayForm.t.trim()}>Save</button></div>
                {dayForm.id && <button type="button" className="text-btn text-btn--danger" onClick={() => { save({ ...plan, days: plan.days.filter((x) => x.id !== dayForm.id) }); setDayForm(null); }}>Remove</button>}
              </form>
            )}
            {dayList(d)}
          </section>
        ))}</div>)}

        {tab === "Bookings" && (
          <>
            <div className="hero hero--travel"><div>
              <p>{plan.budget ? `Left from ${usd(plan.budget)}` : "Spent so far"}</p>
              <strong className="hero-num">{usd(plan.budget ? plan.budget - spent : spent)}</strong>
              <p>{plan.budget ? (spent > plan.budget ? "You’re over your budget." : `${usd(spent)} spent so far`) : "Set a budget below to see what’s left."}</p>
            </div></div>
            {gaps.length > 0 && segments.some((s) => s.kind === "hotel") && <p className="err">No room yet for {gaps.map((d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })).join(", ")}.</p>}
<div className="cols"><div className="col">
            <section className="stack">
              <div className="row-between"><h2 className="sec-title">Bookings</h2><button type="button" className="text-btn" onClick={() => setAdding(adding ? null : "flight")}>{adding ? "Cancel" : "Add"}</button></div>
              {adding && <AddSegment key={adding} first={adding} night={gaps[0] ?? trip.depart_date} until={trip.return_date} tripId={trip.id} onDone={() => { setAdding(null); router.refresh(); }} />}
              {booked.length === 0 && !adding && <p className="muted">Add each booking once. It fills in your days and checklist.</p>}
              {booked.map(({ day, items }) => (
                <div key={day} className="stack" style={{ gap: 6 }}>
                  <h3 style={{ fontSize: 16, fontWeight: 600 }}>{dayLabel(day)}</h3>
                  <div className="plain-card">
                    {(items as Segment[]).map((s) => (
                      <div key={s.id} className="line">
                        <span className="line-main"><b>{name(s)}</b>
                          <small>{[KINDS.find(([k]) => k === s.kind)?.[1], s.kind === "flight" && s.origin && s.destination ? `${s.origin} to ${s.destination}` : "", s.start_at ? `${time(s.start_at, startZone(s))}${s.end_at ? ` to ${time(s.end_at, endZone(s))}` : ""}` : "No time yet"].filter(Boolean).join(", ")}</small>
                          {(s.location || s.seat || s.terminal || s.confirmation_code) && <small>{[s.location, s.terminal && `Terminal ${s.terminal}`, s.seat && `Seat ${s.seat}`, s.confirmation_code && `Confirmation ${s.confirmation_code}`].filter(Boolean).join(", ")}</small>}
                        </span>
                        <button type="button" className="text-btn" disabled={busy} aria-label={`Remove ${name(s)}`} onClick={() => removeSegment(s.id)}>Remove</button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </section>
</div><div className="col">
            <section className="stack">
              <h2 className="sec-title">Budget</h2>
              <form className="inline-form" onSubmit={(e) => { e.preventDefault(); save({ ...plan, budget: Number(budget) > 0 ? Number(budget) : null }); }}>
                <label className="field-lg field-lg--sm">For the whole trip<input type="number" inputMode="decimal" min={0} value={budget} placeholder="0" onChange={(e) => setBudget(e.target.value)} /></label>
                <button type="submit" className="btn2" disabled={(Number(budget) || null) === plan.budget}>Save</button>
              </form>
              {plan.costs.length > 0 && <div className="plain-card">{plan.costs.map((c) => <div key={c.id} className="line"><span className="line-main"><b>{c.t}</b></span><span className="ios-num">{usd(c.amount)}</span><button type="button" className="text-btn" aria-label={`Remove ${c.t}`} onClick={() => save({ ...plan, costs: plan.costs.filter((x) => x.id !== c.id) })}>Remove</button></div>)}</div>}
              <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!cost.t.trim() || !(Number(cost.amount) > 0)) return; save({ ...plan, costs: [...plan.costs, { id: uid(), t: cost.t.trim(), amount: Number(cost.amount) }] }); setCost({ t: "", amount: "" }); }}>
                <div className="two-up">
                  <label className="field-lg field-lg--sm">Paid for<input value={cost.t} maxLength={80} placeholder="Flights" onChange={(e) => setCost({ ...cost, t: e.target.value })} /></label>
                  <label className="field-lg field-lg--sm">Amount<input type="number" inputMode="decimal" min={0} step="0.01" placeholder="0" value={cost.amount} onChange={(e) => setCost({ ...cost, amount: e.target.value })} /></label>
                </div>
                <button type="submit" className="btn2" disabled={!cost.t.trim() || !(Number(cost.amount) > 0)}>Add to spending</button>
              </form>
            </section>
</div></div>
          </>
        )}

        {tab === "Packing" && (plan.pack === null ? (
          <div className="stack">
            <p>Start from a list made for {nights ? `${nights} night${nights === 1 ? "" : "s"}` : "this trip"}, then change anything.</p>
            <button type="button" className="btn2 btn2--primary" onClick={() => save({ ...plan, pack: suggestPacking(nights, segments, !!ticked.not_flying) })}>Make my packing list</button>
            <button type="button" className="btn2" onClick={() => save({ ...plan, pack: [] })}>Start with an empty list</button>
          </div>
        ) : (
          <>
            <div className="stack" style={{ gap: 8 }}>
              <p><b>{packed} of {plan.pack.length} packed</b></p>
              {plan.pack.length > 0 && <div className="meter"><i style={{ width: `${(packed / plan.pack.length) * 100}%` }} /></div>}
            </div>
            <form className="inline-form" onSubmit={(e) => { e.preventDefault(); if (!packing.trim()) return; save({ ...plan, pack: [...plan.pack!, { id: uid(), t: packing.trim(), w: "Added by you", on: false }] }); setPacking(""); }}>
              <label className="field-lg field-lg--sm">Add something<input value={packing} maxLength={80} onChange={(e) => setPacking(e.target.value)} /></label>
              <button type="submit" className="btn2" disabled={!packing.trim()}>Add</button>
            </form>
            <div className="flow">
            {[...new Set(plan.pack.map((x) => x.w))].map((w) => (
              <section key={w} className="stack" style={{ gap: 8 }}>
                <h2 className="sec-title">{w}</h2>
                <div className="plain-card">
                  {plan.pack!.filter((x) => x.w === w).map((x) => (
                    <div key={x.id} className="line">
                      <label className="check-row" style={{ flex: 1, minWidth: 0, color: x.on ? "var(--ios-label-2)" : undefined }}><input type="checkbox" checked={x.on} onChange={(e) => save({ ...plan, pack: plan.pack!.map((y) => (y.id === x.id ? { ...y, on: e.target.checked } : y)) })} />{x.t}</label>
                      <button type="button" className="text-btn" aria-label={`Remove ${x.t}`} onClick={() => save({ ...plan, pack: plan.pack!.filter((y) => y.id !== x.id) })}>Remove</button>
                    </div>
                  ))}
                </div>
              </section>
            ))}
            </div>
          </>
        ))}
      </div>
    </>
  );

  function dayList(d: string) {
    const mine = plan.days.filter((x) => x.d === d).map((x) => ({ key: x.id, sort: x.time ?? "99", label: x.time ? clock(x.time) : "Any time", t: x.t, onEdit: () => { setTab("Days"); setDayForm({ id: x.id, d, time: x.time ?? "", t: x.t }); } }));
    const theirs = ((booked.find((b) => b.day === d)?.items ?? []) as Segment[]).map((s) => ({ key: s.id, sort: s.start_at ? new Date(s.start_at).toLocaleTimeString("en-GB", { timeZone: startZone(s) ?? undefined, hour: "2-digit", minute: "2-digit" }) : "99", label: s.start_at ? time(s.start_at, startZone(s)).replace(/ [A-Z+\-0-9:]+$/, (z) => (/[AP]M/.test(z) ? z : "")) : "Any time", t: name(s), onEdit: null }));
    const all = [...mine, ...theirs].sort((a, b) => a.sort.localeCompare(b.sort));
    if (!all.length) return <p className="muted">Nothing planned.</p>;
    return (
      <div className="plain-card">{all.map((x) => x.onEdit
        ? <button key={x.key} type="button" className="line" onClick={x.onEdit}><span className="day-time" style={{ width: 82, flex: "none" }}>{x.label}</span><span className="line-main"><b>{x.t}</b></span></button>
        : <div key={x.key} className="line"><span className="day-time" style={{ width: 82, flex: "none" }}>{x.label}</span><span className="line-main"><b>{x.t}</b><small>Booked</small></span></div>)}</div>
    );
  }
}

function AddSegment({ tripId, first, night, until, onDone }: { tripId: string; first: TripSegment["kind"]; night: string | null; until: string | null; onDone: () => void }) {
  const [kind, setKind] = useState<TripSegment["kind"]>(first);
  const [title, setTitle] = useState("");
  // A hotel starts on the first night without a room and runs to the last.
  const [start, setStart] = useState(first === "hotel" && night ? `${night}T16:00` : "");
  const [end, setEnd] = useState(first === "hotel" && until ? `${until}T11:00` : "");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/travel/trips/${tripId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segment: {
            kind, title: title || null, confirmation_code: code || null,
            // datetime-local has no zone — what you typed is wall-clock time
            // where you are, so send that zone along and let the server resolve
            // it (against the airport's zone when it knows one).
            start_local: start || null,
            end_local: end || null,
            start_tz: localZone(),
            origin: origin || null, destination: destination || null,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't add that.");
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const row = (label: string, value: string, set: (v: string) => void, type = "text", placeholder?: string) => (
    <label className="field-lg field-lg--sm">{label}<input value={value} onChange={(e) => set(e.target.value)} type={type} placeholder={placeholder} /></label>
  );

  return (
    <div id="add-booking" className="plain-card stack" style={{ padding: 16 }}>
      <div className="chip-row">{KINDS.map(([k, label]) => <button key={k} type="button" className="ios-chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>)}</div>
      {row(kind === "flight" ? "Flight number" : "Name", title, setTitle, "text", kind === "flight" ? "DL 30" : undefined)}
      {kind === "flight" && <div className="two-up">{row("From", origin, setOrigin, "text", "IND")}{row("To", destination, setDestination, "text", "MCO")}</div>}
      {row(kind === "hotel" ? "Check in" : kind === "flight" ? "Leaves" : "Starts", start, setStart, "datetime-local")}
      {row(kind === "hotel" ? "Check out" : kind === "flight" ? "Lands" : "Ends", end, setEnd, "datetime-local")}
      {row("Confirmation number (optional)", code, setCode)}
      {err && <p className="err" role="alert">{err}</p>}
      <button type="button" onClick={save} disabled={busy} className="btn2 btn2--primary">{busy ? "Adding…" : "Add booking"}</button>
      {kind === "flight" && <p className="ios-footnote muted">Use the times on your ticket. You’ll get a reminder to check in.</p>}
    </div>
  );
}
