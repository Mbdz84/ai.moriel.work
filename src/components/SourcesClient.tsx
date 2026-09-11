"use client";

import { useState } from "react";
import SourceCard, { type SourceCfg } from "./SourceCard";
import { type TwilioNumber } from "./NumberSelect";

type Assistant = { id: string; name: string; platform: "vapi" };

export default function SourcesClient({
  assistants,
  cfgFor,
  accountNumber,
  phoneByAssistant,
  twilioNumbers,
  saveSources,
}: {
  assistants: Assistant[];
  cfgFor: Record<string, SourceCfg | undefined>;
  accountNumber: string;
  phoneByAssistant: Record<string, { number: string; provider: string }>;
  twilioNumbers: TwilioNumber[];
  saveSources: (data: FormData) => Promise<void>;
}) {
  const [expandOverride, setExpandOverride] = useState<boolean | null>(null);
  const allCount = assistants.length;

  return (
    <form action={saveSources} className="space-y-4">
      {allCount > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setExpandOverride(true)}
            className="rounded border border-neutral-300 px-3 py-1 text-xs text-neutral-600 hover:bg-neutral-100"
          >
            Expand all
          </button>
          <button
            type="button"
            onClick={() => setExpandOverride(false)}
            className="rounded border border-neutral-300 px-3 py-1 text-xs text-neutral-600 hover:bg-neutral-100"
          >
            Collapse all
          </button>
        </div>
      )}
      <div className="space-y-4">
        {assistants.map((a) => (
          <SourceCard
            key={`${a.platform}:${a.id}`}
            assistant={a}
            platform={a.platform}
            cfg={cfgFor[a.id]}
            accountNumber={accountNumber}
            assignedNumber={phoneByAssistant[a.id]?.number || ""}
            assignedProvider={phoneByAssistant[a.id]?.provider || ""}
            twilioNumbers={twilioNumbers}
            expandOverride={expandOverride}
          />
        ))}
      </div>
      <button
        type="submit"
        className="rounded bg-black text-white px-4 py-2 text-sm"
      >
        Save sources
      </button>
    </form>
  );
}
