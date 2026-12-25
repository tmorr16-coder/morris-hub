"use client";

import { createContext, useContext, useState, useEffect } from "react";

export type ViewMode = "family" | "personal";

interface NavMode {
  /** True for solo users (individual/student persona) — always "Me", no toggle. */
  personal: boolean;
  /** Current scope. Drives the Today content and the footer's Family/Me tab. */
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  /** Apps this person has, or null for all. Only for what to show: each app checks access itself. */
  apps: string[] | null;
  /** Young children this person looks after, each with a link in the menu. */
  kids: { id: string; name: string }[];
}

const NO_KIDS: { id: string; name: string }[] = [];

const NavModeContext = createContext<NavMode>({ personal: false, mode: "family", setMode: () => {}, apps: null, kids: NO_KIDS });

const STORAGE_KEY = "morris:navMode";

export function NavModeProvider({
  personal,
  apps = null,
  kids = NO_KIDS,
  children,
}: {
  personal: boolean;
  apps?: string[] | null;
  kids?: { id: string; name: string }[];
  children: React.ReactNode;
}) {
  const [mode, setModeState] = useState<ViewMode>(personal ? "personal" : "family");

  // Restore the last-selected scope so a full reload keeps the footer tab in sync.
  useEffect(() => {
    if (personal) return; // solo users are always "personal"
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved === "family" || saved === "personal") setModeState(saved);
    } catch {
      /* localStorage unavailable */
    }
  }, [personal]);

  const setMode = (m: ViewMode) => {
    setModeState(m);
    try {
      localStorage.setItem(STORAGE_KEY, m);
    } catch {
      /* ignore */
    }
  };

  // Solo users have no family scope — force "personal" regardless of stored mode.
  const effectiveMode: ViewMode = personal ? "personal" : mode;

  return (
    <NavModeContext.Provider value={{ personal, mode: effectiveMode, setMode, apps, kids }}>
      {children}
    </NavModeContext.Provider>
  );
}

export function useNavMode(): NavMode {
  return useContext(NavModeContext);
}
