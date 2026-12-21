"use client";

import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { axis, chartPoints, type DailyRow } from "@/features/analytics/metrics";

/*
 * The charts of the analytics pages and of Home: HTML and SVG, no chart
 * library. Days are UTC. Pointing at a day, or the arrow keys, shows its
 * numbers; the same numbers are in a table on the page. Long ranges are drawn
 * by week (`chartPoints`).
 */

export interface Series {
  key: string;
  label: string;
  color: string;
  /** One value per point; null leaves a gap. */
  values: (number | null)[];
}

type Point = ReturnType<typeof chartPoints>[number];

const short = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const name = (p: Point) => (p.from === p.to ? short(p.from) : `${short(p.from)} – ${short(p.to)}`);
const plain = (v: number) => v.toLocaleString("en-US");
const add = (p: Point, values: number[]) => p.indexes.reduce((n, i) => n + values[i], 0);

/** Axes, day labels and the readout around the marks a chart draws. */
function Plot({
  points,
  series,
  top,
  ticks,
  format = plain,
  label,
  compact = false,
  children,
}: {
  points: Point[];
  series: Series[];
  top: number;
  ticks: number[];
  format?: (v: number) => string;
  label: string;
  compact?: boolean;
  children: (at: number | null) => ReactNode;
}) {
  const [at, setAt] = useState<number | null>(null);
  const last = points.length - 1;
  const every = Math.ceil(points.length / 7);
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(last, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * points.length))));
  };
  const key = (e: KeyboardEvent) => {
    const next = { ArrowLeft: Math.max(0, (at ?? points.length) - 1), ArrowRight: Math.min(last, (at ?? -1) + 1), Home: 0, End: last }[e.key];
    if (e.key === "Escape") setAt(null);
    if (next === undefined) return;
    e.preventDefault();
    setAt(next);
  };
  return (
    <div className={compact ? "grid gap-1.5" : "grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2"}>
      {!compact && (
        <div className="relative min-w-9 text-right text-xs text-cl-ink-2 tabular-nums" aria-hidden="true">
          {/* Sizes the column to the widest label, the top one. */}
          <span className="invisible block h-0 overflow-hidden">{format(top)}</span>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
              {format(t)}
            </span>
          ))}
        </div>
      )}
      <div
        role="group"
        aria-label={label}
        aria-roledescription="chart"
        // The arrow keys read the chart day by day.
        tabIndex={0}
        className={`relative rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-4 focus-visible:ring-offset-cl-surface ${compact ? "h-24" : "h-40 ed-md:h-56"}`}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setAt(null)}
        onKeyDown={key}
        onBlur={() => setAt(null)}
        data-testid="chart"
      >
        {ticks.map((t) => (
          <span key={t} className="absolute inset-x-0 border-t border-cl-line" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden="true" />
        ))}
        {at !== null && <span className="absolute inset-y-0 w-px bg-cl-line-strong" style={{ left: `${((at + 0.5) / points.length) * 100}%` }} aria-hidden="true" />}
        {children(at)}
        {/* Always present, so that a screen reader speaks each change. */}
        <div role="status" className="pointer-events-none absolute inset-0">
          {at !== null && (
            <div
              className="absolute top-0 z-10 grid w-max max-w-48 gap-1 rounded-xl border border-cl-line bg-cl-surface px-3 py-2 text-xs shadow-[0_4px_20px_rgb(0_0_0/0.12)]"
              style={at < points.length / 2 ? { left: `calc(${((at + 0.5) / points.length) * 100}% + 10px)` } : { right: `calc(${(1 - (at + 0.5) / points.length) * 100}% + 10px)` }}
            >
              <span className="text-cl-ink-2">{name(points[at])}</span>
              {series.map((s) => (
                <span key={s.key} className="flex items-center gap-2">
                  <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                  <span className="font-semibold tabular-nums">{s.values[at] === null ? "—" : format(s.values[at])}</span>
                  <span className="truncate text-cl-ink-2">{s.label}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="col-start-2 flex text-xs text-cl-ink-2 max-ed-md:text-[0.6875rem]" aria-hidden="true">
        {points.map((p, i) => (
          <span key={p.from} className="relative h-4 min-w-0 flex-1">
            {/* Counted from the last point, so that today always has its label; with many points it keeps to the edge. */}
            {(last - i) % every === 0 && !(points.length > 7 && last - i === every) && (
              <span className={`absolute whitespace-nowrap ${i === last && points.length > 7 ? "right-0" : "left-1/2 -translate-x-1/2"}`}>{short(p.from)}</span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

const swatch = "size-2 shrink-0 rounded-full";

/** Names the series; pressing one hides it or brings it back. */
function Legend({ series, off, toggle }: { series: Series[]; off: string[]; toggle: (key: string) => void }) {
  return (
    <div role="group" aria-label="Shown in the chart" className="flex flex-wrap gap-x-2">
      {series.map((s) => {
        const on = !off.includes(s.key);
        return (
          <button
            key={s.key}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(s.key)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-2.5 text-xs outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:min-h-7 ${on ? "" : "text-cl-ink-2 line-through"}`}
          >
            <span className={`${swatch} ${on ? "" : "opacity-40"}`} style={{ background: s.color }} aria-hidden="true" />
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

function useToggles() {
  const [off, setOff] = useState<string[]>([]);
  return { off, toggle: (key: string) => setOff((o) => (o.includes(key) ? o.filter((k) => k !== key) : [...o, key])) };
}

const sum = (n: number, one: string, many: string) => `${plain(n)} ${n === 1 ? one : many}`;

/** Views and clicks as bars side by side; `unique` adds the approximate unique views and clicks. `compact` drops the axis and the buttons. */
export function ActivityChart({ daily, unique = false, compact = false }: { daily: DailyRow[]; unique?: boolean; compact?: boolean }) {
  const points = chartPoints(daily.map((d) => d.day));
  const of = (key: "views" | "visitors" | "clicks" | "clickers") => points.map((p) => add(p, daily.map((d) => d[key])));
  const series: Series[] = unique
    ? [
        { key: "views", label: "Total views", color: "var(--cl-viz-1)", values: of("views") },
        { key: "visitors", label: "Unique views", color: "var(--cl-viz-2)", values: of("visitors") },
        { key: "clicks", label: "Total clicks", color: "var(--cl-viz-3)", values: of("clicks") },
        { key: "clickers", label: "Unique clicks", color: "var(--cl-viz-4)", values: of("clickers") },
      ]
    : [
        { key: "views", label: "Views", color: "var(--cl-viz-1)", values: of("views") },
        { key: "clicks", label: "Clicks", color: "var(--cl-viz-3)", values: of("clicks") },
      ];
  const total = (key: "views" | "clicks") => daily.reduce((n, d) => n + d[key], 0);
  return (
    <BarChart
      points={points}
      series={series}
      compact={compact}
      label={`Daily views and clicks, ${short(daily[0].day)} to ${short(daily[daily.length - 1].day)}: ${sum(total("views"), "view", "views")}, ${sum(total("clicks"), "click", "clicks")}`}
    />
  );
}

/** One bar per day: the contacts page. */
export function CountChart({ days, values, label, name }: { days: string[]; values: number[]; label: string; name: string }) {
  const points = chartPoints(days);
  return <BarChart points={points} series={[{ key: "count", label: name, color: "var(--cl-viz-2)", values: points.map((p) => add(p, values)) }]} label={label} />;
}

/** Bars side by side for each point, with a legend that hides and shows them. */
function BarChart({ points, series: all, label, compact = false }: { points: Point[]; series: Series[]; label: string; compact?: boolean }) {
  const { off, toggle } = useToggles();
  const shown = all.filter((s) => !off.includes(s.key));
  const { top, ticks } = axis(Math.max(0, ...shown.flatMap((s) => s.values as number[])), compact ? 2 : 4);
  const dense = points.length > 31;
  return (
    <div className="grid gap-3">
      <Plot points={points} series={shown} top={top} ticks={ticks} compact={compact} label={label}>
        {(at) => (
          <div className="absolute inset-0 flex" aria-hidden="true">
            {points.map((p, i) => (
              <span key={p.from} className={`relative flex h-full min-w-0 flex-1 items-end justify-center ${dense ? "" : "gap-0.5 px-1"} ${at === null || at === i ? "" : "opacity-60"}`}>
                {/* Many days: one bar per day with the series overlaid, the biggest behind. */}
                {(dense ? [...shown].sort((a, b) => (b.values[i] ?? 0) - (a.values[i] ?? 0)) : shown).map((s) => (
                  <span
                    key={s.key}
                    className={dense ? "absolute inset-x-0 bottom-0" : "max-w-5 min-w-0 flex-1 rounded-t-sm"}
                    style={{ height: `${((s.values[i] ?? 0) / top) * 100}%`, background: s.color }}
                  />
                ))}
              </span>
            ))}
          </div>
        )}
      </Plot>
      {compact ? (
        <p className="flex gap-4 text-xs text-cl-ink-2" aria-hidden="true">
          {all.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span className={swatch} style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </p>
      ) : (
        <Legend series={all} off={off} toggle={toggle} />
      )}
    </div>
  );
}

/** Lines with a dot per point while the points are few. A null value breaks the line. */
function Lines({ series, top, count }: { series: Series[]; top: number; count: number }) {
  const x = (i: number) => ((i + 0.5) / count) * 100;
  const y = (v: number) => 100 - (v / top) * 100;
  return (
    <div className="absolute inset-0" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" fill="none">
        {series.map((s) => (
          <path
            key={s.key}
            d={s.values.map((v, i) => (v === null ? "" : `${i === 0 || s.values[i - 1] === null ? "M" : "L"}${x(i)} ${y(v)}`)).join("")}
            stroke={s.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {series.map((s) =>
        s.values.map((v, i) =>
          v !== null && (count <= 31 || (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null) ? (
            <span
              key={`${s.key}-${i}`}
              className="absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-cl-surface"
              style={{ left: `${x(i)}%`, bottom: `${100 - y(v)}%`, background: s.color }}
            />
          ) : null,
        ),
      )}
    </div>
  );
}

const percent = (v: number) => `${Math.round(v)}%`;

/** Clicks for every 100 views, per day, against the average of the period. Days without views leave a gap. */
export function ClickRateChart({ daily, average }: { daily: DailyRow[]; average: number | null }) {
  return (
    <div className="grid gap-3">
      <RatePlot daily={daily} average={average} />
      <p className="flex flex-wrap gap-x-4 gap-y-1 pl-12 text-xs" aria-hidden="true">
        <span className="flex items-center gap-1.5">
          <span className={swatch} style={{ background: "var(--cl-viz-1)" }} />
          Click rate
        </span>
        {average !== null && (
          <span className="flex items-center gap-1.5">
            <span className="w-3 border-t-[1.5px] border-dashed border-cl-ink-2" />
            Your average, {percent(average * 100)}
          </span>
        )}
      </p>
    </div>
  );
}

function RatePlot({ daily, average }: { daily: DailyRow[]; average: number | null }) {
  const points = chartPoints(daily.map((d) => d.day));
  const values = points.map((p) => {
    const views = add(p, daily.map((d) => d.views));
    return views === 0 ? null : (add(p, daily.map((d) => d.clicks)) / views) * 100;
  });
  const series: Series[] = [{ key: "rate", label: "Click rate", color: "var(--cl-viz-1)", values }];
  const { top, ticks } = axis(Math.max(100, ...values.map((v) => v ?? 0)), 4);
  return (
    <Plot points={points} series={series} top={top} ticks={ticks} format={percent} label={`Click rate by day${average === null ? ", no views yet" : `, ${percent(average * 100)} on average`}`}>
      {() => (
        <>
          {average !== null && (
            <span className="absolute inset-x-0 border-t-[1.5px] border-dashed border-cl-ink-2" style={{ bottom: `${((average * 100) / top) * 100}%` }} aria-hidden="true" />
          )}
          <Lines series={series} top={top} count={points.length} />
        </>
      )}
    </Plot>
  );
}

export interface SourceRow {
  key: string;
  label: string;
  views: number;
  /** Views per day, for the sites that are drawn. */
  values?: number[];
  icon?: ReactNode;
}

/** A line per site, and the table of all sites: its checkboxes choose the lines. */
export function SourcesView({ days, rows, views }: { days: string[]; rows: SourceRow[]; views: number }) {
  const { off, toggle } = useToggles();
  const points = chartPoints(days);
  const all = rows.flatMap((r, i): Series[] => (r.values ? [{ key: r.key, label: r.label, color: `var(--cl-cat-${i + 1})`, values: points.map((p) => add(p, r.values!)) }] : []));
  const shown = all.filter((s) => !off.includes(s.key));
  const { top, ticks } = axis(Math.max(0, ...shown.flatMap((s) => s.values as number[])));
  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <Plot points={points} series={shown} top={top} ticks={ticks} label={`Views by day for the ${all.length === 1 ? "biggest source" : `${all.length} biggest sources`}`}>
          {() =>
            shown.length ? (
              <Lines series={shown} top={top} count={points.length} />
            ) : (
              <p className="absolute inset-0 grid place-items-center px-4 text-center text-sm text-cl-ink-2" data-testid="sources-none-shown">
                Tick a source in the table to draw its line.
              </p>
            )
          }
        </Plot>
        {/* The table below names the same lines, with the switches. Its height stays when none is drawn. */}
        <p className="flex min-h-4 flex-wrap justify-center gap-x-4 gap-y-1 text-xs" aria-hidden="true">
          {shown.map((s) => (
            <span key={s.key} className="flex items-center gap-1.5">
              <span className={swatch} style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </p>
      </div>
      <table className="w-full text-sm" data-testid="sources-table">
        <caption className="sr-only">Top traffic sources</caption>
        <thead className="text-left text-cl-ink-2">
          <tr>
            <th scope="col" className="w-11 font-medium">
              <span className="sr-only">In the chart</span>
            </th>
            <th scope="col" className="py-2 font-medium">Top traffic sources</th>
            <th scope="col" className="w-18 py-2 text-right font-medium">Views</th>
            <th scope="col" className="w-18 py-2 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key} className="border-t border-cl-line">
              <td>
                {r.values && (
                  <label className="grid size-11 cursor-pointer place-items-center">
                    <span className="sr-only">Show {r.label} in the chart</span>
                    <input type="checkbox" className="size-4.5 cursor-pointer" style={{ accentColor: `var(--cl-cat-${i + 1})` }} checked={!off.includes(r.key)} onChange={() => toggle(r.key)} />
                  </label>
                )}
              </td>
              <th scope="row" className="py-2 pr-2 text-left font-medium">
                <span className="flex items-center gap-2.5">
                  <span className="w-4 shrink-0 text-right font-normal text-cl-ink-2 tabular-nums" aria-hidden="true">
                    {i + 1}
                  </span>
                  {r.icon}
                  <span className="min-w-0 wrap-anywhere">{r.label}</span>
                </span>
              </th>
              <td className="py-2 text-right tabular-nums">{plain(r.views)}</td>
              <td className="py-2 text-right tabular-nums">{Math.round((r.views / Math.max(1, views)) * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
