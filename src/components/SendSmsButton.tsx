"use client";

import { useState } from "react";

// A "Send SMS" button that opens a small modal with From / To / message, then
// texts the caller from one of the business's own Twilio numbers (the source
// line the caller reached). The From defaults to that line but can be edited;
// the server only honors a From that is one of the business's owned numbers.
export default function SendSmsButton({
  callId,
  toNumber,
  fromNumber,
  className,
  label = "Send SMS",
}: {
  callId: string;
  toNumber: string | null; // the caller/client we're texting
  fromNumber: string | null; // the business/source line to send from
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(fromNumber ?? "");
  const [to, setTo] = useState(toNumber ?? "");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "done" | "error">(
    "idle"
  );
  const [message, setMessage] = useState("");

  function stop(e: React.MouseEvent) {
    e.stopPropagation();
  }

  function openModal(e: React.MouseEvent) {
    e.stopPropagation();
    setFrom(fromNumber ?? "");
    setTo(toNumber ?? "");
    setBody("");
    setStatus("idle");
    setMessage("");
    setOpen(true);
  }

  function close(e?: React.MouseEvent) {
    e?.stopPropagation();
    setOpen(false);
  }

  async function send(e: React.MouseEvent) {
    e.stopPropagation();
    if (!to.trim()) {
      setStatus("error");
      setMessage("Enter the number to text.");
      return;
    }
    if (!body.trim()) {
      setStatus("error");
      setMessage("Type a message to send.");
      return;
    }
    setStatus("sending");
    setMessage("");
    try {
      const res = await fetch("/api/twilio/send-sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callId,
          from: from.trim(),
          to: to.trim(),
          body: body.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus("error");
        setMessage(data?.error || "Could not send the message.");
        return;
      }
      setStatus("done");
      setMessage(`Sent to ${data?.to || to.trim()}.`);
    } catch {
      setStatus("error");
      setMessage("Network error. Please try again.");
    }
  }

  const btn =
    className ??
    "rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm px-3 py-1.5 whitespace-nowrap";

  const busy = status === "sending" || status === "done";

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
                Send SMS
              </h3>
              <p className="text-sm text-neutral-500">
                Text the caller from your business line.
              </p>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-neutral-700">
                From
              </label>
              <input
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                onClick={stop}
                placeholder="+1 555 123 4567"
                disabled={busy}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:bg-neutral-100"
              />
              <p className="text-xs text-neutral-400">
                Must be one of your Twilio numbers — defaults to the line this
                caller reached.
              </p>
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-neutral-700">To</label>
              <input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                onClick={stop}
                placeholder="+1 555 987 6543"
                disabled={busy}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:bg-neutral-100"
              />
            </div>

            <div className="space-y-1">
              <label className="text-sm font-medium text-neutral-700">
                Message
              </label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onClick={stop}
                rows={4}
                placeholder="Type your message…"
                disabled={busy}
                className="w-full resize-y rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:bg-neutral-100"
              />
              <p className="text-right text-xs text-neutral-400">
                {body.length} chars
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
                  onClick={send}
                  disabled={status === "sending"}
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white px-4 py-1.5 text-sm"
                >
                  {status === "sending" ? "Sending…" : "Send"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
