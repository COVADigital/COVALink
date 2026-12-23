import { beforeEach, describe, expect, it } from "vitest";
import { changeUserRole, setUserBanned } from "@/features/admin/users";
import * as svc from "@/features/profiles/service";
import { handleReport } from "@/features/reports/handler";
import { clearOldReporterEmails, createReport, listReports, openReportCount, REPORT_LIMITS, REPORT_PAGE_SIZE, setReportStatus } from "@/features/reports/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { AppError } from "@/lib/errors";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
let superId = "";
let adminId = "";
let alice = "";
let userId = "";
let profileId = "";
const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const rows = async () => testSql()`select * from reports order by created_at, id`;
const audit = async () => testSql()`select actor_id, target_type, target_id, metadata from audit_logs where action = 'report.status' order by id`;
const input = (extra: Record<string, unknown> = {}) => ({ p: profileId, category: "scam" as const, details: "Pretends to be a shop", email: "reporter@example.com", rightsHolder: undefined, work: undefined, hp: undefined, ...extra });
const post = (body: unknown, { ip = "198.51.100.1", origin = TEST_APP_URL, ua = BROWSER }: { ip?: string; origin?: string; ua?: string } = {}) =>
  handleReport(
    new Request(`${TEST_APP_URL}/api/report`, { method: "POST", headers: { "user-agent": ua, "content-type": "application/json", origin, "x-forwarded-for": ip }, body: JSON.stringify(body) }),
    { trustProxy: true },
  );
async function code(p: Promise<unknown>) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  return err instanceof AppError ? err.code : err === null ? "ok" : "other";
}

