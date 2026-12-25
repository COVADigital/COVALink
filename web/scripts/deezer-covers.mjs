// One-off clean-up of stored Deezer cover copies (see deezer-covers-core.mjs). Safe to run again.
// Usage (from web/):
//   npm run media:deezer-covers                 (removes)
//   npm run media:deezer-covers -- --dry-run    (counts only)
// Production image: node scripts/deezer-covers.mjs (see DEPLOYMENT.md).
// Reads DATABASE_URL and STORAGE_LOCAL_PATH. Prints counts only.
import postgres from "postgres";
import { parseArgs } from "./analytics-purge-core.mjs";
import { removeDeezerCovers } from "./deezer-covers-core.mjs";
import { databaseUrlSecrets, describeError } from "./error-summary.mjs";
import { resolveRoot } from "./media-gc-core.mjs";

let opts;
let root;
try {
  opts = parseArgs(process.argv.slice(2));
  root = resolveRoot(process.env.STORAGE_LOCAL_PATH, process.env.NODE_ENV);
} catch (err) {
  console.error(`[media:deezer-covers] ${err.message}`);
  process.exit(2);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[media:deezer-covers] DATABASE_URL is not set");
  process.exit(2);
}

const sql = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 15 });
try {
  const { blocks, images } = await removeDeezerCovers(sql, root, opts);
  console.log(`[media:deezer-covers] ${opts.dryRun ? "would remove" : "removed"} copies from ${blocks} block(s) and ${opts.dryRun ? "would delete" : "deleted"} ${images} stored image(s)`);
} catch (err) {
  console.error(`[media:deezer-covers] failed: ${describeError(err, databaseUrlSecrets(url))}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}
