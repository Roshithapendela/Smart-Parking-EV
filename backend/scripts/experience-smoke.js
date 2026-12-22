import {verifiedFixture} from "../scripts/verified-fixture.js";
import { randomBytes } from "node:crypto";
import { createAccount } from "../src/services/accounts.js";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { app } from "../src/app.js";
import { engine, closeEngine } from "../src/services/engine.js";
delete process.env.DATABASE_URL;
process.env.PARKING_DATA_DIR = "memory://";
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
let browser;
try {
  const password = randomBytes(24).toString("hex");
  const email = "demo@example.test";
  await createAccount({ name: "Taylor", email, password }, "CUSTOMER");
  await verifiedFixture();
  const now = Math.floor(Date.now() / 1000);
  for (const id of [
    "A01",
    "A02",
    "A03",
    "A04",
    "A05",
    "A06",
    "B01",
    "B02",
    "B03",
    "B04",
    "B05",
    "B06",
    "C01",
    "D01",
  ]) {
    await engine("slot", [
      id,
      id === "D01" ? 2 : 1,
      250,
      ["A03", "B02", "B05"].includes(id),
    ]);
    if (["A01", "A05", "B03", "B06"].includes(id))
      await engine("availability", [id, false]);
  }
  await engine("maintenance", ["A06", true]);
  await engine("book", ["private", "B04", "other", now - 600, now + 600]);
  await engine("charger", ["EV-01", "A03", "CCS", 50]);
  await engine("charger", ["EV-02", "B02", "Type2", 30]);
  await engine("charger", ["EV-03", "B05", "NACS", 70]);
  await engine("allocate", ["01", "other", "Type2", 20, 12, now]);
  await engine("enqueue", ["Earlier", "other", "Type2", 20, 12]);
  browser = await chromium.launch(
    process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : { channel: "msedge" },
  );
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1050 },
  });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401"))
      errors.push(msg.text());
  });
  page.on("dialog", (d) => d.accept());
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const nav = (name) =>
    page.locator("nav").getByRole("button", { name, exact: true }).click();
  async function capture(name, mobile = false) {
    await page.setViewportSize(
      mobile ? { width: 390, height: 844 } : { width: 1440, height: 1050 },
    );
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name + " overflow",
    );
    if (process.env.PARKVOLT_MAP_SHOTS)
      await page.screenshot({
        path: process.env.PARKVOLT_MAP_SHOTS + "/" + name + ".png",
        animations: "disabled",
        fullPage: true,
      });
  }
  await page.goto("http://127.0.0.1:" + server.address().port + "/#/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await btn("Sign in").click();
  await nav("EV charging");
  async function request(name, id) {
    await btn(name).click();
    const form = page.getByRole("form", { name });
    await form.locator("[name=id]").fill(id);
    await form.locator("[name=power]").fill("40");
    await form.locator("[name=energy]").fill("20");
    await form.getByRole("button").click();
  }
  await request("Start charging", "Charge-01");
  await btn("End session").waitFor();
  await capture("charging");
  await capture("charging-mobile", true);
  await page.setViewportSize({ width: 1440, height: 1050 });
  const start = Date.now();
  await nav("Parking layout");
  await btn("A03 · Charging").waitFor();
  console.log("Layout navigation ms", Date.now() - start);
  assert.equal(await page.locator(".space").count(), 12);
  await capture("map-light");
  await btn("Switch theme").click();
  await capture("map-dark");
  await capture("map-mobile", true);
  await btn("Pan right").click();
  await btn("Zoom in").click();
  assert.equal(await btn("Reset zoom").innerText(), "125%");
  await btn("Reset zoom").click();
  await page.setViewportSize({ width: 1440, height: 1050 });
  await btn("Next").click();
  await btn("C01 · Available").waitFor();
  await page.getByLabel("Parking floor").selectOption("2");
  await btn("D01 · Available").waitFor();
  await page.getByLabel("Parking floor").selectOption("1");
  await btn("B04 · Reserved").click();
  assert.equal(await page.getByText("private").count(), 0);
  await page.keyboard.press("Escape");
  await btn("A02 · Available").press("Enter");
  await btn("Reserve").waitFor();
  await capture("drawer");
  await btn("Reserve").click();
  const form = page.getByRole("form", { name: "Book slot" });
  await form.locator("[name=id]").fill("From-map");
  await form.locator("[name=start]").fill("2033-03-01T09:00");
  await form.locator("[name=end]").fill("2033-03-01T10:00");
  await form.getByRole("button").click();
  await page.getByText(/Reservation From-map confirmed for A02/).waitFor();
  await engine("availability", ["A01", true]);
  await btn("Refresh").click();
  await btn("A01 · Available").waitFor();
  await engine("availability", ["A01", false]);
  await btn("Refresh").click();
  await btn("A01 · Occupied").waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await page
      .locator(".paint i")
      .first()
      .evaluate((e) => getComputedStyle(e).animationName),
    "none",
  );
  await nav("My waiting requests");
  await request("Join queue", "Request-02");
  await page.getByText("#2", { exact: true }).waitFor();
  await capture("queue");
  await nav("EV charging");
  await btn("End session").click();
  await page.getByText(/No active sessions/).waitFor();
  await nav("My waiting requests");
  await page.getByText("#2", { exact: true }).waitFor();
  await engine("dispatch", [Math.floor(Date.now() / 1000)]);
  await btn("Refresh").click();
  await page.getByText(/Request Request-02 allocated/).waitFor();
  await btn("View session").click();
  await btn("End session").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS map, privacy, booking, transitions, active session, queue, themes, responsive and reduced motion",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await closeEngine();
}
