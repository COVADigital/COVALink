import { describe, expect, it } from "vitest";
import { saveSteps } from "@/app/auth/messages/[id]/save-chat";

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  ipadDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 13; SM-N986U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-N986U) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36",
  androidEdge: "Mozilla/5.0 (Linux; Android 13; SM-N986U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 EdgA/141.0.0.0",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.0.0 Mobile/15E148 Safari/604.1",
  androidFirefox: "Mozilla/5.0 (Android 13; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0",
  macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0",
  firefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0",
};

describe("the steps for saving a chat, where the browser makes no offer", () => {
  it("fit each device", () => {
    const steps = (ua: string, touch = false) => saveSteps(ua, touch).join(" ");
    expect(steps(UA.iphone)).toContain("then Share");
    expect(steps(UA.iphone)).toContain("Open as Web App");
    expect(steps(UA.ipadDesktop, true)).toContain("Add to Home Screen");
    expect(steps(UA.ipadDesktop)).toContain("Add to Dock");
    expect(steps(UA.iphoneChrome)).toContain("in the menu or the address bar");
    expect(steps(UA.android)).toContain("Add to Home screen, then Install");
    expect(steps(UA.samsung)).toContain("Add page to, then Home screen");
    expect(steps(UA.androidEdge)).toContain("Add to phone");
    expect(steps(UA.androidFirefox)).toContain("Add app to Home screen");
    expect(steps(UA.macChrome)).toContain("Install page as app");
    expect(steps(UA.edge)).toContain("Install this site as an app");
    expect(steps(UA.firefox)).toContain("Bookmark this page");
  });
});
