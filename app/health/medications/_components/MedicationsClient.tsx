"use client";

import { useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Chip, IconBadge, Icons } from "@/components/ios";
import { dosesOn, nextDay, scheduleWords } from "@/lib/meds";
import { addMedication, updateMedication, removeMedication, setDose } from "../actions";

export interface Med {
  id: string;
  name: string;
  dose: string;
  schedule: string;
}

export interface TakenDose { med: string; slot: number; at: string }

const SCHEDULES = [
  "Daily · AM",
  "Daily · PM",
  "Twice daily",
  "Weekly · Mon",
  "Weekly · Tue",
  "Weekly · Wed",
  "Weekly · Thu",
  "Weekly · Fri",
  "Weekly · Sat",
  "Weekly · Sun",
  "As needed",
];

const ZEPBOUND_DOSES = [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20];
const INJECTION_SITES = ["L Abdomen", "R Abdomen", "L Thigh", "R Thigh", "L Upper Arm", "R Upper Arm"];
const ZEPBOUND_KEY = "zepbound-tracker";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface ZepboundLog { date: string; dose: number; site: string }
interface ZepboundData {
  dose: number;
  injectionDay: string;
  siteIndex: number;
  logs: ZepboundLog[];
}

// Uppercase grouped-list-style section header, no horizontal inset (parent pads).
const sectionHeader: React.CSSProperties = {
  fontSize: 13, fontWeight: 400, lineHeight: "18px",
  color: "var(--ios-label-2)", 
};

