"use client";

// A section that folds.
//
// Shut, a fold costs one row and says what is inside it. A page that wants one
// section open at a time passes `open` and `onToggle`; otherwise the fold
// remembers its own state on this device.

import { useLocalValue, writeLocal } from "../_lib/ui-state";

export function Fold({
  id,
  storageKey,
  title,
  count,
  summary,
  accessory,
  defaultOpen = false,
  open: controlled,
  onToggle,
  children,
}: {
  /** Anchor target, so a tile above can link straight to this section. */
  id?: string;
  /** Stable key for remembering the open state, per child per section. */
  storageKey: string;
  title: string;
  /** Shown as a pill on the right — how much is inside. */
  count?: number | string;
  /** One line of what is inside, read when the fold is shut. */
  summary?: string;
  /** Stays under the header whether the fold is open or shut. */
  accessory?: React.ReactNode;
  defaultOpen?: boolean;
  /** Set by a page that decides which section is open. */
  open?: boolean;
  onToggle?: () => void;
  children: React.ReactNode;
}) {
  const remembered = useLocalValue<boolean>(storageKey, defaultOpen);
  const open = controlled ?? remembered;

  return (
    <section
      className="ios-group"
      id={id}
      // Shut folds sit closer together than open ones. A screen with ten of
      // them is meant to be an overview, and the design system's 22px between
      // sections is spacing for content, not for a table of contents.
      // scroll-margin keeps the four tiles' #spelling and #scripture jumps from
      // landing with the heading against the very top of the scroller.
      style={{ marginTop: open ? undefined : 10, scrollMarginTop: 12 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "10px var(--ios-gutter) 6px" }}>
        <button
          type="button"
          onClick={() => (onToggle ? onToggle() : writeLocal(storageKey, !open))}
          aria-expanded={open}
          style={{
            display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0,
            minHeight: 44, padding: 0, background: "none", border: "none", cursor: "pointer",
            textAlign: "left", color: "inherit",
          }}
        >
          <span
            aria-hidden
            style={{
              fontSize: 11, lineHeight: 1, color: "var(--ios-label-3)", flexShrink: 0,
              transform: open ? "rotate(90deg)" : "none", transition: "transform 0.15s ease",
            }}
          >
            <svg width="9" height="14" viewBox="0 0 9 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1.5 1.5 7 7l-5.5 5.5" /></svg>
          </span>
          <span
            className="ios-group-header"
            style={{ padding: 0, margin: 0, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {title}
          </span>
          {count != null && count !== 0 && (
            <span
              className="ios-caption"
              style={{
                color: "var(--ios-label-2)", background: "var(--ios-fill)",
                borderRadius: 999, padding: "2px 9px", fontWeight: 600, flexShrink: 0,
              }}
            >
              {count}
            </span>
          )}
        </button>
      </div>
      {accessory}
      {!open && summary != null && summary !== "" ? (
        <p
          className="ios-group-footer ios-footnote"
          style={{
            margin: 0, color: "var(--ios-label-3)",
            display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden",
          }}
        >
          {summary}
        </p>
      ) : null}
      {open ? children : null}
    </section>
  );
}
