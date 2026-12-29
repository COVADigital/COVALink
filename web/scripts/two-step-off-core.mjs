// Pure parts of two-step-off (tested through the command). See scripts/two-step-off.mjs.
import { UsageError } from "./analytics-purge-core.mjs";

export { UsageError };
export const USAGE = "Usage: node scripts/two-step-off.mjs --email=person@example.com [--apply]  (shows what it would do unless --apply is given)";

/** One email address, and `--apply` to really do it; nothing else is accepted. */
export function parseArgs(argv) {
  const opts = { email: "", apply: false };
  for (const arg of argv) {
    if (arg === "--apply") opts.apply = true;
    else if (arg.startsWith("--email=") && !opts.email) opts.email = arg.slice("--email=".length).trim().toLowerCase();
    else throw new UsageError(USAGE);
  }
  if (!/^[^\s@]+@[^\s@]+$/.test(opts.email)) throw new UsageError(USAGE);
  return opts;
}