// ── Zepbound tracker ────────────────────────────────────────────
function ZepboundCard() {
  const [data, setData] = useState<ZepboundData | null>(null);
  const [editingDose, setEditingDose] = useState(false);
  const [editingDay, setEditingDay] = useState(false);
  const [editingSite, setEditingSite] = useState(false);
  const [editHistory, setEditHistory] = useState(false);
  const [editingLogDate, setEditingLogDate] = useState<string | null>(null);
  const [showBackdate, setShowBackdate] = useState(false);
  const [backdateDate, setBackdateDate] = useState("");
  const [backdateDose, setBackdateDose] = useState<number | null>(null);
  const [backdateSite, setBackdateSite] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(ZEPBOUND_KEY);
      if (raw) setData(JSON.parse(raw));
      // No auto-init — only show if the user has previously saved data
    } catch { /* ignore */ }
  }, []);

  function save(next: ZepboundData) {
    setData(next);
    try { localStorage.setItem(ZEPBOUND_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }

  function logDose() {
    if (!data) return;
    const today = new Date().toLocaleDateString("sv");
    const alreadyToday = data.logs[data.logs.length - 1]?.date === today;
    if (alreadyToday) return;
    const site = INJECTION_SITES[data.siteIndex];
    const nextSiteIndex = (data.siteIndex + 1) % INJECTION_SITES.length;
    save({ ...data, siteIndex: nextSiteIndex, logs: [...data.logs, { date: today, dose: data.dose, site }] });
  }

  function openBackdate() {
    if (!data) return;
    setBackdateDate("");
    setBackdateDose(data.dose);
    setBackdateSite(INJECTION_SITES[data.siteIndex]);
    setShowBackdate(true);
  }

  function saveBackdate() {
    if (!data || !backdateDate || !backdateDose || !backdateSite) return;
    const alreadyLogged = data.logs.some((l) => l.date === backdateDate);
    if (alreadyLogged) return;
    const newLog: ZepboundLog = { date: backdateDate, dose: backdateDose, site: backdateSite };
    const sorted = [...data.logs, newLog].sort((a, b) => a.date.localeCompare(b.date));
    save({ ...data, logs: sorted });
    setShowBackdate(false);
  }

  function deleteLog(date: string) {
    if (!data) return;
    save({ ...data, logs: data.logs.filter((l) => l.date !== date) });
  }

  function updateLog(date: string, patch: Partial<ZepboundLog>) {
    if (!data) return;
    save({ ...data, logs: data.logs.map((l) => l.date === date ? { ...l, ...patch } : l) });
    setEditingLogDate(null);
  }

  function nextInjectionDays(): string {
    if (!data) return "—";
    const todayIdx = new Date().getDay();
    const targetIdx = DAYS.indexOf(data.injectionDay);
    const diff = ((targetIdx - todayIdx) + 7) % 7;
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    return `In ${diff} days`;
  }

  if (!data) return null;

  const today = new Date().toLocaleDateString("sv");
  const loggedToday = data.logs[data.logs.length - 1]?.date === today;
  const nextSite = INJECTION_SITES[data.siteIndex];
  const allLogs = [...data.logs].reverse();

  // Group logs by month
  const byMonth = new Map<string, ZepboundLog[]>();
  for (const log of allLogs) {
    const d = new Date(log.date + "T12:00:00");
    const key = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    if (!byMonth.has(key)) byMonth.set(key, []);
    byMonth.get(key)!.push(log);
  }

  const subFieldLabel: React.CSSProperties = {
    fontSize: 12, fontWeight: 400, color: "var(--ios-label-2)",
    marginBottom: 8,
  };

  return (
    <div className="ios-list" style={{ margin: "0 0 12px" }}>
      {/* Header cell */}
      <div className="ios-cell">
        <span className="ios-cell-lead">
          <IconBadge color="var(--ios-tint)"><Icons.PillIcon /></IconBadge>
        </span>
        <span className="ios-cell-body">
          <span className="ios-cell-title">
            Zepbound <span className="ios-num" style={{ fontWeight: 600 }}>{data.dose} mg</span>
          </span>
          <span className="ios-cell-sub">{data.injectionDay}s</span>
        </span>
        <span className="ios-cell-trail" style={{ flexDirection: "column", alignItems: "flex-end", gap: 1 }}>
          <span className="ios-caption" style={{ color: "var(--ios-label-2)" }}>Next dose</span>
          <span className="ios-footnote" style={{ fontWeight: 600, color: loggedToday ? "var(--ios-green)" : "var(--ios-label)" }}>
            {loggedToday ? "✓ Logged" : nextInjectionDays()}
          </span>
        </span>
      </div>

      {/* Dose escalation picker */}
      {editingDose && (
        <div className="ios-cell" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          <span style={subFieldLabel}>Current dose</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {ZEPBOUND_DOSES.map((d) => (
              <Chip key={d} small selected={data.dose === d} onClick={() => { save({ ...data, dose: d }); setEditingDose(false); }}>
                {d} mg
              </Chip>
            ))}
          </div>
        </div>
      )}

      {/* Injection day picker */}
      {editingDay && (
        <div className="ios-cell" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          <span style={subFieldLabel}>Injection day</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {DAYS.map((d) => (
              <Chip key={d} small selected={data.injectionDay === d} onClick={() => { save({ ...data, injectionDay: d }); setEditingDay(false); }}>
                {d.slice(0, 3)}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {/* Next injection site + log action */}
      <div className="ios-cell">
        <span className="ios-cell-body">
          <span className="ios-cell-sub" style={{ marginTop: 0 }}>Next injection site</span>
          <span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2 }}>
            <span className="ios-headline">{nextSite}</span>
            <Chip small selected={editingSite} onClick={() => setEditingSite((v) => !v)}>Override</Chip>
          </span>
        </span>
        <button
          type="button"
          onClick={logDose}
          disabled={loggedToday}
          className="ios-btn"
          style={{
            minHeight: 0, padding: "9px 16px", borderRadius: 10, fontSize: 15,
            background: loggedToday ? "var(--ios-fill)" : "var(--ios-green)",
            color: loggedToday ? "var(--ios-label-3)" : "#fff",
            cursor: loggedToday ? "not-allowed" : "pointer", whiteSpace: "nowrap",
          }}
        >
          {loggedToday ? "✓ Done" : "Log Dose"}
        </button>
      </div>
      {editingSite && (
        <div className="ios-cell" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          <span style={subFieldLabel}>Select next site</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {INJECTION_SITES.map((s, idx) => (
              <Chip key={s} small selected={data.siteIndex === idx} onClick={() => { save({ ...data, siteIndex: idx }); setEditingSite(false); }}>
                {s}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {/* Backdate form */}
      {showBackdate && (
        <div className="ios-cell" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
          <span style={subFieldLabel}>Log a past dose</span>
          <div>
            <div style={{ ...subFieldLabel, marginBottom: 5 }}>Date</div>
            <input
              type="date"
              value={backdateDate}
              max={new Date().toLocaleDateString("sv")}
              onChange={(e) => setBackdateDate(e.target.value)}
              style={{ width: "100%", padding: "9px 12px", borderRadius: 10, border: "var(--ios-hair) solid var(--ios-separator)", background: "var(--ios-cell)", color: "var(--ios-label)", fontSize: 16, fontFamily: "inherit", outline: "none", boxSizing: "border-box", colorScheme: "light dark" }}
            />
            {backdateDate && data.logs.some((l) => l.date === backdateDate) && (
              <div className="ios-footnote" style={{ color: "var(--ios-red)", marginTop: 4 }}>Already logged on this date</div>
            )}
          </div>
          <div>
            <div style={{ ...subFieldLabel, marginBottom: 5 }}>Dose</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {ZEPBOUND_DOSES.map((d) => (
                <Chip key={d} small selected={backdateDose === d} onClick={() => setBackdateDose(d)}>{d} mg</Chip>
              ))}
            </div>
          </div>
          <div>
            <div style={{ ...subFieldLabel, marginBottom: 5 }}>Injection site</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {INJECTION_SITES.map((s) => (
                <Chip key={s} small selected={backdateSite === s} onClick={() => setBackdateSite(s)}>{s}</Chip>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={saveBackdate}
              disabled={!backdateDate || !backdateDose || !backdateSite || data.logs.some((l) => l.date === backdateDate)}
              className="ios-btn"
              style={{
                flex: 1, minHeight: 0, padding: "10px", borderRadius: 10, fontSize: 15,
                background: (backdateDate && backdateDose && backdateSite && !data.logs.some((l) => l.date === backdateDate)) ? "var(--ios-green)" : "var(--ios-fill)",
                color: (backdateDate && backdateDose && backdateSite && !data.logs.some((l) => l.date === backdateDate)) ? "#fff" : "var(--ios-label-3)",
              }}
            >
              Save
            </button>
            <button type="button" onClick={() => setShowBackdate(false)} className="ios-btn--plain" style={{ padding: "10px 14px" }}>Cancel</button>
          </div>
        </div>
      )}

      {/* Config chips */}
      <div className="ios-cell" style={{ gap: 8, flexWrap: "wrap" }}>
        <Chip small selected={editingDose} onClick={() => { setEditingDose((v) => !v); setEditingDay(false); }}>Change dose</Chip>
        <Chip small selected={editingDay} onClick={() => { setEditingDay((v) => !v); setEditingDose(false); }}>Change day</Chip>
        <Chip small selected={showBackdate} onClick={openBackdate}>Log past dose</Chip>
      </div>

      {/* Dose history */}
      {allLogs.length > 0 && (
        <div className="ios-cell" style={{ flexDirection: "column", alignItems: "stretch", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={sectionHeader}>
              Dose history · {allLogs.length} injection{allLogs.length !== 1 ? "s" : ""}
            </span>
            <button
              type="button"
              onClick={() => { setEditHistory((v) => !v); setEditingLogDate(null); }}
              className="ios-btn--plain"
              style={{ color: editHistory ? "var(--ios-red)" : "var(--ios-tint)", padding: 0 }}
            >
              {editHistory ? "Done" : "Edit"}
            </button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {Array.from(byMonth.entries()).map(([month, logs]) => (
              <div key={month}>
                <div className="ios-footnote" style={{ fontWeight: 600, color: "var(--ios-label-2)", marginBottom: 6 }}>
                  {month}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {logs.map((log, i) => {
                    const d = new Date(log.date + "T12:00:00");
                    const dayLabel = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
                    const isFirst = i === 0 && month === Array.from(byMonth.keys())[0];
                    const isEditing = editingLogDate === log.date;
                    return (
                      <div key={log.date}>
                        <div
                          style={{
                            display: "flex", alignItems: "center", gap: 8, padding: "8px 12px",
                            borderRadius: isEditing ? "10px 10px 0 0" : 10,
                            background: isFirst ? "rgba(52,199,89,0.12)" : "var(--ios-fill)",
                            cursor: editHistory ? "pointer" : "default",
                          }}
                          onClick={() => editHistory && setEditingLogDate(isEditing ? null : log.date)}
                        >
                          {editHistory && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); deleteLog(log.date); }}
                              aria-label="Delete dose"
                              style={{ width: 22, height: 22, borderRadius: 11, background: "var(--ios-red)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}
                            >
                              <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden><path d="M5 12h14" /></svg>
                            </button>
                          )}
                          <div style={{ flex: 1 }}>
                            <span className="ios-subhead" style={{ fontWeight: 500 }}>{dayLabel}</span>
                            <span className="ios-footnote" style={{ marginLeft: 8, color: "var(--ios-label-2)" }}>{log.site}</span>
                          </div>
                          <div className="ios-num ios-subhead" style={{ fontWeight: 600 }}>{log.dose} mg</div>
                          {editHistory && <span style={{ color: "var(--ios-label-3)" }}>{isEditing ? "▲" : "›"}</span>}
                        </div>
                        {isEditing && (
                          <div style={{ background: "var(--ios-cell)", border: "var(--ios-hair) solid var(--ios-separator)", borderTop: "none", borderRadius: "0 0 10px 10px", padding: "10px 12px 12px" }}>
                            <div style={{ ...subFieldLabel, marginBottom: 6 }}>Dose</div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>
                              {ZEPBOUND_DOSES.map((d) => (
                                <Chip key={d} small selected={log.dose === d} onClick={() => updateLog(log.date, { dose: d })}>{d} mg</Chip>
                              ))}
                            </div>
                            <div style={{ ...subFieldLabel, marginBottom: 6 }}>Site</div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                              {INJECTION_SITES.map((s) => (
                                <Chip key={s} small selected={log.site === s} onClick={() => updateLog(log.date, { site: s })}>{s}</Chip>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const fieldLabel: React.CSSProperties = {
  fontSize: 13, fontWeight: 400, color: "var(--ios-label-2)",
  marginBottom: 6,
};

const fieldInput: React.CSSProperties = {
  width: "100%",
  padding: "11px 14px",
  borderRadius: 10,
  border: "var(--ios-hair) solid var(--ios-separator)",
  background: "var(--ios-cell)",
  color: "var(--ios-label)",
  fontSize: 16,
  fontFamily: "inherit",
  outline: "none",
  boxSizing: "border-box",
};

const ZEPBOUND_ENABLED_KEY = "zepbound-enabled";

export default function MedicationsClient({ today, initialMeds, initialTaken, failed }: { today: string; initialMeds: Med[]; initialTaken: TakenDose[]; failed: boolean }) {
  const router = useRouter();
  const [taken, setTaken] = useState(initialTaken);
  const [form, setForm] = useState<(Omit<Med, "id"> & { id?: string }) | null>(null);
  const [err, setErr] = useState(failed ? "Your medicines didn’t load. Pull down to try again." : "");
  const [busy, start] = useTransition();
  const [tracker, setTracker] = useState(false);
  useEffect(() => { try { setTracker(localStorage.getItem(ZEPBOUND_ENABLED_KEY) === "true"); } catch { /* storage off */ } }, []);
  const meds = initialMeds;

  const run = (f: () => Promise<{ error?: string }>, ok?: () => void, bad?: () => void) => start(async () => {
    setErr("");
    const r = await f().catch(() => ({ error: "offline" }));
    if (r.error) { setErr("That didn’t save. Check your connection and try again."); bad?.(); } else { ok?.(); router.refresh(); }
  });
  const dose = (id: string, slot: number, on: boolean) => {
    const before = taken;
    setTaken(on ? [...taken, { med: id, slot, at: new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) }] : taken.filter((t) => !(t.med === id && t.slot === slot)));
    run(() => setDose(id, slot, on, today), undefined, () => setTaken(before));
  };
  const due = meds.flatMap((m) => dosesOn(m.schedule, today).map((d) => ({ m, ...d, on: taken.find((t) => t.med === m.id && t.slot === d.slot) }))).sort((a, b) => (a.label === "Evening" ? 1 : 0) - (b.label === "Evening" ? 1 : 0));
  const left = due.filter((d) => !d.on).length;
  const asNeeded = meds.filter((m) => /as needed/i.test(m.schedule));
  const coming = meds.map((m) => ({ m, d: nextDay(m.schedule, today) })).filter((x): x is { m: Med; d: string } => !!x.d).sort((a, b) => a.d.localeCompare(b.d));

  function startTracker() {
    try {
      localStorage.setItem(ZEPBOUND_ENABLED_KEY, "true");
      if (!localStorage.getItem(ZEPBOUND_KEY)) localStorage.setItem(ZEPBOUND_KEY, JSON.stringify({ dose: 2.5, injectionDay: "Tuesday", siteIndex: 0, logs: [] } satisfies ZepboundData));
      setTracker(true);
    } catch { setErr("This browser won’t let the tracker save. Turn off private browsing and try again."); }
  }
  // Hiding keeps the history. It used to delete it.
  function hideTracker() { try { localStorage.removeItem(ZEPBOUND_ENABLED_KEY); } catch { /* storage off */ } setTracker(false); }

  return (
    <div className="page-pad stack stack--lg" style={{ "--section": "light-dark(#14833F, #5FD08A)" } as React.CSSProperties}>
      {err && <p className="err" role="alert">{err}</p>}
<div className="cols"><div className="col">
      {due.length > 0 && (
        <section className="stack">
          <h2 className="sec-title">{left ? `${left} dose${left === 1 ? "" : "s"} left today` : "All taken today"}</h2>
          <div className="plain-card">{due.map(({ m, slot, label, on }) => (
            <div key={`${m.id}${slot}`} className="line">
              <span className="line-main"><b>{m.name}</b><small>{on ? `Taken at ${on.at}` : [m.dose, label === "Today" ? "" : label.toLowerCase()].filter(Boolean).join(", ")}</small></span>
              <button type="button" className={on ? "text-btn" : "btn2 btn2--sm"} disabled={busy} aria-label={`${on ? "Undo" : "Take"} ${m.name}${label === "Today" ? "" : `, ${label.toLowerCase()}`}`} onClick={() => dose(m.id, slot, !on)}>{on ? "Undo" : "Take"}</button>
            </div>
          ))}</div>
        </section>
      )}
      {meds.length === 0 && !failed && <p>Add what you take, and tick off each dose here.</p>}

      {form ? (
        <form className="plain-card stack" style={{ padding: 16 }} onSubmit={(e) => { e.preventDefault(); const d = { name: form.name.trim(), dose: form.dose.trim(), schedule: form.schedule }; if (!d.name || !d.dose) return; run(() => (form.id ? updateMedication(form.id, d) : addMedication(d)), () => setForm(null)); }}>
          <h2 className="sec-title">{form.id ? "Change this medicine" : "Add a medicine"}</h2>
          <label className="field-lg field-lg--sm">Name<input autoFocus value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="field-lg field-lg--sm">Dose, from the label<input value={form.dose} maxLength={60} placeholder="1 tablet" onChange={(e) => setForm({ ...form, dose: e.target.value })} /></label>
          <label className="field-lg field-lg--sm">When<select value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })}>{[...new Set([form.schedule, ...SCHEDULES])].map((x) => <option key={x} value={x}>{scheduleWords(x)}</option>)}</select></label>
          <div className="two-up"><button type="button" className="btn2" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="btn2 btn2--primary" disabled={busy || !form.name.trim() || !form.dose.trim()}>{busy ? "Saving…" : "Save"}</button></div>
          {form.id && <button type="button" className="text-btn text-btn--danger" disabled={busy} onClick={() => { if (confirm(`Remove ${form.name} from your list?`)) run(() => removeMedication(form.id!), () => setForm(null)); }}>Remove from my list</button>}
        </form>
      ) : <button type="button" className={`btn2${meds.length ? "" : " btn2--primary"}`} onClick={() => setForm({ name: "", dose: "", schedule: "Daily · AM" })}>Add a medicine</button>}

      {coming.length > 0 && <section className="stack"><h2 className="sec-title">Coming up</h2><div className="plain-card">{coming.map(({ m, d }) => <div key={m.id} className="line"><span className="line-main"><b>{m.name}</b><small>{m.dose}</small></span><span className="muted">{new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}</span></div>)}</div></section>}
</div><div className="col">
      {asNeeded.length > 0 && <section className="stack"><h2 className="sec-title">Only when needed</h2><div className="plain-card">{asNeeded.map((m) => { const on = taken.find((t) => t.med === m.id); return <div key={m.id} className="line"><span className="line-main"><b>{m.name}</b><small>{on ? `Last marked at ${on.at} today` : m.dose}</small></span><button type="button" className={on ? "text-btn" : "btn2 btn2--sm"} disabled={busy} aria-label={`${on ? "Undo" : "Took"} ${m.name}`} onClick={() => dose(m.id, 0, !on)}>{on ? "Undo" : "Took it"}</button></div>; })}</div></section>}

      {meds.length > 0 && (
        <section className="stack">
          <h2 className="sec-title">Your list</h2>
          <div className="plain-card">{meds.map((m) => <button key={m.id} type="button" className="line" onClick={() => setForm({ ...m })}><span className="line-main"><b>{m.name}</b><small>{m.dose}, {scheduleWords(m.schedule).replace(/^./, (c) => c.toLowerCase())}</small></span><span className="text-btn" aria-hidden>Edit</span></button>)}</div>
          <p className="ios-footnote muted">This is your own record. Check any change with your doctor or pharmacist.</p>
        </section>
      )}

      {tracker ? <section className="stack"><h2 className="sec-title">Injection tracker</h2><ZepboundCard /><button type="button" className="text-btn" onClick={hideTracker}>Hide this tracker</button></section>
        : <div className="plain-card"><div className="line"><span className="line-main"><b>Track a weekly injection</b><small>Doses and which side is next, for Zepbound and others like it</small></span><button type="button" className="text-btn" onClick={startTracker}>Turn on</button></div></div>}
</div></div>
    </div>
  );
}
