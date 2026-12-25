import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { BlockConfig } from "@/features/blocks/definitions";
import { env } from "@/lib/env";

/**
 * The proof that a visitor unlocked a pre-save, so `/go` can open its services one by one. It is signed with the
 * server's secret, expires, and stops working when the block's lock changes. Nothing is stored.
 */
export const PASS_SECONDS = 3600;

type Locked = { id: string; config: Pick<BlockConfig<"presave">, "lock" | "lockSecret" | "lockAge"> };

function sign(profileId: string, { id, config }: Locked, expires: number) {
  // A key of its own, so a pass can't be confused with anything else signed with the server's secret.
  const key = createHmac("sha256", env().BETTER_AUTH_SECRET).update("covalink:unlock-pass").digest();
  return createHmac("sha256", key)
    .update(JSON.stringify([profileId, id, expires, config.lock, config.lockSecret ?? "", config.lockAge ?? ""]))
    .digest("base64url");
}

export function issuePass(profileId: string, block: Locked, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + PASS_SECONDS;
  return `${expires}.${sign(profileId, block, expires)}`;
}

export function hasPass(pass: string | null, profileId: string, block: Locked, now = Date.now()): boolean {
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(pass ?? "");
  if (!match || Number(match[1]) * 1000 < now) return false;
  return timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(profileId, block, Number(match[1]))));
}
