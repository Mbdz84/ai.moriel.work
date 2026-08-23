"use client";

import { useState } from "react";

export type TwilioNumber = { phoneNumber: string; label: string };

// From-number picker: a dropdown of the account's Twilio numbers, plus a
// "Custom…" option that reveals a text box. The chosen value is submitted
// under `name` via a hidden input, so the server actions read it exactly as
// they did when this was a plain text field.
export default function NumberSelect({
  name,
  defaultValue = "",
  numbers,
  blankLabel = "Not set",
}: {
  name: string;
  defaultValue?: string;
  numbers: TwilioNumber[];
  blankLabel?: string;
}) {
  const known = new Set(numbers.map((n) => n.phoneNumber));
  const startCustom = Boolean(defaultValue) && !known.has(defaultValue);

  const [sel, setSel] = useState(startCustom ? "__custom__" : defaultValue);
  const [custom, setCustom] = useState(startCustom ? defaultValue : "");

  const value = sel === "__custom__" ? custom : sel;
  const box = "w-full rounded border border-neutral-300 px-3 py-2 text-sm";

  return (
    <div className="space-y-2">
      {/* The real submitted value — always in sync with the picker below. */}
      <input type="hidden" name={name} value={value} />
      <select
        value={sel}
        onChange={(e) => setSel(e.target.value)}
        className={box}
      >
        <option value="">{blankLabel}</option>
        {numbers.map((n) => (
          <option key={n.phoneNumber} value={n.phoneNumber}>
            {n.phoneNumber}
            {n.label ? ` — ${n.label}` : ""}
          </option>
        ))}
        <option value="__custom__">Custom…</option>
      </select>
      {sel === "__custom__" && (
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="+1..."
          className={box}
          autoComplete="off"
        />
      )}
    </div>
  );
}
