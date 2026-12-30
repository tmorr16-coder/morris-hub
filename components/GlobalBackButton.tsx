"use client";

// A single, always-present back affordance so every screen you navigate INTO
// has a way back. History-aware (router.back), so it works regardless of where
// you came from. Hidden on the app's true entry points (Today, pre-auth, the
// standalone demo) where a back arrow would have nowhere to go. When shown, it
// flags <body data-back> so the title area reserves room for it (see globals.css).

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

// Screens reachable as top-level entry points (no back target).
const NO_BACK = new Set<string>([
  "/",
  "/login",
  "/onboarding",
  "/privacy",
  "/home",       // Today — the app home
  // The other places on the bottom bar, and the tabs along their tops. Nothing
  // is "behind" them, and a header that moves between tabs reads as a new screen.
  "/home/family", "/home/family/together", "/home/family/calendar",
  "/health", "/health/train", "/health/records",
  "/home/more",
  "/ios-demo",
]);

export default function GlobalBackButton() {
  const pathname = usePathname();
  const router = useRouter();

  // The child's screen has its own big Back buttons and nothing behind it a
  // child should be sent to; this one only sat on top of the level bar.
  const kidScreen = !!pathname && (pathname === "/kid" || pathname.endsWith("/kid") || pathname === "/ios-demo/buddy");
  const show = !!pathname && !NO_BACK.has(pathname) && !pathname.startsWith("/auth") && !pathname.startsWith("/shared/") && !kidScreen;

  useEffect(() => {
    if (show) document.body.setAttribute("data-back", "true");
    else document.body.removeAttribute("data-back");
    return () => document.body.removeAttribute("data-back");
  }, [show]);

  if (!show) return null;

  return (
    <button
      type="button"
      className="global-back-btn"
      aria-label="Back"
      onClick={() => router.back()}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>
  );
}
