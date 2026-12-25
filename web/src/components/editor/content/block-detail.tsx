"use client";

import { Archive, ArchiveRestore, ChartNoAxesColumn, ChevronRight, Copy, Eye, EyeOff, MoreHorizontal, PanelsTopLeft, Share, Zap, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BLOCK_DEFINITIONS } from "@/features/blocks/definitions";
import { parseEmbed, type EmbedInfo } from "@/features/blocks/embeds";
import { MAX_BLOCKS } from "@/features/blocks/input";
import { parseLinkUrl } from "@/lib/validation/url";
import { BLOCK_EDITORS, blockFieldId, type BlockEditorProps } from "../block-editors";
import { collectionOf, inLinks, itemLabel, playerOptions, powerUpsFor, type EditableItem } from "../block-items";
import { serviceKey, serviceName } from "@/features/blocks/presave";
import { getSocialPlatform } from "@/features/blocks/social-platforms";
import { LayoutChoice } from "./layout-choice";
import { PreSaveDetails, PreSaveScreen } from "./presave";
import { ctrlId, type BlockListState, type LinkTab, type OpenBlock, type PowerUp } from "../use-block-list";
import { MoveMenu } from "./move-menu";
import { Animate, LockLink, nounOf, POWER_UPS, PowerUpList, Prioritize, Rules, Schedule, type PowerUpProps } from "./power-ups";
import { ShareLink } from "./share";
import { ThumbnailButton } from "./thumbnail";
import { countOf, type PanelProfile } from "./types";
import { Field, IconCircle, PanelHeader, PILL_LINE } from "./ui";

const TABS: [LinkTab, string, LucideIcon][] = [
  ["details", "Details", PanelsTopLeft],
  ["powerups", "Power-ups", Zap],
  ["insights", "Insights", ChartNoAxesColumn],
];
const SCREENS = { schedule: Schedule, animate: Animate, prioritize: Prioritize, rules: Rules, lock: LockLink };

