// Analytics retention. Deletes analytics events older than the
// retention period and visitor-hash salts older than yesterday (UTC), and
// visitors' conversations a year after their last message (unconfirmed
// messages after 48 hours), whatever the analytics retention is, and clears
// reporter emails on reports older than 90 days.
// Usage (from web/):
//   npm run analytics:purge                (deletes)
//   npm run analytics:purge -- --dry-run   (counts only)
// Production image: node scripts/analytics-purge.mjs (see DEPLOYMENT.md).
// Reads DATABASE_URL, and ANALYTICS_RETENTION_DAYS as the fallback when no
// valid `analytics.retentionDays` setting is stored.
//
// Boundaries use the database clock in UTC:
//   events: occurred_at < start of UTC day (today - (retentionDays - 1))
//   salts:  day < UTC yesterday (today's and yesterday's salts are kept)
// so the dashboard's longest range (retentionDays UTC days including today)
// is fully retained. Batched deletes run under a session advisory lock: a
// second purge started concurrently waits, then finds nothing left (rerun and
// concurrency are safe). Prints counts and the boundary only, never event
// data, hashes, salts or user information. Nothing in COVALink schedules this.
import postgres from "postgres";
import { BATCH_SIZE, parseArgs, resolveRetention, UsageError } from "./analytics-purge-core.mjs";
import { databaseUrlSecrets, describeError } from "./error-summary.mjs";

const PURGE_LOCK_ID = 727_003;
// The same limits as features/messaging/service.ts (KEEP_DAYS) and features/audience/service.ts (PENDING_TTL_HOURS).
const CONVERSATION_DAYS = 365;
const UNCONFIRMED_HOURS = 48;
const REPORTER_EMAIL_DAYS = 90;

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(`[analytics:purge] ${err instanceof UsageError ? err.message : "invalid arguments"}`);
  process.exit(2);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[analytics:purge] DATABASE_URL is not set");
  process.exit(2);
}
const secrets = databaseUrlSecrets(url);

const sql = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 15 });
try {
  await sql`select pg_advisory_lock(${PURGE_LOCK_ID})`;
  const [setting] = await sql`select value from system_settings where key = 'analytics.retentionDays'`;
  const retention = resolveRetention(setting?.value, process.env.ANALYTICS_RETENTION_DAYS);
  const [{ boundary, saltBoundary }] = await sql`
    select (date_trunc('day', now() at time zone 'utc') - make_interval(days => ${retention.days - 1}::int)) at time zone 'utc' as boundary,
           ((now() at time zone 'utc')::date - 1)::text as "saltBoundary"`;
  let events = 0;
  let salts = 0;
  if (opts.dryRun) {
    [{ events }] = await sql`select count(*)::int as events from analytics_events where occurred_at < ${boundary}`;
    [{ salts }] = await sql`select count(*)::int as salts from analytics_salts where day < ${saltBoundary}::date`;
  } else {
    for (;;) {
      const r = await sql`
        delete from analytics_events where id in (
          select id from analytics_events where occurred_at < ${boundary} order by occurred_at limit ${BATCH_SIZE})`;
      events += r.count;
      if (r.count < BATCH_SIZE) break;
    }
    salts = (await sql`delete from analytics_salts where day < ${saltBoundary}::date`).count;
  }
  const old = sql`last_message_at < now() - make_interval(days => ${CONVERSATION_DAYS}::int)
    or (status = 'pending' and created_at < now() - make_interval(hours => ${UNCONFIRMED_HOURS}::int))`;
  const conversations = opts.dryRun ? (await sql`select count(*)::int as n from conversations where ${old}`)[0].n : (await sql`delete from conversations where ${old}`).count;
  // The same limit as features/reports/service.ts (EMAIL_KEEP_DAYS): a reporter's email is cleared, the report stays.
  const staleEmail = sql`reporter_email is not null and created_at < now() - make_interval(days => ${REPORTER_EMAIL_DAYS}::int)`;
  const reporterEmails = opts.dryRun ? (await sql`select count(*)::int as n from reports where ${staleEmail}`)[0].n : (await sql`update reports set reporter_email = null where ${staleEmail}`).count;
  const verb = opts.dryRun ? "would delete" : "deleted";
  console.log(`[analytics:purge] retention ${retention.days} days (${retention.from}); events before ${boundary.toISOString()}, salts before ${saltBoundary}`);
  console.log(`[analytics:purge] ${verb} ${conversations} old conversations`);
  console.log(`[analytics:purge] ${opts.dryRun ? "would clear" : "cleared"} ${reporterEmails} reporter emails older than ${REPORTER_EMAIL_DAYS} days`);
  console.log(`[analytics:purge] ${verb} ${events} events and ${salts} salts`);
} catch (err) {
  console.error(`[analytics:purge] failed: ${err instanceof UsageError ? err.message : describeError(err, secrets)}`);
  process.exitCode = 1;
} finally {
  await sql`select pg_advisory_unlock(${PURGE_LOCK_ID})`.catch(() => {});
  await sql.end({ timeout: 5 }).catch(() => {});
}
