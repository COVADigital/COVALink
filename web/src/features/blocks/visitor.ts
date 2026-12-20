import { deviceCategory, MAX_USER_AGENT, referrerHost } from "@/features/analytics/classify";
import { env } from "@/lib/env";
import { RULE_VALUES } from "./link-options";
import { platformOfHost, preferredLanguage, type Visitor } from "./visibility";

/** What link rules can look at in a request. Used while it is answered, and kept nowhere. */
export function visitorOf(headers: Pick<Headers, "get">): Visitor {
  const { APP_URL, COUNTRY_HEADER } = env();
  const country = COUNTRY_HEADER && headers.get(COUNTRY_HEADER);
  return {
    // Only an exact code counts: a repeated header reads as "US, CA", and XX or T1 mean unknown.
    country: country && RULE_VALUES.country.includes(country) ? country : undefined,
    device: deviceCategory(headers.get("user-agent")?.slice(0, MAX_USER_AGENT) ?? null),
    language: preferredLanguage(headers.get("accept-language")),
    platform: platformOfHost(referrerHost(headers.get("referer"), new URL(APP_URL).hostname)),
  };
}
