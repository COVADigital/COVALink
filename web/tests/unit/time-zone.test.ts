import { describe, expect, it } from "vitest";
import { fromZoned, toZoned } from "@/components/editor/content/time-zone";

describe("schedule times in a time zone", () => {
  it.each([
    ["America/New_York", "2027-01-15T09:00", "2027-01-15T14:00:00.000Z"],
    ["America/New_York", "2027-07-15T09:00", "2027-07-15T13:00:00.000Z"],
    ["Asia/Kolkata", "2027-01-15T00:15", "2027-01-14T18:45:00.000Z"],
    ["Pacific/Auckland", "2027-01-01T00:00", "2026-12-31T11:00:00.000Z"],
    ["UTC", "2028-02-29T23:59", "2028-02-29T23:59:00.000Z"],
    // Either side of the hour New York skips on 14 March 2027, and after it repeats one on 7 November.
    ["America/New_York", "2027-03-14T01:59", "2027-03-14T06:59:00.000Z"],
    ["America/New_York", "2027-03-14T03:00", "2027-03-14T07:00:00.000Z"],
    ["America/New_York", "2027-11-07T02:00", "2027-11-07T07:00:00.000Z"],
  ])("%s %s is %s, and reads back the same", (zone, text, iso) => {
    expect(fromZoned(text, zone)).toBe(iso);
    expect(toZoned(iso, zone)).toBe(text);
  });

  it.each([
    ["America/New_York", "2027-03-14T02:30", "2027-03-14T07:30:00.000Z"],
    ["Europe/Berlin", "2027-03-28T02:30", "2027-03-28T01:30:00.000Z"],
  ])("moves a time the clocks skip in %s forward", (zone, text, iso) => {
    expect(fromZoned(text, zone)).toBe(iso);
  });

  it.each([
    ["America/New_York", "2027-11-07T01:30", "2027-11-07T05:30:00.000Z"],
    ["Europe/Berlin", "2027-10-31T02:30", "2027-10-31T00:30:00.000Z"],
  ])("takes the first of a time the clocks repeat in %s", (zone, text, iso) => {
    expect(fromZoned(text, zone)).toBe(iso);
  });

  it("treats an empty or unreadable time as none", () => {
    for (const text of ["", "soon", "2027-13-40T00:00"]) expect(fromZoned(text, "UTC")).toBe("");
    for (const iso of ["", "soon"]) expect(toZoned(iso, "UTC")).toBe("");
  });
});
