import "server-only";
import { env } from "@/lib/env";
import { parseChoices, type Choices } from "./choices";

export const choicesSecure = () => new URL(env().APP_URL).protocol === "https:";

/** Global Privacy Control: only exactly `1` is a signal. */
export const asksPrivacy = (headers: Headers) => headers.get("sec-gpc") === "1";

/** This request's privacy choices. Never call it inside a `use cache` function: visitors would share one answer. */
export const choicesOf = (headers: Headers): Choices =>
  parseChoices(headers.get("cookie") ?? "", { secure: choicesSecure(), gpc: asksPrivacy(headers) });
