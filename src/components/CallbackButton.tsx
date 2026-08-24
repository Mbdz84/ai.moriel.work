"use client";

import { useState } from "react";

// A "Call back" button that opens a small modal asking which number to be
// reached at, then starts a Twilio callback bridge: your phone rings first
// (from the business line), and once you answer the client is dialed and the
// two calls are joined. Your personal number is never shown to the client.
export default function CallbackButton({
  callId,
  clientNumber,
  defaultNumber,
  className,
  label = "Call back",
}: {
  callId: string;
  clientNumber: string | null;
  defaultNumber?: string | null;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState(defaultNumber ?? "");
  const [status, setStatus] = useState<"idle" | "calling" | "done" | "error">(
    "idle"
  );
  const [message, setMessage] = useState("");

  function stop(e: React.MouseEvent) {
    e.stopPropagation();
  }

  function openModal(e: React.MouseEvent) {
    e.stopPropagation();
    setNumber(defaultNumber ?? "");
    setStatus("idle");
    setMessage("");
    setOpen(true);
  }

  function close(e?: React.MouseEvent) {
    e?.stopPropagation();
    setOpen(false);
  }

  async function call(e: React.MouseEvent) {
    e.stopPropagation();
    if (!number.trim()) {
      setStatus("error");
      setMessage("Enter the number to be reached at.");
      return;
    }
    setStatus("calling");
    setMessage("");
    try {
      const res = await fetch("/api/twilio/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId, agentNumber: number.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus("error");
        setMessage(data?.error || "Could not start the call.");
        return;
      }
      setStatus("done");
      setMessage(
        "Calling you now — answer your phone and you'll be connected to the client."
      );
    } catch {
      setStatus("error");
      setMessage("Network error. Please try again.");
    }
  }

  const btn =
    className ??
    "rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm px-3 py-1.5 whitespace-nowrap";

  return (
    <>
      <button type="button" onClick={openModal} className={btn}>
        {label}
      </button>

      {open && (
        <div
          onClick={close}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div
            onClick={stop}
            className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl space-y-4"
          >
            <div className="space-y-1">
              <h3 className="text-lg font-semibold text-neutral-900">
                Call back client
              </h3>
              <p className="text-sm text-neutral-500">
                {clientNumber
                  ? `We'll connect you to ${clientNumber}.`
                  : "We'll connect you to this client."}{" "}
                Your phone rings first, then we dial the client from your
                business line.
              </p>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-neutral-700">
                Ring me at
              </label>
              <input
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                onClick={stop}
                placeholder="+1 555 123 4567"
                disabled={status === "calling" || status === "done"}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:bg-neutral-100"
              />
              <p className="text-xs text-neutral-400">
                {defaultNumber
                  ? "Your saved default — change it for this call if you like."
                  : "Tip: set a default on the Company settings page."}
              </p>
            </div>

            {message && (
              <p
                className={`rounded-lg px-3 py-2 text-sm ${
                  status === "error"
                    ? "bg-rose-50 text-rose-700"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {message}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-100"
              >
                {status === "done" ? "Close" : "Cancel"}
              </button>
              {status !== "done" && (
                <button
                  type="button"
                  onClick={call}
                  disabled={status === "calling"}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-1.5 text-sm"
                >
                  {status === "calling" ? "Calling…" : "Call"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
