"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { endZone, groupByDay, startZone, tripState, whenLabel, type TripSegment } from "@/lib/trips";
import { formatInZone, localZone } from "@/lib/travel-timezones";
import { ICON } from "./TripsClient";
import { dueLabel, nextTask, openNights, tripTasks, type TripTask } from "@/lib/trip-tasks";

interface Trip {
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

export default function TripDetailClient({ trip, segments, alerts, today }: { trip: Trip; segments: Segment[]; alerts: Alert[]; today: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState<TripSegment["kind"] | null>(null);
  const [ticked, setTicked] = useState<Record<string, boolean>>(trip.checklist ?? {});
  const [tickErr, setTickErr] = useState("");
  const [busy, setBusy] = useState(false);
  const state = tripState(trip, segments);
  const days = groupByDay(segments);
  const tasks = tripTasks(trip, segments, ticked);
  const next = nextTask(tasks);
  const gaps = ticked.no_hotel ? [] : openNights(trip, segments);

  async function tick(key: string, done: boolean) {
    const before = ticked;
    setTicked({ ...ticked, [key]: done }); setTickErr("");
    const res = await fetch(`/api/travel/trips/${trip.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ check: { key, done } }) }).catch(() => null);
    if (!res?.ok) { setTicked(before); setTickErr("That didn’t save. Try again."); }
  }
  const act = (t: TripTask, cls: string) => t.auto
    ? <button type="button" className={cls} onClick={() => { setAdding(t.add!); setTimeout(() => document.getElementById("add-booking")?.scrollIntoView({ block: "center" }), 0); }}>Add booking</button>
    : <button type="button" className={cls} onClick={() => tick(t.key, !t.done)}>{t.done ? "Undo" : "Done"}</button>;

  const pending = alerts.filter((a) => !a.sent_at);
  const sent = alerts.filter((a) => a.sent_at);

  async function removeSegment(id: string) {
    if (!confirm("Remove this from the itinerary?")) return;
    setBusy(true);
    await fetch(`/api/travel/trips/${trip.id}?segment=${id}`, { method: "DELETE" });
    setBusy(false);
    router.refresh();
  }

  return (
    <div>
      {/* Status strip */}
      <div className="ios-list" style={{ margin: "0 0 12px", padding: 14, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ padding: "4px 10px", borderRadius: 999, fontSize: 12.5, fontWeight: 700,
          background: state === "active" ? "var(--ios-green)" : state === "upcoming" ? "var(--ios-tint)" : "var(--ios-fill)",
          color: state === "past" ? "var(--ios-label-2)" : "#fff" }}>
          {state === "active" ? "Travelling now" : state === "upcoming" ? "Upcoming" : "Past"}
        </span>
        <span className="ios-footnote" style={{ color: "var(--ios-label-2)", flex: 1 }}>
          {trip.depart_date ? `Departs ${whenLabel(trip.depart_date)}` : "No dates yet"}
          {trip.travelers && trip.travelers > 1 ? ` · ${trip.travelers} travellers` : ""}
        </span>
      </div>

      {state !== "past" && tasks.length > 0 && (
        <div className="stack" style={{ marginBottom: 22 }}>
          <div className="hero hero--travel">
            <div>
              <p>{tasks.filter((t) => t.done).length} of {tasks.length} done</p>
              <strong>{next ? next.title : "You’re ready"}</strong>
              <p>{next ? dueLabel(next.due, today) : "Nothing left on the list."}</p>
            </div>
            {next && act(next, "btn2")}
          </div>
          {tickErr && <p className="err" role="alert">{tickErr}</p>}
          <h2 className="sec-title">Checklist</h2>
          <div className="ios-list" style={{ margin: 0 }}>
            {tasks.map((t) => (
              <div key={t.key} className="ios-cell">
                <span className="ios-cell-body">
                  <span className="ios-cell-title" style={t.done ? { color: "var(--ios-label-2)" } : undefined}>{t.title}</span>
                  <span className="ios-cell-sub" style={!t.done && t.due < today ? { color: "var(--danger)" } : undefined}>{t.done ? "Done" : dueLabel(t.due, today)}</span>
                </span>
                {!(t.auto && t.done) && act(t, t.done ? "text-btn" : "btn2 btn2--sm")}
              </div>
            ))}
          </div>
          <div className="chip-row">
            <button type="button" className="ios-chip" aria-pressed={!!ticked.not_flying} onClick={() => tick("not_flying", !ticked.not_flying)}>We’re driving</button>
            <button type="button" className="ios-chip" aria-pressed={!!ticked.no_hotel} onClick={() => tick("no_hotel", !ticked.no_hotel)}>We don’t need a hotel</button>
          </div>
        </div>
      )}
      {!trip.depart_date && <p className="ios-subhead" style={{ margin: "0 0 14px" }}>Add dates to this trip and its checklist builds itself.</p>}

      {/* Reminders */}
      <div className="ios-group-header" style={{ padding: "4px 0 7px" }}>Reminders</div>
      <div className="ios-list" style={{ margin: "0 0 14px", padding: 14 }}>
        {pending.length === 0 && sent.length === 0 && (
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", lineHeight: 1.5 }}>
            Add a flight and you&apos;ll get a check-in reminder for it. Reminders go out in one daily run, so each arrives on or shortly before the time shown.
          </div>
        )}
        {pending.map((a) => (
          <div key={a.id} className="ios-footnote" style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "3px 0", color: "var(--ios-label-2)" }}>
            <span>{ALERT_LABEL[a.kind] ?? a.kind}</span>
            <span style={{ color: "var(--ios-label-3)", flexShrink: 0 }}>{whenLabel(a.send_at)} · {time(a.send_at, localZone())}</span>
          </div>
        ))}
        {sent.map((a) => (
          <div key={a.id} className="ios-footnote" style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "3px 0", color: "var(--ios-label-3)" }}>
            <span>{ALERT_LABEL[a.kind] ?? a.kind}</span>
            <span style={{ flexShrink: 0 }}>sent</span>
          </div>
        ))}
      </div>

      {/* Itinerary */}
      <div className="ios-group-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 0 7px" }}>
        <span>Itinerary</span>
        <button type="button" onClick={() => setAdding((v) => (v ? null : "flight"))} className="text-btn">
          {adding ? "Cancel" : "Add"}
        </button>
      </div>

      {adding && <AddSegment key={adding} first={adding} night={gaps[0] ?? trip.depart_date} until={trip.return_date} tripId={trip.id} onDone={() => { setAdding(null); router.refresh(); }} />}

      {days.length === 0 && !adding && (
        <div className="ios-list" style={{ margin: 0, padding: 18 }}>
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", lineHeight: 1.5 }}>
            Nothing on this trip yet. Add a flight, hotel or booking — or import a confirmation email.
          </div>
        </div>
      )}

      {days.map(({ day, items }) => (
        <div key={day} style={{ marginBottom: 14 }}>
          <div className="ios-caption" style={{ color: "var(--ios-label-3)", fontWeight: 700, padding: "0 2px 6px" }}>{dayLabel(day)}</div>
          {items.map((s) => (
            <div key={(s as Segment).id} className="ios-list" style={{ margin: "0 0 8px", padding: 14 }}>
              <div style={{ display: "flex", gap: 10 }}>
                <span style={{ fontSize: 18, lineHeight: "22px" }}>{ICON[s.kind] ?? "📝"}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ios-headline" style={{ color: "var(--ios-label)", fontSize: 15.5 }}>
                    {s.title || [s.carrier, s.number].filter(Boolean).join(" ") || s.kind}
                  </div>
                  <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 2 }}>
                    {s.kind === "flight" && s.origin && s.destination ? `${s.origin} → ${s.destination} · ` : ""}
                    {s.start_at ? time(s.start_at, startZone(s)) : "time TBD"}
                    {s.end_at ? ` – ${time(s.end_at, endZone(s))}` : ""}
                  </div>
                  {(s.location || s.seat || s.terminal || s.confirmation_code) && (
                    <div className="ios-caption" style={{ color: "var(--ios-label-3)", marginTop: 4 }}>
                      {[s.location, s.terminal && `terminal ${s.terminal}`, s.seat && `seat ${s.seat}`, s.confirmation_code && `conf ${s.confirmation_code}`]
                        .filter(Boolean).join(" · ")}
                    </div>
                  )}
                </div>
                <button onClick={() => removeSegment((s as Segment).id)} disabled={busy} aria-label="Remove"
                  style={{ background: "none", border: "none", color: "var(--ios-label-3)", fontSize: 18, cursor: "pointer", padding: "0 2px", flexShrink: 0 }}>×</button>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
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
    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 40 }}>
      <span className="ios-subhead" style={{ color: "var(--ios-label)" }}>{label}</span>
      <input value={value} onChange={(e) => set(e.target.value)} type={type} placeholder={placeholder}
        style={{ flex: 1, maxWidth: 220, textAlign: "right", background: "transparent", border: "none", color: "var(--ios-label)", fontSize: 16, outline: "none" }} />
    </label>
  );

  return (
    <div id="add-booking" className="ios-list" style={{ margin: "0 0 12px", padding: 14 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
        {(["flight", "hotel", "car", "rail", "activity"] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)}
            style={{ padding: "6px 11px", borderRadius: 999, fontSize: 13.5, fontWeight: 600, cursor: "pointer",
              border: `1px solid ${kind === k ? "transparent" : "var(--ios-separator)"}`,
              background: kind === k ? "var(--ios-tint)" : "transparent", color: kind === k ? "var(--ios-on-tint)" : "var(--ios-label)" }}>
            {ICON[k]} {k}
          </button>
        ))}
      </div>
      {row(kind === "flight" ? "Flight" : "Name", title, setTitle, "text", kind === "flight" ? "DL 30" : "Hotel Ganivet")}
      {row(kind === "hotel" ? "Check in" : kind === "flight" ? "Leaves" : "Starts", start, setStart, "datetime-local")}
      {row(kind === "hotel" ? "Check out" : kind === "flight" ? "Lands" : "Ends", end, setEnd, "datetime-local")}
      {kind === "flight" && row("From", origin, setOrigin, "text", "ATL")}
      {kind === "flight" && row("To", destination, setDestination, "text", "MAD")}
      {row("Confirmation", code, setCode)}
      {err && <div className="ios-footnote" style={{ color: "var(--ios-red, #FF3B30)", marginTop: 8 }}>{err}</div>}
      <button onClick={save} disabled={busy} className="ios-btn ios-btn--primary" style={{ marginTop: 12 }}>
        {busy ? "Adding…" : "Add to itinerary"}
      </button>
      {kind === "flight" && (
        <div className="ios-caption" style={{ color: "var(--ios-label-3)", marginTop: 8, textAlign: "center" }}>
          Times are read in the departure airport&apos;s local zone when we know it, otherwise yours. Check-in and departure reminders arrive in the daily run.
        </div>
      )}
    </div>
  );
}
