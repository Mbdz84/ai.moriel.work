"use client";

import { useState, useEffect } from "react";
import NumberSelect, { type TwilioNumber } from "./NumberSelect";

export type SourceCfg = {
  label?: string | null;
  agent_name?: string | null;
  from_number?: string | null;
  phone_number?: string | null;
  extra_sms_to?: string | null;
  extra_json_url?: string | null;
  extra_json_enabled?: boolean | null;
  // The raw API key never reaches the client; the server sends only whether
  // one is set and its last 5 characters for display.
  extra_json_key_set?: boolean | null;
  extra_json_key_last5?: string | null;
  extra_json_format?: string | null;
  exclude_from_global?: boolean | null;
  notify_spam?: boolean | null;
  caller_sms_enabled?: boolean | null;
  caller_link?: string | null;
  caller_link_label?: string | null;
  caller_sms_template?: string | null;
};

const input = "w-full rounded border border-neutral-300 px-3 py-2 text-sm";
const label = "text-sm font-medium text-neutral-700";

// The real CRM ingest endpoint — autofilled when the "CRM job" payload
// format is selected so admins don't have to type it.
const CRM_ENDPOINT = "https://api.moriel.work/api/ingest/job";

// One source (a Vapi assistant) with all its per-source routing config.
// Field names are suffixed with the assistant id ("field::<id>") so the
// server action can read each row unambiguously.
export default function SourceCard({
  assistant,
  cfg,
  accountNumber,
  assignedNumber = "",
  assignedProvider = "",
  platform = "vapi",
  twilioNumbers = [],
  expandOverride = null,
}: {
  assistant: { id: string; name: string };
  cfg?: SourceCfg;
  accountNumber: string;
  assignedNumber?: string;
  assignedProvider?: string;
  platform?: "vapi";
  twilioNumbers?: TwilioNumber[];
  expandOverride?: boolean | null;
}) {
  const platformLabel = "Vapi";
  const platformClass = "bg-sky-100 text-sky-700";
  const providerLabel =
    assignedProvider === "twilio"
      ? "Twilio"
      : assignedProvider === "vapi"
      ? "Vapi"
      : assignedProvider
      ? assignedProvider
      : "";
  const id = assistant.id;
  const initialNumbers = (cfg?.extra_sms_to || "")
    .split(/[,\n;]+/)
    .map((n) => n.trim())
    .filter(Boolean);

  const [numbers, setNumbers] = useState<string[]>(initialNumbers);
  const [showNumbers, setShowNumbers] = useState(initialNumbers.length > 0);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    if (expandOverride !== null) setCollapsed(!expandOverride);
  }, [expandOverride]);
  const [callerOn, setCallerOn] = useState(Boolean(cfg?.caller_sms_enabled));
  const [jsonOn, setJsonOn] = useState(Boolean(cfg?.extra_json_enabled));
  const initFormat = cfg?.extra_json_format || "crm";
  const [jsonFormat, setJsonFormat] = useState(initFormat);
  // Autofill the CRM endpoint when the source is already enabled on the CRM
  // format with no saved URL; otherwise keep whatever was saved (custom).
  const [jsonUrl, setJsonUrl] = useState(
    cfg?.extra_json_url ||
      (Boolean(cfg?.extra_json_enabled) && initFormat === "crm"
        ? CRM_ENDPOINT
        : "")
  );
  const jsonRunning = jsonOn && jsonUrl.trim().length > 0;
  // Show the masked key by default once one is saved; only reveal an input
  // when there is no key yet or the admin clicks "Change".
  const [editKey, setEditKey] = useState(!cfg?.extra_json_key_set);

  const setNum = (i: number, v: string) =>
    setNumbers((arr) => arr.map((n, idx) => (idx === i ? v : n)));
  const addNum = () => setNumbers((arr) => [...arr, ""]);
  const removeNum = (i: number) =>
    setNumbers((arr) => arr.filter((_, idx) => idx !== i));

  return (
    <div className="rounded-xl border border-neutral-200 bg-white shadow-sm p-5 space-y-4">
      {/* Header: identity + collapse toggle. Name, platform and JSON
          push on/off stay visible when the card is collapsed. */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-bold text-neutral-900 truncate">
              {assistant.name}
            </span>
            <span
              className={`rounded-full text-xs font-medium px-2 py-0.5 ${platformClass}`}
            >
              {platformLabel}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full text-xs font-medium px-2 py-0.5 ${
                jsonRunning
                  ? "bg-green-100 text-green-700"
                  : "bg-neutral-100 text-neutral-500"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  jsonRunning ? "bg-green-500" : "bg-neutral-400"
                }`}
              />
              JSON push {jsonRunning ? "on" : "off"}
            </span>
          </div>
          {!collapsed && (
            <div className="text-xs text-neutral-400 truncate font-mono">
              {id}
            </div>
          )}
          <input type="hidden" name={`provider::${id}`} value={platform} />
          {!collapsed && assignedNumber && (
            <div className="text-sm font-medium text-indigo-700">
              📞 {assignedNumber}
              {providerLabel && (
                <span className="ml-1 text-xs font-normal text-neutral-400">
                  · {providerLabel}
                </span>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "Expand source" : "Collapse source"}
          aria-expanded={!collapsed}
          className="shrink-0 flex h-7 w-7 items-center justify-center rounded border border-neutral-300 text-lg leading-none text-neutral-600 hover:bg-neutral-100"
        >
          {collapsed ? "+" : "−"}
        </button>
      </div>
      <input type="hidden" name="assistant_id" value={id} />

      {/* Collapsible body — inputs stay mounted (hidden) so a save persists */}
      <div className={collapsed ? "hidden" : "space-y-4"}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className={label}>Source name (brand it represents)</label>
          <input
            name={`label::${id}`}
            defaultValue={cfg?.label || assistant.name}
            placeholder={assistant.name}
            className={input}
          />
          <p className="text-xs text-neutral-400">
            Shown on the dashboard and at the top of the job SMS
            (&#123;source&#125;).
          </p>
        </div>

        <div className="space-y-1">
          <label className={label}>Agent / display name</label>
          <input
            name={`agent_name::${id}`}
            defaultValue={cfg?.agent_name || ""}
            placeholder="e.g. Dispatcher"
            className={input}
          />
          <p className="text-xs text-neutral-400">
            The &#123;agent&#125; token used in this source&apos;s texts.
          </p>
        </div>

        <div className="space-y-1">
          <label className={label}>Outbound number for texts</label>
          <NumberSelect
            name={`from_number::${id}`}
            defaultValue={cfg?.from_number || ""}
            numbers={twilioNumbers}
            blankLabel={`Use account default${
              accountNumber ? ` (${accountNumber})` : ""
            }`}
          />
          <p className="text-xs text-neutral-400">
            Texts for this source are sent from here.{" "}
            {assignedNumber
              ? `This assistant's assigned number is ${assignedNumber}.`
              : ""}{" "}
            Blank uses the account default
            {accountNumber ? ` (${accountNumber})` : ""}.
          </p>
        </div>

        <div className="space-y-1">
          <label className={label}>Source number (Call Back Button dial from selected number)</label>
          <NumberSelect
            name={`phone_number::${id}`}
            defaultValue={cfg?.phone_number || assignedNumber}
            numbers={twilioNumbers}
            blankLabel="Not set"
          />
          <p className="text-xs text-neutral-400">
            The number callers reach this source on. Used as the caller ID
            when you place a callback, and to tag blocked/spam calls with
            this source.
          </p>
        </div>

        {/* Extra recipient numbers — hidden behind a link until needed */}
        <div className="space-y-1">
          <label className={label}>Extra recipient numbers</label>
          {!showNumbers ? (
            <button
              type="button"
              onClick={() => {
                setShowNumbers(true);
                if (numbers.length === 0) addNum();
              }}
              className="text-sm text-indigo-600 hover:text-indigo-700"
            >
              + Add extra numbers
            </button>
          ) : (
            <div className="space-y-2">
              {numbers.map((n, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    name={`extra_sms_to::${id}`}
                    value={n}
                    onChange={(e) => setNum(i, e.target.value)}
                    placeholder="+1..."
                    className={input}
                  />
                  <button
                    type="button"
                    onClick={() => removeNum(i)}
                    className="rounded border border-neutral-300 px-3 text-sm hover:bg-neutral-100"
                    aria-label="Remove number"
                  >
                    −
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={addNum}
                className="text-sm text-indigo-600 hover:text-indigo-700"
              >
                + Add another number
              </button>
            </div>
          )}
          <p className="text-xs text-neutral-400">
            Also text these numbers for this source&apos;s jobs, on top of the
            global Team dispatch list.
          </p>
        </div>
      </div>

      {/* Text the caller a link (per source) */}
      <div className="space-y-2 rounded-lg border border-neutral-200 p-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            name={`caller_sms_enabled::${id}`}
            checked={callerOn}
            onChange={(e) => setCallerOn(e.target.checked)}
          />
          Text the caller a link after the call
        </label>
        <div className={callerOn ? "space-y-2" : "hidden"}>
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className={label}>Link label</label>
                <input
                  name={`caller_link_label::${id}`}
                  defaultValue={cfg?.caller_link_label || ""}
                  placeholder="e.g. Book your appointment"
                  className={input}
                />
              </div>
              <div className="space-y-1">
                <label className={label}>Link URL</label>
                <input
                  name={`caller_link::${id}`}
                  defaultValue={cfg?.caller_link || ""}
                  placeholder="https://your-link.com"
                  className={input}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className={label}>Message (optional)</label>
              <textarea
                name={`caller_sms_template::${id}`}
                defaultValue={cfg?.caller_sms_template || ""}
                placeholder="Leave blank for the default. Tokens: {business} {agent} {name} {link} {link_label}"
                className={`${input} min-h-20 font-mono`}
              />
            </div>
            <p className="text-xs text-neutral-400">
              Sent from this source&apos;s outbound number.
            </p>
          </div>
        </div>
      </div>

      {/* Spam notify (per source) */}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name={`notify_spam::${id}`}
          defaultChecked={Boolean(cfg?.notify_spam)}
        />
        Notify me about spam / no-intent calls for this source
      </label>

      {/* Advanced — always expanded */}
      <div className="border-t border-neutral-100 pt-3 space-y-3">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                name={`extra_json_enabled::${id}`}
                checked={jsonOn}
                onChange={(e) => {
                  const on = e.target.checked;
                  setJsonOn(on);
                  if (on && jsonFormat === "crm" && jsonUrl.trim() === "")
                    setJsonUrl(CRM_ENDPOINT);
                }}
              />
              Send jobs to a JSON / CRM endpoint
            </label>
            {jsonRunning ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-100 text-green-700 text-xs font-medium px-2.5 py-1">
                <span className="h-2 w-2 rounded-full bg-green-500" />
                On · running
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 text-neutral-500 text-xs font-medium px-2.5 py-1">
                <span className="h-2 w-2 rounded-full bg-neutral-400" />
                {jsonOn ? "On · add a URL" : "Off"}
              </span>
            )}
          </div>

          <div className={jsonOn ? "space-y-3" : "hidden"}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className={label}>Payload format</label>
              <select
                name={`extra_json_format::${id}`}
                value={jsonFormat}
                onChange={(e) => {
                  const v = e.target.value;
                  setJsonFormat(v);
                  // Autofill the CRM endpoint when switching to CRM if the
                  // field is empty; leave a custom URL (or the raw option) alone.
                  if (v === "crm" && jsonUrl.trim() === "")
                    setJsonUrl(CRM_ENDPOINT);
                }}
                className={input}
              >
                <option value="crm">
                  CRM job (api.moriel.work ingest)
                </option>
                <option value="raw">Raw job data</option>
              </select>
              <p className="text-xs text-neutral-400">
                CRM sends customerName / customerPhone / customerAddress /
                jobType / description. Raw sends the internal job fields.
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className={label}>API key (Bearer)</label>
                {cfg?.extra_json_key_set &&
                  (!editKey ? (
                    <button
                      type="button"
                      onClick={() => setEditKey(true)}
                      className="text-xs text-indigo-600 hover:text-indigo-700"
                    >
                      Change API key
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditKey(false)}
                      className="text-xs text-neutral-500 hover:text-neutral-800"
                    >
                      Keep current key
                    </button>
                  ))}
              </div>
              {!editKey ? (
                <div
                  className={`${input} font-mono text-neutral-500 bg-neutral-50 truncate`}
                >
                  ••••••••{cfg?.extra_json_key_last5 || ""}
                </div>
              ) : (
                <input
                  name={`extra_json_key::${id}`}
                  defaultValue=""
                  placeholder="ls_live_..."
                  className={`${input} font-mono`}
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
              <p className="text-xs text-neutral-400">
                Sent as <span className="font-mono">Authorization: Bearer</span>.
                For the CRM, use the lead source&apos;s{" "}
                <span className="font-mono">ls_live_…</span> key.
                {cfg?.extra_json_key_set &&
                  editKey &&
                  " Leave blank to keep the current key."}
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <label className={label}>Extra JSON / CRM endpoint</label>
            <input
              name={`extra_json_url::${id}`}
              value={jsonUrl}
              onChange={(e) => setJsonUrl(e.target.value)}
              placeholder="https://example.com/api/ingest/job"
              className={input}
            />
            <p className="text-xs text-neutral-400">
              Also POST this source&apos;s captured job as JSON to this URL.
            </p>
          </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={`exclude_from_global::${id}`}
              defaultChecked={Boolean(cfg?.exclude_from_global)}
            />
            Exclude from global Team dispatch (use only this source&apos;s
            destinations)
          </label>
        </div>
      </div>
      </div>
    </div>
  );
}