beforeEach(async () => {
  await resetDatabase();
  ({ userId: superId } = await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" }));
  for (const email of ["admin@example.com", "alice@example.com", "user@example.com"]) expect((await signUp(email)).status).toBe(200);
  [adminId, alice, userId] = await Promise.all(["admin@example.com", "alice@example.com", "user@example.com"].map(idOf));
  await changeUserRole(superId, adminId, "admin");
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  await svc.publishProfile(alice, profileId, { expectedRevision: 0, patch: { header: { displayName: "Alice", bio: "" }, seo: { noindex: false }, blocks: [] } });
});

describe("sending a report", () => {
  it("stores it for a live page, keeping the handle and the details", async () => {
    expect(await createReport(input(), "198.51.100.1")).toBe("ok");
    expect(await rows()).toEqual([expect.objectContaining({ profile_id: profileId, handle: "alice", category: "scam", details: "Pretends to be a shop", reporter_email: "reporter@example.com", status: "open" })]);
    expect(await openReportCount()).toBe(1);
  });

  it("refuses an unknown page, an unpublished page and a disabled owner's page, storing nothing", async () => {
    expect(await createReport(input({ p: "00000000-0000-4000-8000-000000000009" }), "198.51.100.1")).toBe("not_found");
    await setUserBanned(superId, alice, true);
    expect(await createReport(input(), "198.51.100.1")).toBe("not_found");
    await setUserBanned(superId, alice, false);
    await testSql()`update profiles set is_published = false, published = null, published_revision = null where id = ${profileId}`;
    expect(await createReport(input(), "198.51.100.1")).toBe("not_found");
    expect(await rows()).toEqual([]);
  });

  it("limits a client to five an hour, counting by IPv6 site", async () => {
    const pages = await morePages(6);
    for (let i = 0; i < REPORT_LIMITS.perClient; i++) expect(await createReport(input({ p: pages[i] }), "198.51.100.7")).toBe("ok");
    expect(await createReport(input({ p: pages[5] }), "198.51.100.7")).toBe("limited");
    expect(await createReport(input({ p: pages[0] }), "198.51.100.8")).toBe("ok"); // another client
    expect(await createReport(input({ p: pages[0] }), "2001:db8:1:1::1")).toBe("ok");
    for (let i = 1; i < 5; i++) expect(await createReport(input({ p: pages[i] }), "2001:db8:1:2::1")).toBe("ok"); // same /48 site: 5 in all
    expect(await createReport(input({ p: pages[5] }), "2001:db8:1:3::1")).toBe("limited");
    expect(await rows()).toHaveLength(5 + 1 + 5);
  });

  it("limits a client to three a day per page, so a page's owner can't block reports about it", async () => {
    const [, other] = await morePages(2);
    for (let i = 0; i < REPORT_LIMITS.perClientPage; i++) expect(await createReport(input(), "198.51.100.7")).toBe("ok");
    expect(await createReport(input(), "198.51.100.7")).toBe("limited");
    expect(await createReport(input({ p: other }), "198.51.100.7")).toBe("ok"); // the same client, another page
    expect(await createReport(input(), "198.51.100.8")).toBe("ok"); // another client, the same page
    expect(await rows()).toHaveLength(3 + 1 + 1);
  });

  it("gives visitors shared limits when no client address is trusted, large enough that a few reports can't close a page", async () => {
    const [, other] = await morePages(2);
    const results: string[] = [];
    for (let i = 0; i < 6; i++) results.push(await createReport(input(), null));
    expect(results).toEqual(["ok", "ok", "ok", "ok", "ok", "ok"]);
    expect(await createReport(input({ p: other }), null)).toBe("ok");
    expect(REPORT_LIMITS.sharedClient).toBe(300);
    expect(REPORT_LIMITS.sharedClientPage).toBe(100);
  });


  it("stops a thousand reports a day across the site", async () => {
    await testSql()`insert into rate_limits (id, key, count, last_request) values (gen_random_uuid()::text, 'covalink:report-day:site', ${REPORT_LIMITS.perSite}, ${Date.now()})`;
    expect(await createReport(input(), "198.51.100.7")).toBe("limited");
    expect(await rows()).toEqual([]);
  });

  it("stores only a hashed client address in the limit table, never the address", async () => {
    await createReport(input(), "203.0.113.77");
    const keys = JSON.stringify(await testSql()`select key from rate_limits where key like 'covalink:report%'`);
    expect(keys).toContain("covalink:report:client:");
    expect(keys).not.toContain("203.0.113.77");
    expect(JSON.stringify(await rows())).not.toContain("203.0.113.77");
  });

  it("clears the emails of reports older than 90 days when a new one is sent", async () => {
    await createReport(input(), "198.51.100.1");
    await createReport(input({ email: "recent@example.com" }), "198.51.100.2");
    await testSql()`update reports set created_at = now() - interval '91 days' where reporter_email = 'reporter@example.com'`;
    await createReport(input({ email: "third@example.com" }), "198.51.100.3");
    expect((await rows()).map((r) => r.reporter_email).sort()).toEqual([null, "recent@example.com", "third@example.com"]);
    await testSql()`update reports set created_at = now() - interval '89 days' where reporter_email = 'recent@example.com'`;
    await clearOldReporterEmails();
    expect((await rows()).filter((r) => r.reporter_email)).toHaveLength(2);
  });
});

describe("POST /api/report", () => {
  it("answers 200 for a stored report and the same small bodies for every refusal", async () => {
    const ok = await post({ p: profileId, category: "other", details: "Something is wrong" });
    expect([ok.status, await ok.json()]).toEqual([200, { ok: true }]);
    expect(await rows()).toHaveLength(1);

    const invalid = await post({ p: profileId, category: "nope", details: "x" });
    expect([invalid.status, await invalid.json()]).toEqual([400, { ok: false }]);
    expect((await post({ p: profileId, category: "copyright", details: "x" })).status).toBe(400);
    expect((await post({ p: "00000000-0000-4000-8000-000000000009", category: "other", details: "x" })).status).toBe(404);
    expect((await post({ p: profileId, category: "other", details: "x" }, { origin: "https://evil.example" })).status).toBe(403);
    expect(await rows()).toHaveLength(1);
  });

  it("answers 200 and stores nothing for a filled honeypot or a bot", async () => {
    expect((await post({ p: profileId, category: "other", details: "x", hp: "gotcha" })).status).toBe(200);
    expect((await post({ p: profileId, category: "other", details: "x" }, { ua: "Googlebot/2.1" })).status).toBe(200);
    expect(await rows()).toEqual([]);
  });

  it("answers 429 after three reports from one client about one page", async () => {
    for (let i = 0; i < 3; i++) expect((await post({ p: profileId, category: "other", details: "x" })).status).toBe(200);
    const res = await post({ p: profileId, category: "other", details: "x" });
    expect([res.status, await res.json()]).toEqual([429, { ok: false }]);
  });
});

describe("the administrator's queue", () => {
  let reportId = "";
  beforeEach(async () => {
    await createReport(input(), "198.51.100.1");
    reportId = ((await rows())[0] as { id: string }).id;
  });

  it("lists reports for administrators only, newest first, filtered by status", async () => {
    await createReport(input({ category: "hate", email: undefined }), "198.51.100.2");
    const { rows: open, nextCursor } = await listReports(adminId);
    expect(nextCursor).toBeNull();
    expect(open.map((r) => r.category)).toEqual(["hate", "scam"]);
    expect(open[1]).toMatchObject({ handle: "alice", ownerId: alice, profileId, categoryLabel: "Scam, spam or fake account", reporterEmail: "reporter@example.com", status: "open" });
    expect((await listReports(adminId, "dismissed")).rows).toEqual([]);
    expect(await code(listReports(userId))).toBe("FORBIDDEN");
    expect(await code(listReports("no-such-user"))).toBe("FORBIDDEN");
    await setUserBanned(superId, adminId, true);
    expect(await code(listReports(adminId))).toBe("FORBIDDEN");
  });

  it("clears 90-day-old emails when the list loads", async () => {
    await testSql()`update reports set created_at = now() - interval '120 days'`;
    expect((await listReports(superId)).rows[0].reporterEmail).toBeNull();
  });

  it("pages through more than a page of reports with a cursor, reaching the oldest, and keeps the status filter", async () => {
    // 250 open reports, some sharing a timestamp, plus the one from beforeEach and one dismissed.
    await testSql()`
      insert into reports (profile_id, handle, category, details, created_at)
      select ${profileId}, 'alice', 'other', 'r' || n, now() - make_interval(secs => (n / 3) * 60) from generate_series(1, 250) n`;
    await testSql()`insert into reports (profile_id, handle, category, details, status) values (${profileId}, 'alice', 'other', 'closed', 'dismissed')`;
    await testSql()`update reports set created_at = now() - interval '2 days' where id = ${reportId}`;
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await listReports(adminId, "open", cursor);
      expect(page.rows.length).toBeLessThanOrEqual(REPORT_PAGE_SIZE);
      seen.push(...page.rows.map((r) => r.id));
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor);
    expect(pages).toBe(Math.ceil(251 / REPORT_PAGE_SIZE));
    expect(new Set(seen).size).toBe(251);
    expect(seen[seen.length - 1]).toBe(reportId); // the oldest
    expect(await code(listReports(adminId, "open", "garbage"))).toBe("VALIDATION");
  });

  it("closes a report, clears the reporter's email in the same update and audits it", async () => {
    expect(await setReportStatus(adminId, reportId, "dismissed")).toEqual({ changed: true });
    expect(await rows()).toEqual([expect.objectContaining({ status: "dismissed", reporter_email: null, handled_by: adminId })]);
    expect((await rows())[0].handled_at).toBeInstanceOf(Date);
    expect(await audit()).toEqual([{ actor_id: adminId, target_type: "report", target_id: reportId, metadata: { from: "open", to: "dismissed", handle: "alice" } }]);
    expect(await openReportCount()).toBe(0);
    expect((await listReports(adminId, "dismissed")).rows.map((r) => r.id)).toEqual([reportId]);
  });

  it("reopens a report, and does nothing (nor audits) for the same status again", async () => {
    await setReportStatus(adminId, reportId, "actioned");
    expect(await setReportStatus(adminId, reportId, "actioned")).toEqual({ changed: false });
    expect(await setReportStatus(superId, reportId, "open")).toEqual({ changed: true });
    expect(await rows()).toEqual([expect.objectContaining({ status: "open", handled_by: null, handled_at: null, reporter_email: null })]);
    expect(await audit()).toHaveLength(2);
  });

  it("refuses ordinary users and unknown reports, changing nothing", async () => {
    expect(await code(setReportStatus(userId, reportId, "dismissed"))).toBe("FORBIDDEN");
    expect(await code(setReportStatus("", reportId, "dismissed"))).toBe("FORBIDDEN");
    expect(await code(setReportStatus(adminId, "00000000-0000-4000-8000-000000000009", "dismissed"))).toBe("NOT_FOUND");
    expect(await code(setReportStatus(adminId, "not-a-uuid", "dismissed"))).toBe("NOT_FOUND");
    expect(await code(setReportStatus(userId, "not-a-uuid", "dismissed"))).toBe("FORBIDDEN");
    expect(await code(setReportStatus(adminId, reportId, "deleted" as never))).toBe("VALIDATION");
    expect(await rows()).toEqual([expect.objectContaining({ status: "open", reporter_email: "reporter@example.com" })]);
    expect(await audit()).toEqual([]);
  });

  it("keeps the report, with its handle, when the page is deleted", async () => {
    await testSql()`delete from profiles where id = ${profileId}`;
    expect((await listReports(adminId)).rows).toEqual([expect.objectContaining({ handle: "alice", profileId: null, ownerId: null })]);
  });
});

/** Ids of the first page and `n - 1` more published pages of the same owner. */
async function morePages(n: number): Promise<string[]> {
  await setSetting("profiles.maxPerUser", 20, superId);
  const ids = [profileId];
  for (let i = 1; i < n; i++) {
    const { id } = await svc.createProfile(alice, { handle: `alice-${i}`, label: `Alice ${i}`, displayName: "Alice" });
    await svc.publishProfile(alice, id, { expectedRevision: 0, patch: { header: { displayName: "Alice", bio: "" }, seo: { noindex: false }, blocks: [] } });
    ids.push(id);
  }
  return ids;
}
