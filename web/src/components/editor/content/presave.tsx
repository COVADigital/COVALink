"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronRight, Disc3, Plus, Search, Trash } from "lucide-react";
import { useContext, useId, useMemo, useState, type ReactNode } from "react";
import { ServiceLogo } from "@/components/profile/service-logo";
import { Switch } from "@/components/ui/switch";
import { isTimeZone, parseReleaseId, serviceKey, serviceName, presaveScreen } from "@/features/blocks/presave";
import { getService, MAX_PRESAVE_SERVICES, PRESAVE_SERVICES } from "@/features/blocks/presave-services";
import { notifyNote } from "@/features/presave-notify/rules";
import { AudienceContext, blockFieldId, type BlockEditorProps } from "../block-editors";
import type { EditableItem, FieldValues, ServiceRow } from "../block-items";
import type { BlockListState, PreSaveTab } from "../use-block-list";
import { LayoutChoice } from "./layout-choice";
import { ReleaseLookupField, type FoundDetails } from "./release-lookup";
import { ThumbnailButton } from "./thumbnail";
import { releaseParts, releaseValue } from "./time-zone";
import { DragHandle, EditorDialog, Field, PILL_INK, PILL_LINE, PILL_QUIET, ROW } from "./ui";

/** The screens of a Music Pre-save block in the editor, and the step that adds one. */

type Media = BlockEditorProps["media"];
type Errors = Record<string, string | undefined>;

/** A lookup's details as the block's values. A date alone leaves the time for the owner to choose. */
function foundValues(found: FoundDetails, values: FieldValues): FieldValues {
  const { date, ...rest } = found;
  const next = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as FieldValues;
  if (date) next.releaseAt = releaseValue(date, releaseParts(values.releaseAt ?? "", values.releaseZone).time, values.releaseZone);
  return next;
}

