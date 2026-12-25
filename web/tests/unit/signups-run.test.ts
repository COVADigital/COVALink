import { notFound } from "next/navigation";
import { beforeEach, expect, it, vi } from "vitest";

const { live, services, error } = vi.hoisted(() => ({ live: vi.fn(), services: vi.fn(), error: vi.fn() }));
vi.mock("@/features/profiles/public", () => ({ getLiveProfileById: live, getPublishedDocument: async () => ({}) }));
vi.mock("@/app/[handle]/page-services", () => ({ loadPageServices: services }));
vi.mock("@/lib/logger", () => ({ logger: { error } }));

import { signupsRun } from "@/app/dashboard/profiles/[id]/audience/signups-run";

beforeEach(() => {
  vi.clearAllMocks();
  live.mockResolvedValue({ id: "p1" });
  services.mockResolvedValue({ signupsLive: true });
});

it("follows the published page's own answer", async () => {
  expect(await signupsRun("p1")).toBe(true);
  services.mockResolvedValue({ signupsLive: false });
  expect(await signupsRun("p1")).toBe(false);
  live.mockResolvedValue(null);
  expect(await signupsRun("p1")).toBe(false);
  expect(error).not.toHaveBeenCalled();
});

it("counts an error as not ready and logs it, so the contacts still load", async () => {
  const err = new Error("connection refused");
  live.mockRejectedValueOnce(err);
  expect(await signupsRun("p1")).toBe(false);
  services.mockRejectedValueOnce(err);
  expect(await signupsRun("p1")).toBe(false);
  expect(error).toHaveBeenCalledTimes(2);
  expect(error).toHaveBeenCalledWith({ err, profileId: "p1" }, expect.any(String));
});

it("passes on Next.js's own control-flow errors", async () => {
  services.mockImplementationOnce(async () => notFound());
  await expect(signupsRun("p1")).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  expect(error).not.toHaveBeenCalled();
});
