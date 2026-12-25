import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * The preview's sizes (phone, tablet, computer), how View as moves them, and the
 * wide layout the public page and the preview share. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Vera Viewsize", email: "preview-size-owner@example.com", password: "preview-size-password-123" };
const HANDLE = "previewsizepage";
let ip = 0;
const nextIp = () => `198.51.154.${++ip}`;
let editorUrl = "";

const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const link = (n: number, title: string, rules?: unknown[]) => ({ id: id(n), type: "link", version: rules ? 3 : 2, visible: true, config: { title, url: `https://example.com/${n}`, ...(rules && { rules }) } });
const BLOCKS = [
  link(1, "Not for tablets", [{ on: "device", op: "is", values: "tablet", then: "hide", title: "", url: "" }]),
  ...Array.from({ length: 16 }, (_, i) => link(i + 2, `Link ${i + 2}`)),
];

/** Guarded access to the E2E database (same checks as global-setup.ts). */
async function withDb<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const fileEnv: Record<string, string> = {};
  config({ path: ".env", quiet: true, processEnv: fileEnv });
  const { url } = assertTestDatabaseUrl(process.env.E2E_DATABASE_URL ?? fileEnv.E2E_DATABASE_URL, { devDatabaseUrl: fileEnv.DATABASE_URL ?? process.env.DATABASE_URL });
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await assertTestDatabaseMarker(sql, new URL(url).pathname.slice(1));
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto(`${baseURL}/dashboard/profiles`);
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Sizes");
  await page.locator("#displayName").fill("Vera");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await withDb((sql) => sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(BLOCKS as never)}) where id = ${editorUrl.split("/").pop()!}`);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await page.setViewportSize({ width: 1440, height: 1000 });
});

async function open(page: Page) {
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
}
const preview = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true });
const sizeButton = (page: Page) => page.getByRole("button", { name: /^Preview size: / }).filter({ visible: true });
async function choose(page: Page, label: string) {
  await sizeButton(page).click();
  await page.getByRole("menuitemradio", { name: label }).click();
  await expect(sizeButton(page)).toHaveAccessibleName(`Preview size: ${label}`);
}
const laidOut = (page: Page) => preview(page).evaluate((el: HTMLElement) => ({ width: el.offsetWidth, drawn: el.getBoundingClientRect().width }));
const column = (page: Page) => page.locator(".pp-container").filter({ visible: true });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const hidden = (page: Page) => preview(page).getByRole("link", { name: "Not for tablets" });

test("each size lays the page out at its own width, never drawn larger than the phone", async ({ page }) => {
  await open(page);
  await expect(sizeButton(page)).toHaveAccessibleName("Preview size: Phone");
  expect(await laidOut(page)).toMatchObject({ width: 390 });
  expect((await laidOut(page)).drawn).toBeCloseTo(307, 0);
  await expect(column(page)).toHaveCSS("margin-top", "0px");
  for (const [label, width] of [["Tablet", 820], ["Computer", 1280]] as const) {
    await choose(page, label);
    const box = await laidOut(page);
    expect(box.width).toBe(width);
    expect(box.drawn / box.width).toBeLessThanOrEqual(0.7873);
    // The wide layout follows the page's width: the window is 1440 wide throughout.
    await expect(column(page)).toHaveCSS("margin-top", "34px");
    expect(await fits(page)).toBe(true);
    // The buttons beside it keep clear of the window's edge.
    const button = (await sizeButton(page).boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(1440 - 12);
  }
  await choose(page, "Phone");
  await expect(column(page)).toHaveCSS("margin-top", "0px");
});

test("the size menu works by keyboard, hides no links and leaves the draft as it was", async ({ page }) => {
  await open(page);
  const links = await preview(page).getByRole("link").count();
  const status = await page.getByTestId("profile-status").getAttribute("data-state");
  await sizeButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "Phone" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(sizeButton(page)).toHaveAccessibleName("Preview size: Tablet");
  await expect(sizeButton(page)).toBeFocused();
  // The size and the other buttons come before the page, not after every link on it.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "View as a certain visitor" })).toBeFocused();
  // Only the layout changes: a link with a rule for tablets is still there.
  await expect(preview(page).getByRole("link")).toHaveCount(links);
  await expect(hidden(page)).toHaveCount(1);
  await expect(page.getByTestId("profile-status")).toHaveAttribute("data-state", status!);
});

test("a device chosen in View as switches the size and applies its rules; the size stays free afterwards", async ({ page }) => {
  await open(page);
  const viewAs = async (act: (dialog: ReturnType<Page["getByRole"]>) => Promise<void>) => {
    await page.getByRole("button", { name: "View as a certain visitor" }).click();
    const dialog = page.getByRole("dialog", { name: "View as…" });
    await act(dialog);
    await expect(dialog).toHaveCount(0);
  };
  await viewAs(async (dialog) => {
    await dialog.getByLabel("Device").selectOption({ label: "Tablet" });
    await dialog.getByRole("button", { name: "Apply" }).click();
  });
  await expect(sizeButton(page)).toHaveAccessibleName("Preview size: Tablet");
  await expect(hidden(page)).toHaveCount(0);
  // Said once, by "Viewing as".
  await expect(page.getByText("Draft · 1 block not shown · Viewing as Tablet")).toBeVisible();

  await choose(page, "Computer");
  await expect(hidden(page)).toHaveCount(0);
  await expect(page.getByText("Draft · Computer · 1 block not shown · Viewing as Tablet")).toBeVisible();

  // Another filter leaves the size picked since then.
  await viewAs(async (dialog) => {
    await dialog.getByLabel("Language").selectOption({ index: 1 });
    await dialog.getByRole("button", { name: "Apply" }).click();
  });
  await expect(sizeButton(page)).toHaveAccessibleName("Preview size: Computer");

  for (const size of ["Phone", "Computer"]) {
    await viewAs(async (dialog) => {
      await dialog.getByLabel("Device").selectOption({ label: size });
      await dialog.getByRole("button", { name: "Apply" }).click();
    });
    await expect(sizeButton(page)).toHaveAccessibleName(`Preview size: ${size}`);
  }

  await viewAs((dialog) => dialog.getByRole("button", { name: "Reset" }).click());
  await expect(sizeButton(page)).toHaveAccessibleName("Preview size: Computer");
  await viewAs(async (dialog) => {
    await dialog.getByLabel("Language").selectOption({ index: 1 });
    await dialog.getByRole("button", { name: "Apply" }).click();
  });
  await expect(sizeButton(page)).toHaveAccessibleName("Preview size: Computer");
});

test("the preview scrolls by wheel and keyboard without a scroll bar", async ({ page }) => {
  await open(page);
  for (const label of ["Phone", "Tablet", "Computer"]) {
    await choose(page, label);
    const pane = preview(page);
    const top = () => pane.evaluate((el) => el.scrollTop);
    await pane.evaluate((el) => (el.scrollTop = 0));
    expect(await pane.evaluate((el: HTMLElement) => [getComputedStyle(el).scrollbarWidth, el.offsetWidth - el.clientWidth])).toEqual(["none", 0]);
    await pane.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(top, label).toBeGreaterThan(0);
    await pane.evaluate((el) => (el.scrollTop = 0));
    await pane.focus();
    await page.keyboard.press("PageDown");
    await expect.poll(top, label).toBeGreaterThan(0);
  }
});

test("the block being edited comes into view at computer size", async ({ page }) => {
  // Short enough that the last link starts below the fold.
  await page.setViewportSize({ width: 1440, height: 700 });
  await open(page);
  await choose(page, "Computer");
  await page.getByRole("button", { name: /^Edit Link: Link 17 / }).click();
  await expect(preview(page).locator("[data-editor-selected]")).toBeInViewport({ ratio: 0.9 });
  expect(await preview(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
});

test("no page overflows sideways, on wide and narrow windows", async ({ page }) => {
  for (const [width, height] of [[1200, 800], [1440, 1000], [800, 1000], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await open(page);
    // Below 75rem the preview takes its turn: a Preview button on phones, a view switch on tablets.
    if (width < 1200) await page.getByRole("button", { name: "Preview", exact: true }).filter({ visible: true }).click();
    for (const label of ["Tablet", "Computer", "Phone"]) {
      await choose(page, label);
      expect(await fits(page), `${label} at ${width}`).toBe(true);
      if (label !== "Phone") {
        const box = await laidOut(page);
        expect(box.drawn, `${label} at ${width}`).toBeLessThanOrEqual(width);
      }
    }
  }
});

test("the public page is a column on a computer and unchanged on a phone", async ({ page, browser }) => {
  await open(page);
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");
  for (const [width, margin, radius] of [[1280, "34px", "24px"], [390, "0px", "0px"]] as const) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
    const visitor = await context.newPage();
    await visitor.goto(new URL(`/${HANDLE}`, editorUrl).toString());
    await expect(column(visitor)).toHaveCSS("margin-top", margin);
    await expect(column(visitor)).toHaveCSS("border-top-left-radius", radius);
    expect((await column(visitor).boundingBox())!.width).toBe(width === 390 ? 390 : 496);
    expect(await fits(visitor)).toBe(true);
    // Dialogs still cover the window, not just the column.
    await visitor.getByRole("button", { name: "Share this page" }).click();
    const sheet = (await visitor.getByRole("dialog", { name: "Share this page" }).boundingBox())!;
    expect(Math.abs(sheet.x + sheet.width / 2 - width / 2)).toBeLessThan(2);
    expect(Math.abs(sheet.y + sheet.height / 2 - 422)).toBeLessThan(2);
    await visitor.keyboard.press("Escape");
    // Paper gets the plain page.
    await visitor.emulateMedia({ media: "print" });
    await expect(column(visitor)).toHaveCSS("margin-top", "0px");
    await context.close();
  }
});

/** What the wide page is drawn with: the backdrop is the root's, the column carries the same background. */
const layers = (page: Page) =>
  page.locator(".pp-root").filter({ visible: true }).evaluate((root) => {
    const css = (el: Element, part?: string) => getComputedStyle(el, part);
    const col = root.querySelector(".pp-container")!;
    const bg = (s: CSSStyleDeclaration) => [s.backgroundColor, s.backgroundImage];
    return { root: bg(css(root)), column: bg(css(col)), photo: css(root, "::before").backgroundImage, tint: css(root, "::after").content, blur: css(root, "::after").backdropFilter, picture: css(col, "::before").backgroundImage, moves: css(col).animationName, state: css(col).animationPlayState };
  });

test("every kind of background fills the column and its backdrop, and only pictures are blurred again", async ({ page }) => {
  const color = { color: "#ffffff", gradientTo: "#dbeafe", gradientAngle: 180, overlayOpacity: 0 };
  const media = "/media/00000000-0000-4000-8000-000000000999.webp";
  const cases = {
    solid: { ...color, type: "solid" },
    gradient: { ...color, type: "gradient" },
    animated: { ...color, type: "gradient", animate: true },
    pattern: { ...color, type: "pattern", pattern: "grid" },
    image: { ...color, type: "image", imageUrl: media, overlayOpacity: 0.6 },
    blur: { ...color, type: "blur", overlayOpacity: 0.6 },
  };
  const profile = editorUrl.split("/").pop()!;
  for (const [name, background] of Object.entries(cases)) {
    await withDb((sql) => sql`update profiles set draft = jsonb_set(jsonb_set(draft, '{theme,background}', ${sql.json(background)}), '{header,avatarUrl}', ${sql.json(media)}) where id = ${profile}`);
    await open(page);
    expect((await layers(page)).tint, `${name} at phone size`).toBe("none");
    await choose(page, "Computer");
    const wide = await layers(page);
    expect(wide.column, name).toEqual(wide.root);
    expect(wide.tint, name).not.toBe("none");
    expect(wide.blur, name).toBe(name === "pattern" || name === "image" ? "blur(40px)" : "none");
    if (name === "blur") expect(wide.picture).toContain(media);
    if (name !== "animated") continue;
    expect(wide.moves).toBe("pp-drift");
    expect(wide.state).toBe("running");
    await preview(page).getByLabel("Pause background animation").check();
    expect((await layers(page)).state).toBe("paused");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect((await layers(page)).moves).toBe("none");
    await page.emulateMedia({ reducedMotion: null });
  }
});

test("the header's large picture is the backdrop of a plain wide page, and no other", async ({ page }) => {
  const avatar = "/media/00000000-0000-4000-8000-000000000998.webp";
  const bannerUrl = "/media/00000000-0000-4000-8000-000000000997.webp";
  const solid = { type: "solid", color: "#050505", gradientTo: "#050505", gradientAngle: 180, overlayOpacity: 0 };
  const wallpaper = { ...solid, type: "image", imageUrl: bannerUrl, overlayOpacity: 0.6 };
  const cases = [
    { header: { layout: "hero" }, background: solid, avatar, photo: avatar },
    { header: { layout: "banner", bannerUrl }, background: solid, avatar, photo: bannerUrl },
    { header: { layout: "classic" }, background: solid, avatar, photo: null },
    { header: { layout: "cutout" }, background: solid, avatar, photo: null },
    { header: { layout: "shape", shape: "loop" }, background: solid, avatar, photo: null },
    // A wallpaper is its own backdrop, and a picture on another site never reaches the styles.
    { header: { layout: "hero" }, background: wallpaper, avatar, photo: null },
    { header: { layout: "hero" }, background: solid, avatar: "https://example.com/me.jpg", photo: null },
  ];
  for (const { header, background, avatar: avatarUrl, photo } of cases) {
    const name = `${header.layout} on ${background.type}, ${avatarUrl}`;
    await withDb((sql) => sql`
      update profiles set draft = jsonb_set(jsonb_set(jsonb_set(draft, '{theme,background}', ${sql.json(background)}), '{theme,header}', ${sql.json(header)}), '{header,avatarUrl}', ${sql.json(avatarUrl)})
      where id = ${editorUrl.split("/").pop()!}`);
    await open(page);
    expect((await layers(page)).photo, `${name} at phone size`).toBe("none");
    await choose(page, "Computer");
    const wide = await layers(page);
    if (photo) expect(wide.photo, name).toContain(photo);
    else expect(wide.photo, name).toBe("none");
    expect(wide.column, name).toEqual(wide.root);
    await expect(column(page)).toHaveCSS("margin-top", "34px");
    // The enlarged picture doesn't widen the page.
    expect(await preview(page).evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
  }
});

test("Message in the preview opens at every size and sends nothing", async ({ page }) => {
  const messaging = { enabled: true, button: true, showWelcome: true, welcome: "Ask me anything", showFaqs: false, faqs: [] };
  const block = { id: id(90), type: "message", version: 1, visible: true, config: { title: "Write to me" } };
  await withDb((sql) => sql`
    update profiles set messaging = ${sql.json(messaging)}, draft = jsonb_set(draft, '{blocks}', ${sql.json([block, ...BLOCKS] as never)})
    where id = ${editorUrl.split("/").pop()!}`);
  // Messages are drawn only where they work: a server with email (MAIL) and a verified owner.
  await withDb((sql) => sql`update users set email_verified = true where email = ${OWNER.email}`);
  const mailEditor = new URL(new URL(editorUrl).pathname, process.env.E2E_MAIL_BASE_URL!).toString();
  const sent: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/messages")) sent.push(r.url());
  });
  await page.goto(mailEditor);
  await page.locator("[data-hydrated]").waitFor();
  for (const size of ["Phone", "Tablet", "Computer"]) {
    if (size !== "Phone") await choose(page, size);
    for (const name of ["Message", "Write to me"]) {
      await preview(page).getByRole("button", { name, exact: true }).click();
      const form = page.getByRole("form", { name: "Message Vera" });
      await expect(form.getByLabel("Your message"), `${name} at ${size}`).toBeDisabled();
      await expect(form.getByRole("button", { name: "Send" })).toBeDisabled();
      // Even a submit that gets past the disabled fields goes nowhere.
      await form.evaluate((el: HTMLFormElement) => el.requestSubmit());
      await expect(form.getByRole("status")).toBeEmpty();
      await page.keyboard.press("Escape");
      await expect(form).toHaveCount(0);
    }
  }
  expect(sent).toEqual([]);
  await expect(page).toHaveURL(mailEditor);
});
