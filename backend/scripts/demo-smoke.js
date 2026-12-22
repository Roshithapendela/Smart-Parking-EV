import {verifiedFixture} from "../scripts/verified-fixture.js";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import {
  generateDemoData,
  scenarios,
} from "../../frontend/src/mocks/generateDemoData.js";
import { seedDemo, verifyRecovery } from "../src/services/demo.js";
import { createAccount } from "../src/services/accounts.js";
import { closeEngine, engine } from "../src/services/engine.js";
delete process.env.DATABASE_URL;
process.env.PARKVOLT_ISOLATED_DEMO = "yes";
process.env.PARKING_DATA_DIR = mkdtempSync(join(tmpdir(), "pv10-"));
const { app } = await import("../src/app.js");
const root = fileURLToPath(new URL("../../frontend/", import.meta.url));
let server, browser, vite;
const password = randomBytes(24).toString("hex");
let url;
const errors = [];
async function open() {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1080 },
  });
  page.setDefaultTimeout(25000);
  page.setDefaultNavigationTimeout(90000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("dialog", (d) => d.accept());
  return page;
}
const button = (p, name) => p.getByRole("button", { name, exact: true });
const nav = (p, name) => button(p.locator("nav"), name).click();
async function shot(p, name, width = 1440) {
  await p.setViewportSize({ width, height: width < 600 ? 844 : 1080 });
  await p.evaluate(() => document.fonts.ready);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + " overflow",
  );
  await p.screenshot({
    path: root + "screenshots/demo/" + name + ".png",
    fullPage: true,
    animations: "disabled",
  });
}
async function listen() {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port;
}
async function login(email,admin=false) {
  const p = await open();
  await p.goto(url + (admin?"/#/admin/login":"/#/login"));
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password", { exact: true }).fill(password);
  await button(p, "Sign in").click();
  await button(p, "Parking layout").waitFor();
  await p
    .getByText(/Demo Mode/)
    .first()
    .waitFor();
  return p;
}
async function post(p, path, data) {
  const res = await p.request.post(url + "/api/" + path, {
    data,
    headers: { "X-Parking-Request": "1" },
  });
  return res.status();
}
async function mock() {
  const { createServer } =
    await import("../../frontend/node_modules/vite/dist/node/index.js");
  process.env.VITE_DEMO_MODE = "true";
  vite = await createServer({ root, server: { host: "127.0.0.1", port: 0 } });
  await vite.listen();
  const p = await open();
  const requests = [];
  p.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) requests.push(r.url());
  });
  await p.goto(vite.resolvedUrls.local[0], { waitUntil: "domcontentloaded" });
  await p
    .getByText(/Demo Mode/)
    .first()
    .waitFor();
  await nav(p, "Analytics");
  await p.getByText("Weekly activity").waitFor();
  await nav(p, "Parking management");
  await p.getByRole("cell").first().waitFor();
  await nav(p, "Parking layout");
  await p.locator(".space").first().waitFor();
  assert.equal(
    await p.getByLabel("Parking floor").locator("option").count(),
    5,
  );
  for (const scenario of scenarios.slice(1)) {
    await Promise.all([
      p.waitForEvent("load"),
      p.getByLabel("Scenario").selectOption(scenario),
    ]);
    await nav(p, "Parking layout");
    await p.locator(".space").first().waitFor();
    if (scenario === "Empty")
      assert.equal(await p.locator(".space.Available").count(), 12);
  }
  await Promise.all([
    p.waitForEvent("load"),
    p.getByLabel("Scenario").selectOption("Normal"),
  ]);
  await Promise.all([
    p.waitForEvent("load"),
    p.getByLabel("Demo persona").selectOption({ index: 1 }),
  ]);
  await nav(p, "EV charging");
  await button(p, "End session").waitFor();
  await shot(p, "mock-charging");
  await nav(p, "My reservations");
  await p.getByLabel("Reservation calendar").waitFor();
  await nav(p, "My waiting requests");
  await p.getByText("No pending requests.").waitFor();
  assert.deepEqual(requests, []);
  await p.close();
  console.log(
    "PASS six mock scenarios, customer navigation and no backend requests",
  );
}
async function seeded() {
  const data = generateDemoData();
  assert.ok(await seedDemo(data, password));
  await verifiedFixture();
  assert.equal(await seedDemo(data, password), false);
  await verifyRecovery(data);
  const email = "operator@example.com";
  await createAccount({ email, password, name: "Demo operator" }, "ADMIN");
  await listen();
  const driver = await login(data.users[0].email);
  const admin = await login(email,true);
  await nav(driver, "Parking layout");
  await driver.getByLabel("Parking floor").selectOption("2");
  await driver.locator(".space[aria-label^=TP02]").first().waitFor();
  await driver.getByText("Entry", { exact: true }).first().waitFor();
  await shot(driver, "floor-light");
  await button(driver, "Switch theme").click();
  await shot(driver, "floor-dark");
  await shot(driver, "floor-tablet", 768);
  await shot(driver, "floor-mobile", 390);
  await driver.setViewportSize({ width: 1440, height: 1080 });
  const bay = driver.locator(".space.Available").first();
  const slot = (await bay.getAttribute("aria-label")).split(" ")[0];
  await bay.click();
  await button(driver, "Reserve").click();
  const form = driver.getByRole("form", { name: "Book slot" });
  await form.locator("[name=id]").fill("DEMO-BOOK");
  await form.locator("[name=start]").fill("2034-04-01T10:00");
  await form.locator("[name=end]").fill("2034-04-01T11:00");
  await form.getByRole("button").click();
  await driver.getByText(/Reservation DEMO-BOOK confirmed/).waitFor();
  await nav(admin, "Parking management");
  await admin.getByRole("cell").first().waitFor();
  await nav(admin, "Reservations");
  await admin.getByLabel("Reservation calendar").fill("2034-04-01");
  await admin.getByText("DEMO-BOOK", { exact: true }).waitFor();
  const target = { slot, start: 2100000000, end: 2100003600 };
  assert.deepEqual(
    (
      await Promise.all(
        ["A", "B"].map((id) => post(driver, "reservations", { ...target, id })),
      )
    ).sort(),
    [200, 409],
  );
  await nav(driver, "EV charging");
  await button(driver, "End session").click();
  await driver.getByText(/No active sessions/).waitFor();
  await nav(admin, "Waiting queue");
  await button(admin, "Assign available chargers").click();
  await admin.getByText(/Request TP-Q-001 allocated/).waitFor();
  await shot(admin, "queue");
  const request = { connector: "NACS", power: 50, energy: 15 };
  const ids = Array.from({ length: 5 }, (_, i) => "RACE-" + i);
  const results = await Promise.all(
    ids.map((id) => post(driver, "charging/allocate", { ...request, id })),
  );
  assert.deepEqual(results.sort(), [200, 200, 200, 200, 409]);
  await button(driver, "Refresh").click();
  await button(driver, "End session").waitFor();
  await driver.locator(".evScene .vehicle").waitFor();
  const live = await driver.getByLabel("Session", { exact: true }).inputValue();
  const races = (await engine("getSessions")).sessions.filter((s) =>
    ids.includes(s.id),
  );
  assert.equal(new Set(races.map((s) => s.slot)).size, 4);
  const released = races.find((s) => s.id === live).slot;
  await button(driver, "End session").click();
  await driver.getByText("Changes saved.").first().waitFor();
  await nav(driver, "Parking layout");
  const floor = data.slots.find((s) => s.id === released).floor;
  await driver.getByLabel("Parking floor").selectOption(String(floor));
  await button(driver, released + " · Available").waitFor();
  await nav(admin, "Analytics");
  await admin.getByText("Weekly activity").waitFor();
  await admin.getByText("Peak hours").waitFor();
  await admin.getByText("Seeded queue allocations").waitFor();
  await shot(admin, "analytics");
  const state = await engine("state");
  assert.equal(
    await admin
      .locator(".bar")
      .filter({ hasText: "Active charging sessions" })
      .locator("progress")
      .getAttribute("value"),
    String(state.sessions.filter((r) => r.status === "active").length),
  );
  assert.equal(state.waiting.length, 7);
  assert.ok(
    state.sessions.some((s) => s.id === "TP-Q-001" && s.status === "active"),
  );
  assert.equal(state.bookings.length, data.bookings.length + 2);
  await driver.close();
  await admin.close();
  await new Promise((r) => server.close(r));
  server = null;
  await closeEngine();
  await listen();
  await verifyRecovery(state);
  const again = await login(data.users[0].email);
  await nav(again, "My reservations");
  await again.getByLabel("Reservation calendar").fill("2034-04-01");
  await again.getByText("DEMO-BOOK", { exact: true }).waitFor();
  console.log(
    "PASS seeded login, booking, operator calendar, allocation, dispatch, release, analytics, restart and contention",
  );
}
try {
  browser = await chromium.launch(
    process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : { channel: "msedge" },
  );
  if (!process.argv.includes("--seeded")) await mock();
  if (!process.argv.includes("--mock")) await seeded();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await vite?.close();
  if (server) await new Promise((r) => server.close(r));
  await closeEngine();
}
