"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { keepMoneyOpen } from "@/app/money-lock/actions";

const REFRESH_MS = 4 * 60_000;

/**
 * Money stays open while it's being used and closes 15 minutes after the last
 * touch. The server decides both; this reports activity, and clears the screen
 * when time is up so the numbers don't sit there on an unattended phone.
 */
export default function KeepOpen({ left }: { left: number }) {
  const path = usePathname();
  useEffect(() => {
    // Time left, not a time of day: a phone whose clock is wrong would otherwise
    // be locked out for good. Two seconds over, so the server has closed it first.
    const from = (ms: number) => Date.now() + ms + 2_000;
    let end = from(left), asked = Date.now(), busy = false;
    const leave = () => window.location.replace(`/money-lock?next=${encodeURIComponent(path)}`);
    const check = () => { if (Date.now() >= end) leave(); };
    const used = async () => {
      if (Date.now() >= end) return leave();
      if (busy || Date.now() - asked < REFRESH_MS) return;
      busy = true; asked = Date.now();
      try { const r = await keepMoneyOpen(); if (r.left) end = from(r.left); } catch { /* offline: the clock keeps running */ }
      busy = false;
    };
    const t = setInterval(check, 5_000);
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, used, { capture: true, passive: true }));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => { clearInterval(t); events.forEach((e) => window.removeEventListener(e, used, { capture: true })); document.removeEventListener("visibilitychange", check); window.removeEventListener("pageshow", check); };
  }, [left, path]);
  return null;
}
