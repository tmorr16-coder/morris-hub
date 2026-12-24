"use client";

export function PinField({ label, value, onChange, fresh = false, autoFocus }: { label: string; value: string; onChange: (v: string) => void; fresh?: boolean; autoFocus?: boolean }) {
  return (
    <label className="field-lg field-lg--sm">{label}
      <input className="pin-input" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete={fresh ? "new-password" : "off"} autoFocus={autoFocus}
        value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
    </label>
  );
}
