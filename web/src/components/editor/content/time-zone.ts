const DAY = 86_400_000;

/** The clock time in `timeZone` at a moment, as `YYYY-MM-DDTHH:mm:ss`. */
function wallClock(time: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(time);
  const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${p.year.padStart(4, "0")}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

/** `datetime-local` text for a stored UTC time, in a time zone. */
export function toZoned(iso: string, timeZone: string): string {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? "" : wallClock(time, timeZone).slice(0, 16);
}

/** The UTC time of `datetime-local` text in a time zone. A time the clocks skip moves forward by the hour they skip; of one they repeat, the first counts. */
export function fromZoned(text: string, timeZone: string): string {
  const wall = Date.parse(`${text}Z`);
  if (!text || Number.isNaN(wall)) return "";
  const offset = (time: number) => Date.parse(`${wallClock(time, timeZone)}Z`) - time;
  // With the offsets of the day before and the day after, in case the clocks change in between. The first that
  // reads back the same is right; neither does for a time the clocks skip, and then the later is after the change.
  const times = [wall - offset(wall - DAY), wall - offset(wall + DAY)];
  const real = times.filter((time) => time + offset(time) === wall);
  const time = real.length ? Math.min(...real) : Math.max(...times);
  return Number.isNaN(time) ? "" : new Date(time).toISOString();
}
