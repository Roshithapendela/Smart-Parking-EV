import {verifiedFixture} from "../scripts/verified-fixture.js";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { app } from "../src/app.js";
import { engine, closeEngine } from "../src/services/engine.js";
import { closeStreams } from "../src/routes/streams.js";
import { createAccount } from "../src/services/accounts.js";
delete process.env.DATABASE_URL;
process.env.PARKING_DATA_DIR = "memory://";
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  const login = {
    email: "driver@example.com",
    name: "Taylor",
    password: randomUUID(),
  };
  const driver = await createAccount(login);
  await verifiedFixture();
  const now = Math.floor(Date.now() / 1000);
  for (let i = 1; i <= 12; i++)
    await engine("slot", [
      "A" + String(i).padStart(2, "0"),
      1,
      225,
      i === 3 || i === 5,
    ]);
  for (const id of ["A02", "A08", "A11"])
    await engine("availability", [id, false]);
  await engine("maintenance", ["A06", true]);
  await engine("charger", ["CCS-03", "A03", "CCS", 60]);
  await engine("charger", ["AC-05", "A05", "Type2", 22]);
  await engine("allocate", ["Evening", driver.id, "CCS", 50, 22, now - 1000]);
  await engine("allocate", ["Morning", driver.id, "Type2", 20, 5, now - 1500]);
  await engine("book", ["Arrival", "A04", driver.id, now - 10, now + 900]);
  await engine("book", ["Visit", "A07", driver.id, now + 480, now + 3800]);
  await engine("tick");
  browser = await chromium.launch(
    process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : { channel: "msedge" },
  );
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const btn = (name) => page.getByRole("button", { name, exact: true });
  async function shot(name, width = 1440) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name,
    );
    await page.screenshot({
      path: fileURLToPath(
        new URL(
          "../../frontend/screenshots/lifecycle/" + name + ".png",
          import.meta.url,
        ),
      ),
      animations: "disabled",
    });
  }
  await page.goto("http://127.0.0.1:" + server.address().port + "/#/login");
  await page.getByLabel("Email").fill(login.email);
  await page.getByLabel("Password", { exact: true }).fill(login.password);
  await btn("Sign in").click();
  await btn("Parking layout").click();
  await btn("A01 · Available").waitFor();
  await engine("availability", ["A01", false]);
  await btn("A01 · Occupied").waitFor();
  closeStreams();
  await engine("availability", ["A01", true]);
  await btn("A01 · Available").waitFor({ timeout: 15000 });
  await btn("My reservations").click();
  await btn("Check in").click();
  await btn("Check in").waitFor({ state: "hidden" });
  await page
    .getByText(/Checked in · ends in/)
    .first()
    .waitFor();
  await shot("reservations");
  await btn("EV charging").click();
  await page.getByLabel("Session", { exact: true }).selectOption("Evening");
  await page.getByText("Estimated time remaining").waitFor();
  await btn("Switch theme").click();
  await shot("charging");
  await page.getByLabel("Session", { exact: true }).selectOption("Morning");
  await page.getByText("Overdue by").waitFor();
  await shot("overdue-mobile", 390);
  const bell = page.locator(".inboxBell");
  await bell.click();
  await page.getByText(/Estimated finish passed/).waitFor();
  await shot("inbox-mobile", 390);
  await page.getByRole("button", { name: /Mark Morning/ }).click();
  await page
    .getByRole("button", { name: /Mark Morning/ })
    .waitFor({ state: "hidden" });
  await btn("Close").click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await btn("Switch theme").click();
  await btn("Parking layout").click();
  await btn("A04 · Occupied · Reserved").waitFor();
  await engine("tick", [now + 905]);
  await btn("A04 · Available").waitFor();
  await bell.click();
  await page.getByText(/Reservation Arrival completed/).waitFor();
  await shot("notifications");
  assert.deepEqual(errors, []);
  console.log(
    "PASS automatic layout refresh, forced SSE reconnect, check-in and completion, timers, inbox, mobile and desktop",
  );
} finally {
  await browser?.close();
  closeStreams();
  await new Promise((r) => server.close(r));
  await closeEngine();
}
