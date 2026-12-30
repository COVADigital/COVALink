import { betterAuth } from "better-auth";
import { beforeEach, expect, it, vi } from "vitest";
import { AUTH_WINDOW, LONGEST_WINDOW, purgeOldAttempts } from "@/features/account/throttle";
import { auth } from "@/lib/auth/server";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL } from "../support/test-env";

/** Better Auth and COVALink count in one table, and each side's clean-up must leave the other's counters alone. */

const MINUTE = 60_000;
const add = (key: string, age: number) => testSql()`insert into rate_limits (id, key, count, last_request) values (${crypto.randomUUID()}, ${key}, 1, ${Date.now() - age})`;
const keys = async () => (await testSql()`select key from rate_limits order by key`).map((r) => r.key as string);

beforeEach(resetDatabase);

it("Better Auth's clean-up keeps COVALink's hourly and daily counters until their window has passed", async () => {
  // The app's own settings, with the limiter on: it is off in tests.
  const live = betterAuth({ ...auth.options, rateLimit: { ...auth.options.rateLimit, enabled: true } });
  const signIn = () =>
    live.handler(
      new Request(`${TEST_APP_URL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_APP_URL },
        body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password" }),
      }),
    );
  await signIn();
  const [own] = await keys();
  expect(own).toMatch(/\|\/sign-in\/email$/);
  await add("covalink:subscribe:hour", 59 * MINUTE);
  await add("covalink:subscribe-day:day", LONGEST_WINDOW * 1000 - MINUTE);
  await add("covalink:subscribe-day:over", LONGEST_WINDOW * 1000 + MINUTE);
  // An attempt after the last one's minute has passed starts the clean-up.
  await testSql()`update rate_limits set last_request = last_request - ${2 * MINUTE} where key = ${own}`;
  await signIn();
  await vi.waitFor(async () => expect(await keys()).not.toContain("covalink:subscribe-day:over"));
  expect((await keys()).filter((k) => k !== own)).toEqual(["covalink:subscribe-day:day", "covalink:subscribe:hour"]);
});

it("COVALink's clean-up deletes Better Auth's rows, which hold client addresses, after 10 minutes, and its own after a day", async () => {
  await add("203.0.113.5|/sign-in/email", 9 * MINUTE);
  await add("203.0.113.6|/sign-up/email", 11 * MINUTE);
  await add("covalink:subscribe:hour", 11 * MINUTE);
  await add("covalink:mcp:over", LONGEST_WINDOW * 1000 + MINUTE);
  await purgeOldAttempts();
  expect(await keys()).toEqual(["203.0.113.5|/sign-in/email", "covalink:subscribe:hour"]);
});

it("none of Better Auth's limits lasts longer than its rows are kept", () => {
  const { rateLimit, plugins } = auth.options;
  const rules = [...Object.entries(rateLimit.customRules).filter(([path]) => path !== "/keeps-the-longest-window").map(([, rule]) => rule), ...plugins.flatMap((p) => ("rateLimit" in p && p.rateLimit) || [])];
  expect(rules.length).toBeGreaterThan(5);
  for (const rule of [rateLimit, ...rules]) expect(rule.window).toBeLessThanOrEqual(AUTH_WINDOW);
});
