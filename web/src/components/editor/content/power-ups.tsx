"use client";

import { Ban, CalendarClock, ChevronDown, ChevronRight, GitFork, Lock, Megaphone, Pencil, Plus, Search, Sparkles, Trash, type LucideIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import {
  linkRuleSchema,
  titleRuleSchema,
  hideRuleSchema,
  LOCK_AGES,
  MAX_LINK_RULES,
  RULE_VALUES,
  ruleValues,
  type LinkLock,
  type RuleKind,
} from "@/features/blocks/link-options";
import { blockFieldId, SubscribeNotes } from "../block-editors";
import { powerUpsFor, type EditableItem, type RuleInput } from "../block-items";
import type { BlockListState, PowerUp } from "../use-block-list";
import { CARD_CHOICE, EditorDialog, Field, IconCircle, PILL_INK, PILL_QUIET, ROW } from "./ui";
import { fromZoned, toZoned } from "./time-zone";
import { COUNTRIES, NO_COUNTRY, visitorLabel } from "./view-as";

export interface PowerUpProps {
  item: EditableItem;
  list: BlockListState;
  errors: Record<string, string | undefined>;
  /** Whether the server is told visitors' countries. */
  countryKnown: boolean;
  /** Whether the business card offers contact details, which a locked contact card doesn't stop. */
  cardSaves?: boolean;
}

const note = "text-sm text-cl-ink-2";

/** What the power-up screens call each block. */
const NOUNS: Record<EditableItem["type"], string> = {
  link: "link",
  presave: "pre-save",
  heading: "heading",
  text: "text",
  divider: "divider",
  spacer: "spacer",
  image: "picture",
  social: "icons",
  video: "video",
  music: "song",
  email: "button",
  phone: "button",
  contact: "contact card",
  subscribe: "form",
  message: "button",
  collection: "collection",
  product: "product",
};
export const nounOf = (item: EditableItem) => NOUNS[item.type];

/** When a link shows, in the words of the list ("From 4 Jan, 14:00"), or null without a schedule. */
export function scheduleText({ showAt, hideAt }: Record<string, string>): string | null {
  const day = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const parts = [showAt && `from ${day(showAt)}`, hideAt && `until ${day(hideAt)}`].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

const LOCK_NAMES: Record<LinkLock, string> = { code: "Code", password: "Password", birthdate: "Date of birth", sensitive: "Sensitive content", email: "Email and name" };

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const POWER_UPS: { id: PowerUp; title: string; Icon: LucideIcon; state: (item: EditableItem) => string | null }[] = [
  { id: "schedule", title: "Schedule", Icon: CalendarClock, state: (i) => scheduleText(i.values) },
  { id: "animate", title: "Animate", Icon: Sparkles, state: (i) => (i.values.animation && i.values.animation !== "none" ? capital(i.values.animation) : null) },
  { id: "prioritize", title: "Prioritize", Icon: Megaphone, state: (i) => (i.values.priority === "redirect" ? "Redirecting" : i.values.priority === "expand" ? "Open on arrival" : null) },
  { id: "rules", title: "Rules", Icon: GitFork, state: (i) => (i.rules?.length ? `${i.rules.length} ${i.rules.length === 1 ? "rule" : "rules"}` : null) },
  { id: "lock", title: "Lock", Icon: Lock, state: (i) => LOCK_NAMES[i.values.lock as LinkLock] ?? null },
];

/** The power-ups this block can use now: its type and variant decide. */
export function powerUpsOfItem(item: EditableItem) {
  const can = powerUpsFor(item);
  const offered: Record<PowerUp, boolean> = { schedule: true, animate: can.animations.length > 0, prioritize: can.priority !== null, rules: true, lock: can.lock };
  return POWER_UPS.filter((p) => offered[p.id]);
}

export function PowerUpList({ item, list }: Pick<PowerUpProps, "item" | "list">) {
  return (
    <ul className="grid">
      {powerUpsOfItem(item).map(({ id, title, Icon, state }) => {
        const on = state(item);
        return (
          <li key={id}>
            <button id={blockFieldId(item.id, `powerup-${id}`)} type="button" onClick={() => list.go({ tab: "powerups", sub: id })} className={`${ROW} min-h-16.25 px-1`}>
              <Icon className="size-4.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 text-base font-medium">{title}</span>
              {on && <span className="max-w-40 truncate rounded-full bg-cl-ok-wash px-2.5 py-1 text-xs font-medium text-cl-ok">{on}</span>}
              <ChevronRight className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const CONTROL = "h-10 min-w-0 rounded-xl border border-cl-line-strong bg-cl-surface px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-cl-accent max-ed-lg:h-11";

export function Schedule({ item, list, errors }: PowerUpProps) {
  const inputs = useRef<Partial<Record<string, HTMLInputElement | null>>>({});
  // A date without its time (or the other way round) has no value, so the browser is the only one that knows.
  const half = (field: "showAt" | "hideAt", input: HTMLInputElement) => list.halfDate(item.id, field, input.validity.badInput);
  const halfFilled = (["showAt", "hideAt"] as const).some((field) => list.isHalfDate(item.id, field));
  const { showAt = "", hideAt = "" } = item.values;
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const zoneId = blockFieldId(item.id, "zone");
  return (
    <div className="grid gap-3">
      <p className={note}>Publish to apply. Empty means no limit.</p>
      {(["showAt", "hideAt"] as const).map((field) => {
        const id = blockFieldId(item.id, field);
        return (
          <div key={field} className="grid gap-1.5 ed-md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] ed-md:items-center">
            <label htmlFor={id} className="font-medium">
              {field === "showAt" ? "Show" : "Hide"} {nounOf(item)} on
            </label>
            <input
              id={id}
              type="datetime-local"
              max="9999-12-31T23:59"
              value={toZoned(field === "showAt" ? showAt : hideAt, zone)}
              ref={(el) => {
                inputs.current[field] = el;
              }}
              onChange={(e) => {
                list.update(item.id, field, fromZoned(e.target.value, zone));
                half(field, e.target);
              }}
              onKeyUp={(e) => half(field, e.currentTarget)}
              onBlur={(e) => {
                half(field, e.target);
                list.touch(item.id, field);
              }}
              aria-invalid={errors[field] ? true : undefined}
              aria-describedby={errors[field] ? `${id}-error` : undefined}
              className={`${CONTROL} aria-invalid:border-cl-danger`}
            />
            {errors[field] && (
              <p id={`${id}-error`} className="text-xs text-cl-danger ed-md:col-start-2">
                {errors[field]}
              </p>
            )}
          </div>
        );
      })}
      <div className="grid gap-1.5 ed-md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] ed-md:items-center">
        <label htmlFor={zoneId} className="font-medium">
          Time zone
        </label>
        <select id={zoneId} value={zone} onChange={(e) => setZone(e.target.value)} className={CONTROL}>
          {[...new Set([zone, ...Intl.supportedValuesOf("timeZone")])].map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className={`${PILL_QUIET} justify-self-start`}
        disabled={!showAt && !hideAt && !halfFilled}
        onClick={() => {
          for (const field of ["showAt", "hideAt"] as const) {
            list.update(item.id, field, "");
            // What was typed of a half-filled one goes too.
            const input = inputs.current[field];
            if (input) input.value = "";
            list.halfDate(item.id, field, false);
          }
        }}
      >
        Clear schedule
      </button>
    </div>
  );
}

export function Animate({ item, list }: PowerUpProps) {
  return (
    <fieldset className="grid">
      <legend className={`${note} mb-3.5`}>One item at a time.</legend>
      <div className="grid grid-cols-3 gap-2.5 ed-md:grid-cols-5">
        {[...powerUpsFor(item).animations, "none"].map((effect) => (
          <label key={effect} className={`${CARD_CHOICE} grid aspect-square content-center justify-items-center gap-3 text-xs font-medium`}>
            <input
              type="radio"
              name={`animation-${item.id}`}
              value={effect}
              checked={(item.values.animation || "none") === effect}
              onChange={() => list.updateOnly(item.id, "animation", effect)}
              className="sr-only"
            />
            <span
              // A block: an inline box can't be moved or scaled.
              className={effect === "none" ? "" : "pp-motion-link inline-block"}
              data-motion={effect === "none" ? undefined : effect}
              // Plays again each time the effect is chosen.
              key={String(item.values.animation === effect)}
            >
              {effect === "none" ? <Ban className="my-0.5 size-6 text-cl-ink-2" aria-hidden="true" /> : <span className="pp-btn block h-7 min-h-0! w-11 rounded-lg! bg-cl-line-strong! p-0! shadow-none!" aria-hidden="true" />}
            </span>
            {capital(effect)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Prioritize({ item, list, errors }: PowerUpProps) {
  // A link redirects. The others have no single address, so their pop-up opens instead.
  const first = powerUpsFor(item).priority === "redirect" ? "redirect" : "expand";
  const options = [
    first === "redirect"
      ? ["redirect", "Redirect", "Everyone who opens your page goes straight to this link instead. Visitors a rule hides it from still see your page."]
      : ["expand", "Open on arrival", ""],
    ["none", first === "redirect" ? "Don't prioritize this link" : "Don't prioritize", ""],
  ];
  return (
    <fieldset className="grid gap-2.5">
      <legend className={`${note} mb-3.5`}>One item at a time.</legend>
      {options.map(([value, title, text]) => (
        <label key={value} className={`${CARD_CHOICE} flex min-h-10 items-center gap-3 px-4 py-2.5 max-ed-lg:min-h-11`}>
          <input
            id={value === first ? blockFieldId(item.id, "priority") : undefined}
            type="radio"
            name={`priority-${item.id}`}
            checked={(item.values.priority || "none") === value}
            onChange={() => list.updateOnly(item.id, "priority", value)}
            className="size-4.5 shrink-0 accent-cl-ink outline-none"
          />
          <span className="grid gap-0.5">
            <span className="font-medium">{title}</span>
            {text && <span className="text-xs text-cl-ink-2">{text}</span>}
          </span>
        </label>
      ))}
      {errors.priority && <p className="text-xs text-cl-danger">{errors.priority}</p>}
    </fieldset>
  );
}

const SHARE_IT = "Share it yourself. It isn't sent to anyone.";
const LOCKS: { id: LinkLock; text: string }[] = [
  { id: "code", text: SHARE_IT },
  { id: "password", text: SHARE_IT },
  { id: "birthdate", text: "Not checked against anything, and not stored." },
  { id: "sensitive", text: "Visitors confirm that it may contain content that isn't suitable for everyone." },
  { id: "email", text: "Visitors confirm their email address, then join your Audience list." },
];

/** What a lock on this kind of block leaves open. */
const LOCK_LIMITS: Partial<Record<EditableItem["type"], string>> = {
  image: "Hidden until unlocked, but its direct address still opens it.",
  video: "Hidden until unlocked, but still public on the provider.",
  music: "Hidden until unlocked, but still public on the provider.",
};

export function LockLink({ item, list, errors, cardSaves }: PowerUpProps) {
  const { lock = "none", lockSecret = "", lockAge = "", lockNote = "", lockName = "" } = item.values;
  const choose = (next: string) => {
    list.update(item.id, "lock", next);
    // What another kind of lock asked for doesn't stay behind.
    list.update(item.id, "lockSecret", "");
    list.update(item.id, "lockAge", "");
    list.update(item.id, "lockName", "");
    if (next === "none") list.update(item.id, "lockNote", "");
  };
  const ageId = blockFieldId(item.id, "lockAge");
  // A lock can be looked at before it is turned on.
  const [shown, setShown] = useState<string>(lock);
  return (
    <fieldset className="grid gap-3">
      <legend className={`${note} mb-3.5`}>{LOCK_LIMITS[item.type] ?? "Not on your page until unlocked."}</legend>
      {item.type === "contact" && lock !== "none" && cardSaves && <p className={note}>Your business card still offers contact details.</p>}
      {LOCKS.map(({ id, text }) => {
        const on = lock === id;
        const expanded = shown === id;
        const bodyId = `${blockFieldId(item.id, "lock")}-${id}`;
        return (
          <div key={id} className={`rounded-2xl border ${on ? "border-cl-ink shadow-[inset_0_0_0_1px_var(--cl-ink)]" : "border-cl-line"}`}>
            <div className="flex items-center pr-2">
            <label className="flex min-h-11.25 flex-1 cursor-pointer items-center gap-3 pl-3.5 font-medium">
              <input
                type="checkbox"
                checked={on}
                onChange={() => {
                  choose(on ? "none" : id);
                  setShown(on ? "" : id);
                }}
                className="size-4 accent-cl-ink outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2"
              />
              {LOCK_NAMES[id]}
            </label>
            <IconCircle Icon={ChevronDown} quiet label={`About the ${LOCK_NAMES[id].toLowerCase()} lock`} aria-expanded={expanded} aria-controls={expanded ? bodyId : undefined} onClick={() => setShown(expanded ? "" : id)} className={expanded ? "*:rotate-180" : ""} />
            </div>
            {expanded && (
              <fieldset id={bodyId} disabled={!on} className="grid min-w-0 gap-3.5 px-3.5 pb-3.5">
                <legend className="sr-only">{LOCK_NAMES[id]}</legend>
                <p className="text-xs text-cl-ink-2">{text}</p>
                {id === "email" && (
                  <>
                    <SubscribeNotes />
                    <div className="grid gap-1.5">
                      <label htmlFor={blockFieldId(item.id, "lockName")} className="font-medium">
                        Name
                      </label>
                      <select id={blockFieldId(item.id, "lockName")} value={on ? lockName : ""} onChange={(e) => list.update(item.id, "lockName", e.target.value)} className={CONTROL}>
                        <option value="">Required</option>
                        <option value="optional">Optional</option>
                        <option value="off">Don&apos;t ask</option>
                      </select>
                    </div>
                  </>
                )}
                {(id === "code" || id === "password") && (
                  <Field
                    id={blockFieldId(item.id, "lockSecret")}
                    label={LOCK_NAMES[id]}
                    inputMode={id === "code" ? "numeric" : undefined}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={id === "code" ? 8 : 64}
                    value={on ? lockSecret : ""}
                    error={errors.lockSecret}
                    hint={`${id === "code" ? "6 to 8 digits" : "At least 8 characters"}. Don't use a password you have elsewhere.`}
                    onChange={(e) => list.update(item.id, "lockSecret", e.target.value)}
                    onBlur={() => list.touch(item.id, "lockSecret")}
                  />
                )}
                {id === "birthdate" && (
                  <div className="grid gap-1.5">
                    <label htmlFor={ageId} className="font-medium">
                      Minimum age
                    </label>
                    <select
                      id={ageId}
                      value={lockAge}
                      onChange={(e) => list.update(item.id, "lockAge", e.target.value)}
                      onBlur={() => list.touch(item.id, "lockAge")}
                      aria-invalid={errors.lockAge ? true : undefined}
                      aria-describedby={errors.lockAge ? `${ageId}-error` : undefined}
                      className={CONTROL}
                    >
                      <option value="">Select an age</option>
                      {LOCK_AGES.map((a) => (
                        <option key={a} value={a}>
                          {a} or older
                        </option>
                      ))}
                    </select>
                    {errors.lockAge && (
                      <p id={`${ageId}-error`} className="text-xs text-cl-danger">
                        {errors.lockAge}
                      </p>
                    )}
                  </div>
                )}
                <Field
                  id={blockFieldId(item.id, "lockNote")}
                  label="Message before unlocking (optional)"
                  rows={3}
                  limit={200}
                  value={on ? lockNote : ""}
                  error={errors.lockNote}
                  onChange={(e) => list.update(item.id, "lockNote", e.target.value)}
                  onBlur={() => list.touch(item.id, "lockNote")}
                />
              </fieldset>
            )}
          </div>
        );
      })}
      {errors.lock && <p className="text-xs text-cl-danger">{errors.lock}</p>}
    </fieldset>
  );
}

const ON_LABELS: Record<string, { label: string; text: string }> = {
  country: { label: "Location", text: "The country they are in" },
  platform: { label: "Comes from", text: "The site or app they come from" },
  device: { label: "Device", text: "The kind of device they use" },
  language: { label: "Language", text: "The language of their browser" },
};
const NEW_RULE: RuleInput = { on: "platform", op: "is", values: "", then: "hide", title: "", url: "" };

const ruleText = (r: RuleInput) =>
  `${ON_LABELS[r.on]?.label ?? r.on} ${r.op === "is" ? "is" : "is not"} ${ruleValues(r.values)
    .map((v) => visitorLabel(r.on as "platform", v))
    .join(", ")}`;
const actionText = (r: RuleInput, noun: string) => (r.then === "hide" ? `Hide the ${noun}` : `Change the ${[r.title && "title", r.url && "address"].filter(Boolean).join(" and ")}`);
const RULE_SCHEMAS = { address: linkRuleSchema, title: titleRuleSchema, hide: hideRuleSchema };

export function Rules({ item, list, errors, countryKnown }: PowerUpProps) {
  const rules = item.rules ?? [];
  // The rule being written: its place in the list, or the end for a new one.
  const [editing, setEditing] = useState<number | null>(null);
  const problem = Object.entries(errors).find(([k, v]) => k.startsWith("rules") && v)?.[1];
  const can = powerUpsFor(item);
  return (
    <div className="grid gap-4" id={blockFieldId(item.id, "rules")}>
      <p className={note}>
        Rules don&apos;t keep anything private.{can.lock && " Use a lock."}
        {rules.length > 1 && " First match wins."}
      </p>
      {rules.length > 0 && (
        <ol className="grid gap-2.5" aria-label="Rules, in the order they are tried">
          {rules.map((rule, index) => (
            <li key={index} className="flex items-center gap-2 rounded-2xl bg-cl-inset py-2.5 pr-2.5 pl-4">
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{ruleText(rule)}</span>
                <span className="text-xs text-cl-ink-2">{actionText(rule, nounOf(item))}</span>
              </span>
              <IconCircle Icon={Pencil} quiet label={`Edit rule ${index + 1}`} onClick={() => setEditing(index)} className="hover:bg-cl-line!" />
              <IconCircle
                Icon={Trash}
                quiet
                label={`Delete rule ${index + 1}`}
                className="hover:bg-cl-line!"
                onClick={() =>
                  list.setRules(
                    item.id,
                    rules.filter((_, i) => i !== index),
                    `Deleted rule ${index + 1}.`,
                    blockFieldId(item.id, "add-rule"),
                  )
                }
              />
            </li>
          ))}
        </ol>
      )}
      {!countryKnown && rules.some((r) => r.on === "country") && (
        <p className="rounded-xl bg-cl-inset p-3 text-xs text-cl-ink-2">This server isn&apos;t told visitors&apos; countries now, so a Location rule with “is” fits nobody, and one with “is not” fits everyone.</p>
      )}
      {problem && <p className="text-xs text-cl-danger">{problem}</p>}
      <button id={blockFieldId(item.id, "add-rule")} type="button" className={PILL_INK} disabled={rules.length >= MAX_LINK_RULES} onClick={() => setEditing(rules.length)}>
        <Plus aria-hidden="true" />
        Add a rule
      </button>
      {rules.length >= MAX_LINK_RULES && <p className="text-xs text-cl-ink-2">A {nounOf(item)} can have {MAX_LINK_RULES} rules.</p>}
      {editing !== null && (
        <RuleDialog
          kind={can.rules}
          noun={nounOf(item)}
          initial={rules[editing] ?? NEW_RULE}
          isNew={editing >= rules.length}
          countryKnown={countryKnown}
          onClose={() => setEditing(null)}
          onApply={(rule) => {
            list.setRules(item.id, editing >= rules.length ? [...rules, rule] : rules.map((r, i) => (i === editing ? rule : r)), editing >= rules.length ? "Rule added." : "Rule changed.");
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

const pillSelect = "min-h-9 max-w-full rounded-full border border-cl-line-strong bg-cl-surface px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-cl-accent max-ed-lg:min-h-11";

function RuleDialog({ kind, noun, initial, isNew, countryKnown, onClose, onApply }: { kind: RuleKind; noun: string; initial: RuleInput; isNew: boolean; countryKnown: boolean; onClose: () => void; onApply: (rule: RuleInput) => void }) {
  const [rule, setRule] = useState(initial);
  const [tried, setTried] = useState(false);
  const [search, setSearch] = useState("");
  const set = (change: Partial<RuleInput>) => setRule((r) => ({ ...r, ...change }));
  const chosen = ruleValues(rule.values);
  const result = RULE_SCHEMAS[kind].safeParse(rule);
  const error = (field: string) => (tried && !result.success ? result.error.issues.find((i) => i.path[0] === field)?.message : undefined);
  const on = rule.on as keyof typeof RULE_VALUES;
  const wanted = search.trim().toLowerCase();
  const offered = on === "country" ? COUNTRIES.filter((c) => c.name.toLowerCase().includes(wanted) || c.code.toLowerCase() === wanted).map((c) => c.code) : RULE_VALUES[on];
  return (
    <EditorDialog open onClose={onClose} left title={`${isNew ? "Add" : "Edit"} ${noun} rule`} width="max-w-95">
      <form
        className="grid gap-4 overflow-y-auto px-5 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setTried(true);
          if (result.success) onApply(result.data);
        }}
      >
        <div className="grid gap-3 rounded-2xl bg-cl-inset p-3.5">
          <RuleLine name="If">
            <select aria-label="What to look at" value={rule.on} aria-describedby={countryKnown ? undefined : "rule-no-country"} onChange={(e) => set({ on: e.target.value, values: "" })} className={pillSelect}>
              {Object.entries(ON_LABELS).map(([id, { label }]) => (
                <option key={id} value={id} disabled={id === "country" && !countryKnown}>
                  {label}
                </option>
              ))}
            </select>
            <select aria-label="Match" value={rule.op} onChange={(e) => set({ op: e.target.value })} className={pillSelect}>
              <option value="is">is</option>
              <option value="is_not">is not</option>
            </select>
          </RuleLine>
          {!countryKnown && (
            <p id="rule-no-country" className="text-xs text-cl-ink-2">
              {NO_COUNTRY}
            </p>
          )}
          <fieldset className="grid min-w-0 gap-1.5">
            <legend className="mb-1.5 text-xs text-cl-ink-2">{ON_LABELS[rule.on]?.text}. Choose one or more.</legend>
            {on === "country" && (
              <div className="relative mb-1">
                <Search className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-cl-ink-2" aria-hidden="true" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  // Enter would apply the rule, not search.
                  onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                  placeholder="Search countries"
                  aria-label="Search countries"
                  autoComplete="off"
                  className="h-9 w-full rounded-full border border-cl-line-strong bg-cl-surface pr-3 pl-10 text-sm outline-none placeholder:text-cl-ink-2 focus-visible:ring-2 focus-visible:ring-cl-accent max-ed-lg:h-11 max-ed-lg:text-base"
                />
              </div>
            )}
            <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto p-0.5">
              {offered.map((v) => (
                <label
                  key={v}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-cl-line-strong bg-cl-surface px-3 has-checked:border-cl-ink has-checked:bg-cl-ink has-checked:text-cl-surface has-focus-visible:ring-2 has-focus-visible:ring-cl-accent max-ed-lg:min-h-11"
                >
                  <input
                    type="checkbox"
                    checked={chosen.includes(v)}
                    onChange={(e) => set({ values: (e.target.checked ? [...chosen, v] : chosen.filter((c) => c !== v)).join(",") })}
                    className="size-3.5 accent-cl-surface outline-none"
                  />
                  {visitorLabel(on, v)}
                </label>
              ))}
            </div>
            {on === "country" && (
              <>
                <p role="status" className="text-xs text-cl-ink-2">
                  {offered.length === 0 && `No country matches “${search.trim()}”. `}
                  {chosen.length > 0 && `Chosen: ${chosen.map((v) => visitorLabel("country", v)).join(", ")}.`}
                </p>
                <p className="text-xs text-cl-ink-2">When a visitor&apos;s country isn&apos;t known, “is” doesn&apos;t fit and “is not” does.</p>
              </>
            )}
            {error("values") && <p className="text-xs text-cl-danger">{error("values")}</p>}
          </fieldset>
          <div className="border-t border-cl-line pt-3">
            <RuleLine name="Then">
              <select aria-label="What happens" value={rule.then} onChange={(e) => set({ then: e.target.value })} className={pillSelect}>
                <option value="hide">Hide {noun}</option>
                {kind !== "hide" && <option value="change">Change {noun} details</option>}
              </select>
            </RuleLine>
          </div>
          {rule.then === "change" && (
            <>
              <Field id="rule-title" label="Other title" value={rule.title} error={error("title")} hint={kind === "address" ? "Leave empty to keep the title." : undefined} onChange={(e) => set({ title: e.target.value })} />
              {kind === "address" && <Field id="rule-url" label="Other web address" inputMode="url" value={rule.url} error={error("url")} hint="Leave empty to keep the address." onChange={(e) => set({ url: e.target.value })} />}
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={PILL_QUIET} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={PILL_INK}>
            Apply
          </button>
        </div>
      </form>
    </EditorDialog>
  );
}

function RuleLine({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 font-medium">{name}</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** The footer card at the end of the list: whether the page says it was made with COVALink. */
export function FooterCard({ on, onChange, disabled }: { on: boolean; onChange: (on: boolean) => void; disabled: boolean }) {
  return (
    <div className="flex min-h-22.5 items-center gap-4 rounded-3xl border border-cl-line bg-cl-surface px-5">
      <label htmlFor="content-branding" className="grid flex-1 gap-0.5">
        <span className="font-medium">COVALink footer</span>
        <span className="text-xs text-cl-ink-2">A small “Made with COVALink” line under your links</span>
      </label>
      <span className="h-9 border-l border-cl-line" aria-hidden="true" />
      <Switch id="content-branding" checked={on} disabled={disabled} onCheckedChange={onChange} className="data-[size=default]:h-6 data-[size=default]:w-11 *:data-[slot=switch-thumb]:size-5!" />
    </div>
  );
}
