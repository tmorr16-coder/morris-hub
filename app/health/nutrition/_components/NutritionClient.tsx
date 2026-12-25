"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, useEffect, useRef, useCallback } from "react";
import type { FoodResult } from "@/app/api/health/food-search/route";
import { addMeal, deleteMeal, toggleFavorite } from "../actions";
import type { MealType } from "../actions";
import ChatWidget from "../../_components/ChatWidget";
import { Segmented, Cell } from "@/components/ios";

export interface Meal {
  id: string;
  meal_type: MealType;
  name: string;
  calories_est: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  notes: string | null;
  is_favorite: boolean;
}

interface Props {
  date: string;
  meals: Meal[];
  favorites: Meal[];
  savedGoal: number | null;
  failed: boolean;
}

const MEAL_SECTIONS: { type: MealType; label: string }[] = [
  { type: "breakfast", label: "Breakfast" },
  { type: "lunch",     label: "Lunch" },
  { type: "dinner",    label: "Dinner" },
  { type: "snack",     label: "Snack" },
];

const cellInput: React.CSSProperties = {
  width: "100%", border: "none", background: "transparent",
  color: "var(--ios-label)", fontSize: 17, outline: "none", padding: 0,
  fontFamily: "inherit",
};
const searchField: React.CSSProperties = {
  width: "100%", padding: "10px 14px", borderRadius: 10, border: "none",
  background: "var(--ios-fill)", color: "var(--ios-label)", fontSize: 17,
  outline: "none", boxSizing: "border-box", fontFamily: "inherit",
};

function AddMealSheet({
  date,
  defaultType,
  onClose,
  onAdded,
}: {
  date: string;
  defaultType: MealType;
  onClose: () => void;
  onAdded: (meal: Meal) => void;
}) {
  const [, startTransition] = useTransition();
  const [mealType, setMealType] = useState<MealType>(defaultType);
  const [name, setName] = useState("");
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  // Food database search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<FoodResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const handleFoodSearch = useCallback((q: string) => {
    setSearchQuery(q);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    if (q.length < 2) { setSearchResults([]); setShowResults(false); return; }
    setSearching(true);
    searchTimeout.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/health/food-search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setSearchResults(data.results ?? []);
        setShowResults(true);
      } catch { setSearchResults([]); }
      finally { setSearching(false); }
    }, 400);
  }, []);

  function selectFood(food: FoodResult) {
    const label = food.brand ? `${food.name} (${food.brand})` : food.name;
    setName(label);
    if (food.calories_per_serving != null) setCalories(String(food.calories_per_serving));
    if (food.protein_g != null) setProtein(String(food.protein_g));
    if (food.carbs_g != null) setCarbs(String(food.carbs_g));
    if (food.fat_g != null) setFat(String(food.fat_g));
    setSearchQuery("");
    setShowResults(false);
  }

  const valid = name.trim().length > 0;

  function handleSave() {
    if (!valid) return;
    setSaving(true); setFailed(false);
    startTransition(async () => {
      const result: { error?: string; id?: string } = await addMeal({
        date,
        meal_type: mealType,
        name: name.trim(),
        calories_est: calories ? parseInt(calories) : null,
        protein_g: protein ? parseFloat(protein) : null,
        carbs_g: carbs ? parseFloat(carbs) : null,
        fat_g: fat ? parseFloat(fat) : null,
        notes: notes.trim() || null,
      });
      if (!result.error && result.id) {
        onAdded({
          id: result.id,
          meal_type: mealType,
          name: name.trim(),
          calories_est: calories ? parseInt(calories) : null,
          protein_g: protein ? parseFloat(protein) : null,
          carbs_g: carbs ? parseFloat(carbs) : null,
          fat_g: fat ? parseFloat(fat) : null,
          notes: notes.trim() || null,
          is_favorite: false,
        });
      }
      else setFailed(true);
      setSaving(false);
    });
  }

  return (
    <>
      <div className="ios-sheet-backdrop" onClick={onClose} />
      <div className="ios-sheet">
        <div className="ios-grabber" />

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <div className="ios-headline">Add food</div>
          <button onClick={onClose} className="ios-btn ios-btn--plain">Cancel</button>
        </div>

        {/* Meal type */}
        <Segmented
          options={MEAL_SECTIONS.map((s) => ({ value: s.type, label: s.label }))}
          value={mealType}
          onChange={setMealType}
          style={{ margin: "0 0 14px" }}
        />

        {/* Food database search */}
        <div style={{ position: "relative", marginBottom: 14 }}>
          <input
            value={searchQuery}
            onChange={(e) => handleFoodSearch(e.target.value)}
            placeholder="Search foods, like Greek yogurt"
            autoFocus
            style={searchField}
          />
          {searching && (
            <span className="ios-footnote" style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", color: "var(--ios-label-3)" }}>…</span>
          )}
          {showResults && searchResults.length > 0 && (
            <div className="ios-list" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, marginTop: 4, maxHeight: 280, overflowY: "auto", boxShadow: "0 8px 28px rgba(0,0,0,0.18)" }}>
              {searchResults.map((food) => (
                <Cell
                  key={food.id}
                  chevron={false}
                  onClick={() => selectFood(food)}
                  title={food.brand ? `${food.name} (${food.brand})` : food.name}
                  subtitle={[
                    `${food.serving_size_g}g serving`,
                    food.calories_per_serving != null ? `${food.calories_per_serving} cal` : null,
                    food.protein_g != null ? `${food.protein_g}g protein` : null,
                  ].filter(Boolean).join(", ")}
                />
              ))}
              <Cell chevron={false} onClick={() => setShowResults(false)} title={<span style={{ color: "var(--ios-label-2)" }}>Close</span>} />
            </div>
          )}
        </div>

        {/* Details */}
        <div className="ios-list" style={{ margin: 0 }}>
          <div className="ios-cell">
            <input aria-label="Meal name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like chicken and rice bowl" style={cellInput} />
          </div>
          <div className="ios-cell">
            <span className="ios-cell-body"><span className="ios-cell-title" style={{ fontSize: 15, color: "var(--ios-label-2)" }}>Calories</span></span>
            <input aria-label="Calories" value={calories} onChange={(e) => setCalories(e.target.value)} type="number" min="0" inputMode="numeric" placeholder="—" style={{ ...cellInput, width: 90, textAlign: "right" }} />
          </div>
          <div className="ios-cell">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, width: "100%" }}>
              {[
                { label: "Protein", val: protein, set: setProtein, color: "var(--ios-label-2)" },
                { label: "Carbs",   val: carbs,   set: setCarbs,   color: "var(--ios-label-2)" },
                { label: "Fat",     val: fat,     set: setFat,     color: "var(--ios-label-2)" },
              ].map(({ label, val, set, color }) => (
                <div key={label}>
                  <div className="ios-caption" style={{ color,  marginBottom: 4 }}>{label}</div>
                  <input aria-label={`${label} (grams)`} value={val} onChange={(e) => set(e.target.value)} type="number" min="0" step="0.1" placeholder="—" inputMode="decimal" style={{ ...cellInput, textAlign: "center", background: "var(--ios-fill)", borderRadius: 8, padding: "8px 4px" }} />
                </div>
              ))}
            </div>
          </div>
          <div className="ios-cell">
            <input aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" style={cellInput} />
          </div>
        </div>

        {failed && <p className="err" role="alert" style={{ marginTop: 12 }}>That didn’t save. Try again.</p>}
        <button
          disabled={!valid || saving}
          onClick={handleSave}
          className="ios-btn ios-btn--primary"
          style={{ marginTop: 16, opacity: valid && !saving ? 1 : 0.5 }}
        >
          {saving ? "Saving…" : "Add food"}
        </button>
      </div>
    </>
  );
}