/** The step between choosing Music Pre-save and having one: a release ID and its autofill card, or neither. */
export function AddPreSaveStep({ media, onContinue }: { media: Media; onContinue: (values: FieldValues) => void }) {
  const [releaseId, setReleaseId] = useState("");
  const [values, setValues] = useState<FieldValues>(() => ({ releaseZone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
  const parsed = parseReleaseId(releaseId);
  const [busy, setBusy] = useState(false);
  const used = Object.keys(values).length > 1;
  return (
    <div className="grid min-h-0 gap-4 overflow-y-auto px-5 py-5">
      <ReleaseLookupField
        id="add-release-id"
        value={releaseId}
        filled={values}
        onChange={setReleaseId}
        onUse={(found) => setValues((v) => ({ ...v, ...foundValues(found, v) }))}
        onCoverStored={() => media?.library.refresh()}
        onBusy={setBusy}
      />
      <button type="button" disabled={busy} className={used ? PILL_INK : PILL_LINE} onClick={() => onContinue({ ...values, ...(parsed.ok ? { releaseId: parsed.id } : {}) })}>
        {used || parsed.ok ? "Continue" : "Continue without an ID"}
      </button>
    </div>
  );
}

/** The block's first tab: its title, the release ID, the way into the pre-save details, and how it shows. */
export function PreSaveDetails({ item, list, errors, media }: { item: EditableItem; list: BlockListState; errors: Errors; media: Media }) {
  const { values } = item;
  const set = (next: FieldValues) => Object.entries(next).forEach(([field, value]) => list.update(item.id, field, value));
  const inCards = list.items.find((i) => i.id === values.collection)?.values.layout;
  const broken = Object.keys(errors).some((f) => errors[f] && presaveScreen(f));
  return (
    <>
      <div className="grid gap-3">
        <Field id={blockFieldId(item.id, "title")} label="Title" limit={100} autoComplete="off" value={values.title ?? ""} error={errors.title} onChange={(e) => list.update(item.id, "title", e.target.value)} onBlur={() => list.touch(item.id, "title")} />
        <div className="grid gap-1">
          <span className="font-medium">Source</span>
          <ReleaseLookupField
            id={blockFieldId(item.id, "releaseId")}
            value={values.releaseId ?? ""}
            error={errors.releaseId}
            filled={values}
            onChange={(v) => list.update(item.id, "releaseId", v)}
            onBlur={() => list.touch(item.id, "releaseId")}
            onUse={(found) => set(foundValues(found, values))}
            onCoverStored={() => media?.library.refresh()}
          />
        </div>
      </div>
      <button
        id={blockFieldId(item.id, "powerup-presave")}
        type="button"
        onClick={() => list.go({ tab: "details", sub: "presave", screen: "details" })}
        className={`${ROW} min-h-28 border border-cl-line px-2`}
      >
        {values.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element -- same-origin uploaded media, already resized
          <img src={values.thumbnail} alt="" className="size-24 shrink-0 rounded-lg object-contain" />
        ) : (
          <span className="grid size-24 shrink-0 place-items-center rounded-lg bg-cl-inset text-cl-ink-2" aria-hidden="true">
            <Disc3 className="size-5" />
          </span>
        )}
        <span className="grid min-w-0 flex-1">
          <span className="text-base font-medium">Pre-save details</span>
          <span className="text-[0.8125rem] text-cl-ink-2">Manage your Pre-save link details</span>
          {broken && <span className="text-xs font-semibold text-cl-danger">Needs attention</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
      </button>
      <LayoutChoice item={item} onChange={(v) => list.update(item.id, "layout", v)} title="Display" note="How you display your content">
        {inCards && inCards !== "list" ? "Its collection decides how this block looks." : values.layout === "featured" && !values.thumbnail ? "Add an album cover for the featured layout to show." : null}
      </LayoutChoice>
    </>
  );
}

const SCREEN_TABS: [PreSaveTab, string][] = [
  ["details", "Details"],
  ["release", "Release info"],
  ["services", "Streaming services"],
];

export function PreSaveScreen({ item, list, errors, media, disabled, screen }: { item: EditableItem; list: BlockListState; errors: Errors; media: Media; disabled: boolean; screen: PreSaveTab }) {
  const bind = (field: string) => ({
    id: blockFieldId(item.id, field),
    value: item.values[field] ?? "",
    error: errors[field],
    onChange: (e: { target: { value: string } }) => list.update(item.id, field, e.target.value),
    onBlur: () => list.touch(item.id, field),
  });
  return (
    <div className="grid gap-4">
      <div role="group" aria-label="Pre-save details" className="flex border-b border-cl-line">
        {SCREEN_TABS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={screen === id}
            onClick={() => list.screen(id)}
            className="-mb-px min-h-11 flex-1 border-b-2 border-transparent px-1 text-sm font-medium text-cl-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset aria-pressed:border-cl-ink aria-pressed:text-cl-ink"
          >
            {name}
            {Object.keys(errors).some((f) => errors[f] && presaveScreen(f) === id) && (
              <span className="block text-xs font-semibold text-cl-danger">Needs attention</span>
            )}
          </button>
        ))}
      </div>
      {screen === "details" && (
        <div className="grid gap-3">
          <Field {...bind("title")} label="Title" limit={100} autoComplete="off" />
          <Field {...bind("artist")} label="Artist" limit={100} autoComplete="off" />
          <div className="flex items-center gap-4 rounded-xl border border-cl-line px-3.5 py-3">
            <div className="grid flex-1 gap-0.5">
              <span className="font-medium">Album cover</span>
              <span className="text-xs text-cl-ink-2">{errors.thumbnail ?? "1000px x 1000px"}</span>
            </div>
            <ThumbnailButton item={item} list={list} media={media} disabled={disabled} large />
          </div>
          <Field {...bind("thankYou")} label="Thank you message" rows={3} limit={200} hint="Shown after a press, before the release." />
          <Field {...bind("releasedTitle")} label="Post-release title" limit={100} autoComplete="off" hint="Optional. Replaces the title once the release is out. It isn't secret: the page holds it before then." />
        </div>
      )}
      {screen === "release" && <ReleaseInfo item={item} list={list} errors={errors} />}
      {screen === "services" && <Services item={item} list={list} errors={errors} />}
    </div>
  );
}

const CONTROL = "h-11 w-full min-w-0 rounded-xl border border-cl-line-strong bg-cl-surface px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-cl-accent aria-invalid:border-cl-danger max-ed-lg:text-base";

function ReleaseInfo({ item, list, errors }: { item: EditableItem; list: BlockListState; errors: Errors }) {
  const zone = isTimeZone(item.values.releaseZone ?? "") ? item.values.releaseZone : "UTC";
  const value = item.values.releaseAt ?? "";
  const { date, time } = releaseParts(value, zone);
  const atId = blockFieldId(item.id, "releaseAt");
  const zoneId = blockFieldId(item.id, "releaseZone");
  const [today] = useState(() => Date.now());
  // Each zone with its offset on the release day, like "GMT (-05:00) America/New_York".
  const zones = useMemo(() => {
    const day = new Date(date ? `${date}T12:00:00Z` : today);
    return [...new Set([zone, "UTC", ...Intl.supportedValuesOf("timeZone")])].map((id) => {
      const offset = new Intl.DateTimeFormat("en-US", { timeZone: id, timeZoneName: "longOffset" }).formatToParts(day).find((p) => p.type === "timeZoneName")?.value.slice(3);
      return [id, `GMT (${offset || "+00:00"}) ${id}`] as const;
    });
  }, [zone, date, today]);
  const set = (nextDate: string, nextTime: string, nextZone = zone) => list.update(item.id, "releaseAt", releaseValue(nextDate, nextTime, nextZone));
  return (
    <div className="grid gap-3">
      <div className="grid gap-0.5">
        <h3 className="text-base font-semibold">Release date</h3>
        <p className="text-sm text-cl-ink-2">We&apos;ll automatically convert this to a music link on the release date.</p>
      </div>
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2.5">
        <label className="grid gap-1 text-xs text-cl-ink-2">
          Date
          <input id={atId} type="date" max="9999-12-31" value={date} onChange={(e) => set(e.target.value, time)} onBlur={() => list.touch(item.id, "releaseAt")} aria-invalid={errors.releaseAt ? true : undefined} aria-describedby={errors.releaseAt ? `${atId}-error` : undefined} className={CONTROL} />
        </label>
        <label className="grid gap-1 text-xs text-cl-ink-2">
          Time
          <input type="time" value={time} onChange={(e) => set(date, e.target.value)} onBlur={() => list.touch(item.id, "releaseAt")} aria-invalid={errors.releaseAt ? true : undefined} className={CONTROL} />
        </label>
      </div>
      {errors.releaseAt && (
        <p id={`${atId}-error`} className="text-xs text-cl-danger">
          {errors.releaseAt}
        </p>
      )}
      <label className="grid gap-1 text-xs text-cl-ink-2">
        Time zone
        <select
          id={zoneId}
          value={zone}
          // The date and time stay as chosen: they are the artist's clock.
          onChange={(e) => {
            list.update(item.id, "releaseZone", e.target.value);
            set(date, time, e.target.value);
          }}
          className={CONTROL}
        >
          {zones.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {errors.releaseZone && <p className="text-xs text-cl-danger">{errors.releaseZone}</p>}
      <GetNotified item={item} list={list} errors={errors} now={today} />
    </div>
  );
}

/** Visitors ask for one email at release: the switch, the address that email must carry, and how many people wait. */
function GetNotified({ item, list, errors, now }: { item: EditableItem; list: BlockListState; errors: Errors; now: number }) {
  const { site, dailyLimit, counts: all } = useContext(AudienceContext).notify;
  const { notify, notifyAddress = "", releaseAt = "", hideAt, collection } = item.values;
  const on = notify === "true";
  const counts = all[item.id];
  const id = blockFieldId(item.id, "notify");
  const note = notifyNote({ notify: on, notifyAddress, releaseAt, hideAt }, counts, { site, dailyLimit, now, parentHideAt: list.items.find((i) => i.id === collection)?.values.hideAt });
  const tally = counts && ([["waiting", counts.waiting], ["sent", counts.sent], ["not sent", counts.failed], ["may have arrived", counts.uncertain]] as const).flatMap(([name, n]) => (n ? [`${n} ${name}`] : []));
  return (
    <div className="grid gap-3 rounded-xl border border-cl-line px-3.5 py-3">
      <div className="flex min-h-11 items-center gap-4">
        <label htmlFor={id} className="grid flex-1 gap-0.5">
          <span className="font-medium">Get Notified</span>
          <span className="text-xs text-cl-ink-2">Visitors can ask for one email when it&apos;s out.</span>
        </label>
        <Switch id={id} checked={on} aria-describedby={`${id}-note`} onCheckedChange={(next) => list.update(item.id, "notify", next ? "true" : "false")} />
      </div>
      {(on || errors.notifyAddress) && (
        <Field
          id={blockFieldId(item.id, "notifyAddress")}
          label="Postal address"
          limit={200}
          autoComplete="off"
          hint="Shown in every release email. A PO box works."
          value={notifyAddress}
          error={errors.notifyAddress}
          onChange={(e) => list.update(item.id, "notifyAddress", e.target.value)}
          onBlur={() => list.touch(item.id, "notifyAddress")}
        />
      )}
      {/* Present from the start, so a change in it is read out. */}
      <p id={`${id}-note`} role="status" className="text-xs text-cl-ink-2 empty:hidden">
        {note}
      </p>
      {tally && tally.length > 0 && (
        <p className="text-xs text-cl-ink-2" data-testid="notify-counts">
          {tally.join(" · ")}
        </p>
      )}
    </div>
  );
}

const ROW_FIELDS = ["url", "releasedUrl", "label", "name", "service"] as const;

function Services({ item, list, errors }: { item: EditableItem; list: BlockListState; errors: Errors }) {
  const { rows, add, move, change, remove } = list.services(item.id);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const dndId = useId();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const keys = rows.map(serviceKey);
  const nameOf = (key: unknown) => {
    const row = rows.find((r) => serviceKey(r) === key);
    return row ? serviceName(row) : "the service";
  };
  const problem = (index: number) => ROW_FIELDS.map((f) => errors[`services.${index}.${f}`]).find(Boolean);
  const open = keys.indexOf(editing ?? "");
  return (
    <div className="grid gap-3">
      <div className="grid gap-0.5">
        <h3 className="text-base font-semibold">Streaming services</h3>
        <p className="text-sm text-cl-ink-2">Reorder or manage your streaming platforms.</p>
      </div>
      {errors.services && <p className="text-xs text-cl-danger">{errors.services}</p>}
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => over && move(keys.indexOf(String(active.id)), keys.indexOf(String(over.id)))}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
            onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} is at position ${keys.indexOf(String(over.id)) + 1} of ${keys.length}.` : undefined),
            onDragEnd: ({ active, over }) => (over ? `${nameOf(active.id)} dropped at position ${keys.indexOf(String(over.id)) + 1}.` : undefined),
            onDragCancel: ({ active }) => `${nameOf(active.id)} was put back.`,
          },
        }}
      >
        <SortableContext items={keys} strategy={verticalListSortingStrategy}>
          <ul className="grid gap-2.5">
            {rows.map((row, index) => (
              <ServiceLine key={keys[index]} id={blockFieldId(item.id, `services.${index}.url`)} row={row} problem={problem(index)} onEdit={() => setEditing(keys[index])} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <button id={blockFieldId(item.id, "add-service")} type="button" className={`${PILL_LINE} w-full`} disabled={rows.length >= MAX_PRESAVE_SERVICES} onClick={() => setAdding(true)}>
        <Plus className="size-4" aria-hidden="true" />
        Add streaming service
      </button>
      {adding && (
        <AddServiceDialog
          used={rows.map((r) => r.service)}
          onClose={() => setAdding(false)}
          onAdd={(service) => {
            setAdding(false);
            setEditing(add(service));
          }}
        />
      )}
      {open >= 0 && (
        <ServiceDialog
          row={rows[open]}
          error={(field) => errors[`services.${open}.${field}`]}
          onTouch={(field) => list.touch(item.id, `services.${open}.${field}`)}
          onChange={(patch) => change(keys[open], patch)}
          onRemove={() => {
            setEditing(null);
            remove(keys[open]);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function ServiceLine({ id, row, problem, onEdit }: { id: string; row: ServiceRow; problem?: string; onEdit: () => void }) {
  const key = serviceKey(row);
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: key });
  const name = serviceName(row);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-dragging={isDragging || undefined}
      data-testid="presave-service"
      className="relative flex items-center gap-1.5 rounded-xl border border-cl-line bg-cl-surface pl-1 data-dragging:z-10 data-dragging:shadow-[0_8px_24px_rgb(0_0_0/0.16)]"
    >
      <DragHandle ref={setActivatorNodeRef} label={name} {...attributes} {...listeners} />
      <button id={id} type="button" onClick={onEdit} className={`${ROW} min-h-13 min-w-0 flex-1`}>
        <ServiceLogo service={row.service} name={name} className="size-8 rounded-lg border border-cl-line text-sm" />
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-base font-medium">{name}</span>
          {problem ? <span className="truncate text-xs text-cl-danger">{problem}</span> : !row.url.trim() && <span className="truncate text-xs text-cl-ink-2">Add a URL to show this service</span>}
        </span>
        <span className={`text-xs font-medium ${row.hidden ? "text-cl-ink-2" : "text-cl-ok"}`}>{row.hidden ? "Hidden" : "Visible"}</span>
        <ChevronRight className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
      </button>
    </li>
  );
}

function AddServiceDialog({ used, onClose, onAdd }: { used: string[]; onClose: () => void; onAdd: (service: string) => void }) {
  const [text, setText] = useState("");
  const query = text.trim().toLowerCase();
  const found = PRESAVE_SERVICES.filter((s) => (s.id === "other" || !used.includes(s.id)) && s.name.toLowerCase().includes(query));
  return (
    <EditorDialog open onClose={onClose} title="Add streaming service" divider>
      <div className="grid min-h-0 gap-3 overflow-y-auto px-4 py-4">
        <div className="relative">
          <Search className="absolute top-1/2 left-4 size-4.5 -translate-y-1/2 text-cl-ink-2" aria-hidden="true" />
          <input type="text" value={text} autoFocus aria-label="Search platforms" placeholder="Search platforms" onChange={(e) => setText(e.target.value)} className="h-11 w-full rounded-full bg-cl-inset pr-4 pl-11 text-base outline-none focus-visible:ring-2 focus-visible:ring-cl-accent" />
        </div>
        <ul className="grid">
          {found.map((s) => (
            <li key={s.id}>
              <button type="button" className={`${ROW} min-h-13`} onClick={() => onAdd(s.id)}>
                <ServiceLogo service={s.id} name={s.name} className="size-8 rounded-lg border border-cl-line text-sm" />
                <span className="text-base">{s.name}</span>
              </button>
            </li>
          ))}
        </ul>
        {!found.length && (
          <p role="status" className="py-4 text-cl-ink-2">
            No platform matches. Add it as Other.
          </p>
        )}
      </div>
    </EditorDialog>
  );
}

function ServiceDialog({ row, error, onTouch, onChange, onRemove, onClose }: { row: ServiceRow; error: (field: string) => string | undefined; onTouch: (field: string) => void; onChange: (patch: Partial<ServiceRow>) => void; onRemove: () => void; onClose: () => void }) {
  const id = useId();
  const name = serviceName(row);
  const bind = (field: "url" | "releasedUrl" | "name"): { id: string; value: string; error?: string; onBlur: () => void; onChange: (e: { target: { value: string } }) => void; autoComplete: string } => ({
    id: `${id}-${field}`,
    value: row[field] ?? "",
    error: error(field),
    onBlur: () => onTouch(field),
    onChange: (e) => onChange({ [field]: e.target.value }),
    autoComplete: "off",
  });
  const line = (content: ReactNode) => <div className="flex items-center gap-3">{content}</div>;
  return (
    <EditorDialog open onClose={onClose} title={name} left divider>
      <div className="grid min-h-0 gap-3 overflow-y-auto px-5 py-4">
        {line(
          <>
            <ServiceLogo service={row.service} name={name} className="size-11 rounded-xl border border-cl-line text-base" />
            <label htmlFor={`${id}-visible`} className="flex-1 text-base font-medium">
              Visible
            </label>
            <Switch id={`${id}-visible`} checked={!row.hidden} disabled={!row.url.trim()} onCheckedChange={(on) => onChange({ hidden: on ? undefined : true })} />
          </>,
        )}
        {row.service === "other" && <Field {...bind("name")} label="Service name" limit={40} />}
        <Field {...bind("url")} label="Custom URL" type="url" inputMode="url" hint={row.url.trim() ? undefined : "Add a URL to show this service"} />
        <Field {...bind("releasedUrl")} label="URL after release (optional)" type="url" inputMode="url" hint="Empty keeps the same address." />
        <label className="grid gap-1 text-xs text-cl-ink-2">
          Button label
          <select value={row.label} onChange={(e) => onChange({ label: e.target.value })} className={CONTROL}>
            {getService(row.service)?.labels.map((label) => (
              <option key={label}>{label}</option>
            ))}
          </select>
        </label>
        {error("label") && <p className="text-xs text-cl-danger">{error("label")}</p>}
        <div className="flex gap-2">
          <button type="button" className={`${PILL_QUIET}`} onClick={onRemove}>
            <Trash className="size-4" aria-hidden="true" />
            Remove
          </button>
          <button type="button" className={`${PILL_INK} flex-1`} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </EditorDialog>
  );
}
