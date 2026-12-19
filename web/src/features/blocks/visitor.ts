import { deviceCategory, MAX_USER_AGENT, referrerHost } from "@/features/analytics/classify";
import { env } from "@/lib/env";
import { platformOfHost, preferredLanguage, type Visitor } from "./visibility";

/** What link rules can look at in a request. Used while it is answered, and kept nowhere. */
export function visitorOf(headers: Pick<Headers, "get">): Visitor {
  return {
    device: deviceCategory(headers.get("user-agent")?.slice(0, MAX_USER_AGENT) ?? null),
    language: preferredLanguage(headers.get("accept-language")),
    platform: platformOfHost(referrerHost(headers.get("referer"), new URL(env().APP_URL).hostname)),
  };
}
