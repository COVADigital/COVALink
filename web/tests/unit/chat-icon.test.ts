import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.fn();
vi.mock("@/features/media/storage", () => ({ mediaStorage: () => ({ read }) }));
vi.mock("@/features/profiles/public", () => ({
  getLiveProfileById: async () => ({ id: "p" }),
  getPublishedDocument: async () => ({ header: { avatarUrl: "/media/00000000-0000-4000-8000-000000000001.webp" } }),
}));

const { chatIcon } = await import("@/features/messaging/app-icon");
const PROFILE = "00000000-0000-4000-8000-0000000000aa";

describe("a saved chat's icon", () => {
  beforeEach(() => read.mockReset());

  it("doesn't keep the default icon after the picture failed to load, so the next request tries again", async () => {
    read.mockRejectedValueOnce(new Error("disk busy"));
    const first = await chatIcon(PROFILE, 192);
    expect(first.stored).toBe(false);

    const red = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#ff0000" } }).png().toBuffer();
    read.mockResolvedValue(red);
    const second = await chatIcon(PROFILE, 192);
    expect(second.stored).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    const { dominant } = await sharp(second.png).stats();
    expect(dominant.r).toBeGreaterThan(200);

    await chatIcon(PROFILE, 192);
    expect(read).toHaveBeenCalledTimes(2); // a drawn picture is kept
  });
});