/** One block's settings, in place of the list: its details, its power-ups and, for one that can be pressed, its counts. A collection has only power-ups. */
export function BlockDetail({
  item,
  open,
  list,
  disabled,
  media,
  profile,
  onBack,
}: {
  item: EditableItem;
  open: OpenBlock;
  list: BlockListState;
  disabled: boolean;
  media: BlockEditorProps["media"];
  profile: PanelProfile;
  onBack: () => void;
}) {
  const [sharing, setSharing] = useState(false);
  const label = itemLabel(item);
  const { message, fields } = list.errorsFor(item);
  const sub = POWER_UPS.find((p) => p.id === open.sub);
  const props: PowerUpProps = { item, list, errors: fields, countryKnown: profile.countryKnown };
  const typeLabel = BLOCK_DEFINITIONS[item.type].label;
  const product = item.type === "product";
  const collection = item.type === "collection";
  const shareable = item.type === "link" || item.type === "presave" || product;
  const presaveScreen = item.type === "presave" && open.sub === "presave";
  const counted = powerUpsFor(item).insights;
  // A collection has no tabs: its details are edited in the list.
  const tabs = collection ? [] : TABS.filter(([id]) => id !== "insights" || counted);
  const tab = collection ? "powerups" : open.tab === "insights" && !counted ? "details" : open.tab;
  const tabbed = tabs.length > 0 && !sub && !presaveScreen;
  return (
    <section aria-label={`${typeLabel} settings`} data-testid="block-detail" className="grid min-w-0 grid-cols-1 gap-2.5 pb-8 ed-lg:pr-1 ed-lg:pl-3.5">
      {presaveScreen ? (
        <PanelHeader
          title={
            <>
              Pre-save
              <ChevronRight className="mx-2.5 inline size-3.5 text-cl-ink-2" aria-hidden="true" />
              Details
            </>
          }
          back={{ id: ctrlId(item.id, "back"), label: "Back to the block", onClick: () => list.go({ tab: "details" }) }}
        />
      ) : sub ? (
        <PanelHeader
          title={
            <>
              {label}
              <ChevronRight className="mx-2.5 inline size-3.5 text-cl-ink-2" aria-hidden="true" />
              {sub.title}
            </>
          }
          back={{ id: ctrlId(item.id, "back"), label: "Back to power-ups", onClick: () => list.go({ tab: "powerups" }) }}
        />
      ) : (
        <PanelHeader title={label} back={{ id: ctrlId(item.id, "back"), label: item.archived ? "Back to the archive" : "Back to your content", onClick: onBack }}>
          {item.archived ? (
            <IconCircle Icon={ArchiveRestore} label={`Restore “${label}”`} disabled={disabled} onClick={() => list.restore([item.id])} />
          ) : (
            <>
              <IconCircle
                Icon={item.visible ? Eye : EyeOff}
                role="switch"
                aria-checked={item.visible}
                label={`Show “${label}” on page`}
                disabled={disabled}
                onClick={() => list.setVisible([item.id], !item.visible)}
              />
              {shareable && <IconCircle Icon={Share} label={`Share “${label}”`} onClick={() => setSharing(true)} />}
              {!collection && <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconCircle Icon={MoreHorizontal} label={`More actions for “${label}”`} disabled={disabled} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  <MoveMenu item={item} list={list} shop={product && !inLinks(item)} />
                  {!product && (
                    <DropdownMenuItem className="min-h-11 ed-lg:min-h-9" disabled={list.items.length >= MAX_BLOCKS} onSelect={() => list.duplicate(item.id)}>
                      <Copy aria-hidden="true" />
                      Duplicate
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem className="min-h-11 ed-lg:min-h-9" onSelect={() => list.archive([item.id])}>
                    <Archive aria-hidden="true" />
                    Archive
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>}
            </>
          )}
        </PanelHeader>
      )}
      {message && (
        <p className="text-sm text-cl-danger" data-testid="block-error">
          {message}
        </p>
      )}
      {tabbed && (
        <div role="group" aria-label={`${typeLabel} settings`} className={`grid rounded-full bg-cl-inset p-0.5 ${tabs.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
          {tabs.map(([id, name, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => list.tab(id)}
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-full text-sm font-medium text-cl-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent aria-pressed:bg-cl-surface aria-pressed:text-cl-ink aria-pressed:shadow-[0_0_0_1px_var(--cl-line-strong)] max-ed-lg:min-h-11"
            >
              <Icon className="size-3.75" aria-hidden="true" />
              {name}
            </button>
          ))}
        </div>
      )}
      <fieldset disabled={disabled} className={`grid min-w-0 grid-cols-1 gap-4 ${tabbed ? "mt-3.5" : ""}`}>
        <legend className="sr-only">{typeLabel} settings</legend>
        {presaveScreen ? (
          <PreSaveScreen item={item} list={list} errors={fields} media={media} disabled={disabled} screen={open.screen ?? "details"} />
        ) : sub ? (
          <PowerUpScreen id={sub.id} {...props} />
        ) : tab === "powerups" ? (
          <PowerUpList item={item} list={list} />
        ) : tab === "insights" ? (
          <Insights item={item} profile={profile} />
        ) : item.type === "presave" ? (
          <PreSaveDetails item={item} list={list} errors={fields} media={media} />
        ) : item.type === "link" ? (
          <LinkDetails {...props} media={media} disabled={disabled} />
        ) : (
          <OtherDetails item={item} list={list} media={media} errors={fields} targets={profile.targets[item.id]} />
        )}
      </fieldset>
      {sharing && <ShareLink item={item} profile={profile} onClose={() => setSharing(false)} />}
    </section>
  );
}

function PowerUpScreen({ id, ...props }: PowerUpProps & { id: PowerUp }) {
  const Screen = SCREENS[id];
  return <Screen {...props} />;
}

function OtherDetails({ item, list, media, errors, targets }: Omit<PowerUpProps, "countryKnown"> & { media: BlockEditorProps["media"]; targets?: BlockEditorProps["targets"] }) {
  const Editor = BLOCK_EDITORS[item.type as keyof typeof BLOCK_EDITORS];
  return (
    <Editor
      item={item}
      errors={errors}
      onChange={(field, value) => list.update(item.id, field, value)}
      onBlur={(field) => list.touch(item.id, field)}
      socialRows={list.rows(item.id)}
      photos={list.photos(item.id)}
      targets={targets}
      media={media}
      collection={list.items.find((i) => i.id === collectionOf(item, list.items))}
    />
  );
}

function LinkDetails({ item, list, errors, media, disabled }: PowerUpProps & { media: BlockEditorProps["media"]; disabled: boolean }) {
  const bind = (field: string) => ({
    id: blockFieldId(item.id, field),
    value: item.values[field] ?? "",
    error: errors[field],
    onChange: (e: { target: { value: string } }) => list.update(item.id, field, e.target.value),
    onBlur: () => list.touch(item.id, field),
  });
  const inCards = list.items.find((i) => i.id === item.values.collection)?.values.layout;
  return (
    <>
      <div className="grid gap-3">
        <Field {...bind("title")} label="Title" limit={100} autoComplete="off" />
        <Field {...bind("url")} label="Web address" type="url" inputMode="url" placeholder="example.com" />
        <PlayerOffer item={item} list={list} disabled={disabled} />
        <Field {...bind("description")} label="Description (optional)" rows={2} limit={160} />
      </div>
      <LayoutChoice item={item} onChange={(v) => list.update(item.id, "layout", v)} title="Button layout">
        {inCards && inCards !== "list"
          ? "Its collection decides how this link looks."
          : item.values.layout === "featured" && !item.values.thumbnail
            ? "Add a thumbnail image for the featured layout to show."
            : null}
      </LayoutChoice>
      <div className="flex items-center gap-4 pt-2">
        <div className="grid flex-1 gap-0.5">
          <span className="font-medium">Thumbnail</span>
          {errors.thumbnail && <span className="text-xs text-cl-ink-2">{errors.thumbnail}</span>}
        </div>
        <ThumbnailButton item={item} list={list} media={media} disabled={disabled} large />
      </div>
    </>
  );
}

/** The player a link's address can be by itself: not one that only opens its site, or needs a lookup that can fail or be off. */
function playerFor(address: string): { embed: EmbedInfo; url: string } | null {
  const url = parseLinkUrl(address)?.toString();
  if (!url) return null;
  const embed = parseEmbed(url, "video") ?? parseEmbed(url, "music");
  return embed?.frameSrc ? { embed, url: embed.canonicalUrl } : null;
}

/** "This can play on your page": turns a link into a video or music block, only when the owner asks. */
function PlayerOffer({ item, list, disabled }: { item: EditableItem; list: BlockListState; disabled: boolean }) {
  const found = playerFor(item.values.url ?? "");
  // A player made from an archived link would be on the page.
  if (!found || item.archived) return null;
  const { kind, label } = found.embed;
  const v = item.values;
  const lost = [
    v.description?.trim() && "its description",
    v.icon && !v.thumbnail && "its icon",
    v.lock !== "none" && "its lock (the address becomes public)",
    item.rules?.some((r) => r.then === "change" && r.url) && "its rules' other addresses",
    v.animation === "shimmer" && "its animation",
    v.priority !== "none" && "its priority",
    kind === "video" && collectionOf(item, list.items) && "its place in the collection",
  ].filter(Boolean);
  const collection = kind === "video" ? list.items.find((i) => i.id === collectionOf(item, list.items)) : undefined;
  const hides = item.visible && !playerOptions(item, collection).visible;
  const full = list.items.length >= MAX_BLOCKS;
  return (
    <div role="group" aria-label="Player" className="grid justify-items-start gap-2 rounded-2xl bg-cl-inset p-3.5 text-sm" data-testid="player-offer">
      <p>
        This can play on your page as a {label} player; the link moves to your archive and its shared address stops working.
      </p>
      {lost.length > 0 && <p className="font-medium">The player won&apos;t have {lost.join(", ")}.</p>}
      {hides && <p className="font-medium">It starts hidden, because not everyone can see the collection it leaves.</p>}
      {full && <p>Delete a block first: you&apos;re at the limit of {MAX_BLOCKS}.</p>}
      <button type="button" className={PILL_LINE} disabled={disabled || full} onClick={() => list.toPlayer(item.id, kind, found.url)}>
        Turn into a {kind} block
      </button>
    </div>
  );
}

type CountRow = { key: string; name: string; dot?: string; total: number; week: number };

function Insights({ item, profile }: { item: EditableItem; profile: PanelProfile }) {
  const { column, one, total, week, text } = countOf(item, profile);
  const signups = item.type === "subscribe";
  const targets = profile.targets[item.id] ?? {};
  const all = profile.clicks[item.id] ?? { total: 0, week: 0, shared: 0, sharedWeek: 0 };
  const rows: CountRow[] = [{ key: "total", name: "Total", dot: "bg-cl-ink", total, week }];
  // Only a link and a product have a counted address of their own to share.
  if (item.type === "link" || item.type === "product")
    rows.push(
      { key: "page", name: "On your page", dot: "bg-cl-accent", total: total - all.shared, week: week - all.sharedWeek },
      { key: "shared", name: "Via its shared address", dot: "bg-cl-line-strong", total: all.shared, week: all.sharedWeek },
    );
  const part = (key: string, name: string): CountRow => ({ key, name, ...(targets[key] ?? { total: 0, week: 0 }) });
  // Sign-ups are never purged, so their total isn't bound to the days clicks are kept.
  const period = signups ? "All time" : `Last ${profile.clickDays} days`;
  return (
    <div className="grid gap-6">
      <p className="rounded-full bg-cl-inset px-4 py-2 text-[0.8125rem]">
        {total === 0 ? `No ${one}s yet.` : item.type === "social" ? `These icons have ${text}.` : `This ${nounOf(item)} has ${text}.`}
      </p>
      <CountTable caption={column} head="Type" period={period} rows={rows} />
      {item.type === "presave" && <CountTable caption="Clicks by service" head="Service" period={period} rows={(item.services ?? []).map((row) => part(serviceKey(row), serviceName(row)))} />}
      {item.type === "social" && (
        <CountTable caption="Clicks by icon" head="Icon" period={period} rows={(item.rows ?? []).map((row, index) => ({ ...part(String(index), getSocialPlatform(row.platform)?.label ?? "Link"), key: row.key }))} />
      )}
      {!signups && <p className="text-xs text-cl-ink-2">Older counts are deleted.</p>}
    </div>
  );
}

function CountTable({ caption, head, period, rows }: { caption: string; head: string; period: string; rows: CountRow[] }) {
  return (
    <table className="w-full text-sm">
      <caption className="pb-3 text-left text-base font-semibold">{caption}</caption>
      <thead className="text-xs text-cl-ink-2">
        <tr>
          <th scope="col" className="py-2 text-left font-normal">
            {head}
          </th>
          <th scope="col" className="w-28 py-2 text-right font-normal">
            {period}
          </th>
          <th scope="col" className="w-24 py-2 text-right font-normal">
            Last 7 days
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="h-12 border-t border-cl-line">
            <th scope="row" className="text-left font-normal">
              {row.dot && <span className={`mr-2.5 inline-block size-2 rounded-xs ${row.dot}`} aria-hidden="true" />}
              {row.name}
            </th>
            <td className="text-right font-medium tabular-nums">{row.total.toLocaleString("en-US")}</td>
            <td className="text-right font-medium tabular-nums">{row.week.toLocaleString("en-US")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