const num = (n: number | null) => Number(n ?? 0);
const facts = (m: Meal) => [m.calories_est != null ? `${m.calories_est} cal` : "", m.protein_g != null ? `${Math.round(num(m.protein_g))} g protein` : ""].filter(Boolean).join(", ");
const mealNow = (): MealType => { const h = new Date().getHours(); return h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 17 ? "snack" : "dinner"; };

export default function NutritionClient({ date, meals: initialMeals, favorites, savedGoal, failed }: Props) {
  const router = useRouter();
  const [meals, setMeals] = useState<Meal[]>(initialMeals);
  // One row per usual, however many times it was starred.
  const [usuals, setUsuals] = useState<Meal[]>(() => [...new Map(favorites.map((f) => [f.name.toLowerCase(), f])).values()]);
  const [adding, setAdding] = useState<MealType | null>(null);
  const [err, setErr] = useState(failed ? "Today’s food didn’t load. Pull down to try again." : "");
  const [undo, setUndo] = useState<Meal | null>(null);
  const [busy, start] = useTransition();
  const [goal, setGoal] = useState<number | null>(savedGoal);
  useEffect(() => {
    if (savedGoal) return;
    try { const g = parseInt(JSON.parse(localStorage.getItem("health-dashboard-profile") ?? "{}").calorieGoal); if (g > 0) setGoal(g); } catch { /* no goal saved here */ }
  }, [savedGoal]);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);

  const run = (f: () => Promise<{ error?: string; id?: string }>, ok?: (id?: string) => void) => start(async () => {
    setErr("");
    const r = await f().catch(() => ({ error: "offline" }) as { error?: string; id?: string });
    if (r.error) setErr("That didn’t save. Check your connection and try again."); else { ok?.(r.id); router.refresh(); }
  });
  const log = (m: Meal, type: MealType, star = false) => run(() => addMeal({ date, meal_type: type, name: m.name, calories_est: m.calories_est, protein_g: m.protein_g, carbs_g: m.carbs_g, fat_g: m.fat_g, notes: m.notes, is_favorite: star }), (id) => {
    const row = { ...m, id: id!, meal_type: type, is_favorite: star };
    setUndo(null); setMeals((l) => [...l, row]); if (star) setUsuals((l) => [...l, row]);
  });
  const remove = (m: Meal) => run(() => deleteMeal(m.id), () => { setMeals((l) => l.filter((x) => x.id !== m.id)); setUsuals((l) => l.filter((x) => x.id !== m.id)); setUndo(m); });
  const star = (m: Meal, on: boolean) => run(() => toggleFavorite(m.id, on), () => {
    setMeals((l) => l.map((x) => (x.id === m.id ? { ...x, is_favorite: on } : x)));
    setUsuals((l) => (on ? [...l.filter((x) => x.name.toLowerCase() !== m.name.toLowerCase()), { ...m, is_favorite: true }] : l.filter((x) => x.id !== m.id)));
  });

  const cal = meals.reduce((s, m) => s + num(m.calories_est), 0), grams = (k: "protein_g" | "carbs_g" | "fat_g") => Math.round(meals.reduce((s, m) => s + num(m[k]), 0));
  const isUsual = (m: Meal) => usuals.some((u) => u.name.toLowerCase() === m.name.toLowerCase());

  return (
    <div className="page-pad stack stack--lg" style={{ "--section": "light-dark(#14833F, #5FD08A)" } as React.CSSProperties}>
      {err && <p className="err" role="alert">{err}</p>}
<div className="cols"><div className="col">
      <section className="stack" style={{ gap: 10 }}>
        <p><span className="ios-num" style={{ fontSize: 36, fontWeight: 600 }}>{cal.toLocaleString()}</span> <span className="muted">{goal ? `of ${goal.toLocaleString()} calories` : "calories today"}</span></p>
        {goal && <div className="meter"><i style={{ width: `${Math.min(100, (cal / goal) * 100)}%` }} /></div>}
        <div className="row-between"><span className="muted">{grams("protein_g")} g protein, {grams("carbs_g")} g carbs, {grams("fat_g")} g fat</span><Link className="text-btn" href="/health/profile">{goal ? "Change goal" : "Set a goal"}</Link></div>
      </section>
      <button type="button" className="btn2 btn2--primary" onClick={() => setAdding(mealNow())}>Add food</button>

      {usuals.length > 0 && (
        <section className="stack">
          <h2 className="sec-title">Your usuals</h2>
          <div className="plain-card">{usuals.map((m) => (
            <div key={m.id} className="line"><span className="line-main"><b>{m.name}</b>{facts(m) && <small>{facts(m)}</small>}</span><button type="button" className="btn2 btn2--sm" disabled={busy} aria-label={`Add ${m.name}`} onClick={() => log(m, mealNow())}>Add</button></div>
          ))}</div>
        </section>
      )}

</div><div className="col">
      <section className="stack">
        <h2 className="sec-title">Eaten today</h2>
        {meals.length === 0 ? <p className="muted">Nothing yet.</p> : MEAL_SECTIONS.map((s) => {
          const l = meals.filter((m) => m.meal_type === s.type);
          return l.length > 0 && (
            <div key={s.type} className="stack" style={{ gap: 6 }}>
              <h3 style={{ fontSize: 16, fontWeight: 600 }}>{s.label}</h3>
              <div className="plain-card">{l.map((m) => (
                <div key={m.id} style={{ borderTop: "1px solid var(--ios-separator)", marginTop: -1, padding: "10px 0 2px" }}>
                  <b style={{ fontWeight: 600 }}>{m.name}</b>
                  {(facts(m) || m.notes) && <p className="ios-footnote muted">{[facts(m), m.notes].filter(Boolean).join(". ")}</p>}
                  <div className="chip-row" style={{ gap: 20 }}>
                    {isUsual(m) ? (m.is_favorite && <button type="button" className="text-btn" disabled={busy} onClick={() => star(m, false)}>Not a usual</button>) : <button type="button" className="text-btn" disabled={busy} onClick={() => star(m, true)}>Save as a usual</button>}
                    <button type="button" className="text-btn" disabled={busy} aria-label={`Remove ${m.name}`} onClick={() => remove(m)}>Remove</button>
                  </div>
                </div>
              ))}</div>
            </div>
          );
        })}
      </section>

      <details className="coach"><summary>Ask the nutrition coach</summary>
        <ChatWidget coach="nutrition" placeholder="Ask about calories or meal ideas" welcomeMessage="Ask me to estimate calories, suggest meals, or talk through your goals." addProfileContext />
      </details>

</div></div>
      {adding && <AddMealSheet date={date} defaultType={adding} onClose={() => setAdding(null)} onAdded={(m) => { setMeals((l) => [...l, m]); setAdding(null); router.refresh(); }} />}
      {undo && <div className="undo-bar" role="status"><span>{undo.name} removed</span><button type="button" onClick={() => log(undo, undo.meal_type, undo.is_favorite)}>Undo</button></div>}
    </div>
  );
}
