// Turns off two-step sign-in for one account, for when nobody else can: above all for the super administrator, whom no
// administrator can help. Whoever can run this already controls the server.
// Usage (from web/):
//   npm run two-step:off -- --email=person@example.com            (shows what it would do)
//   npm run two-step:off -- --email=person@example.com --apply    (does it)
// Production image: node scripts/two-step-off.mjs … (see DEPLOYMENT.md). Reads DATABASE_URL.
//
// It does what the button in Administration does (features/admin/access.ts), in SQL because the image can't load the
// application's TypeScript: off, the app and its backup codes deleted, trusted devices forgotten, signed out everywhere,
// connected AI apps disconnected, and an audit entry. The password stays as it is. Prints no codes or secrets.
import postgres from "postgres";
import { databaseUrlSecrets, describeError } from "./error-summary.mjs";
import { parseArgs, UsageError } from "./two-step-off-core.mjs";

let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(`[two-step:off] ${err instanceof UsageError ? err.message : "invalid arguments"}`);
  process.exit(2);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[two-step:off] DATABASE_URL is not set");
  process.exit(2);
}

const sql = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 15 });
try {
  await sql.begin(async (tx) => {
    const [user] = await tx`select id, role, two_factor_enabled as "on" from users where lower(email) = ${opts.email} for update`;
    if (!user) {
      console.error("[two-step:off] no account has that email address");
      process.exitCode = 1;
      return;
    }
    const [{ n: open }] = await tx`select count(*)::int as n from sessions where user_id = ${user.id}`;
    console.log(`[two-step:off] account ${user.id} (${user.role}): two-step sign-in is ${user.on ? "on" : "off"}`);
    if (!user.on) {
      console.log("[two-step:off] nothing to do");
      return;
    }
    if (!opts.apply) {
      console.log(`[two-step:off] would turn it off, end ${open} sessions and disconnect connected AI apps; add --apply to do it`);
      return;
    }
    await tx`update users set two_factor_enabled = false, updated_at = now() where id = ${user.id}`;
    await tx`delete from two_factor where user_id = ${user.id}`;
    await tx`delete from verifications where (value = ${user.id} and (identifier like 'trust-device-%' or identifier like '2fa-%')) or starts_with(identifier, ${`2fa-otp-${user.id}!`})`;
    await tx`delete from sessions where user_id = ${user.id}`;
    await tx`delete from connected_app_profiles where user_id = ${user.id}`;
    await tx`delete from oauth_access_tokens where user_id = ${user.id}`;
    await tx`delete from oauth_refresh_tokens where user_id = ${user.id}`;
    const gone = await tx`delete from oauth_consents where user_id = ${user.id} returning client_id`;
    // Starts the time a disconnected app is remembered, as disconnecting it on the Account page does.
    if (gone.length) await tx`update oauth_clients set updated_at = now() where client_id in ${tx(gone.map((g) => g.client_id))}`;
    await tx`insert into audit_logs (action, target_type, target_id, metadata) values ('user.two_step_off', 'user', ${user.id}, ${tx.json({ via: "command" })})`;
    console.log(`[two-step:off] turned off; ${open} sessions ended, ${gone.length} AI apps disconnected`);
  });
} catch (err) {
  console.error(`[two-step:off] failed: ${describeError(err, databaseUrlSecrets(url))}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}
