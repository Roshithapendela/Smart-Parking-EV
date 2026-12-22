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
import { sandbox } from "./stripe-fixture.js";
import { checkout, settle, query } from "../src/services/stripe.js";
delete process.env.DATABASE_URL;
delete process.env.BREVO_API_KEY;
process.env.PARKING_DATA_DIR = "memory://";
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
let browser;
try {
  const login = {
    email: "driver@example.test",
    name: "Taylor",
    password: randomUUID(),
  };
  const driver = await createAccount(login);
  await verifiedFixture();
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
          "../../frontend/screenshots/billing/" + name + ".png",
          import.meta.url,
        ),
      ),
      animations: "disabled",
    });
  }
  const path = "http://127.0.0.1:" + server.address().port + "/#/";
  const operator = {
    name: "Demo Operator",
    email: "operator@example.test",
    password: randomUUID(),
  };
  await createAccount(operator, "ADMIN");
  page.setDefaultTimeout(12000);
  const field = (name) =>
    [
      "Preferred connector",
      "EV connector",
      "Fuel type",
      "Saved vehicle",
    ].includes(name)
      ? page.getByRole("combobox", { name, exact: true })
      : page.getByLabel(name, { exact: true });
  async function signIn(user) {
    await page.goto(path + (user===operator?"admin/login":"login"));
    await field("Email").fill(user.email);
    await field("Password").fill(user.password);
    await btn("Sign in").click();
  }
  const fake = sandbox(app);
  process.env.APP_ORIGIN = path.split("/#")[0];
  const now = Math.floor(Date.now() / 1000);
  await engine("slot", ["A12", 1, 8000, false]);
  await engine("slot", ["E02", 1, 5000, true]);
  await engine("charger", ["Volt-02", "E02", "CCS", 50]);
  for (let i = 0; i < 4; i++) {
    await engine("book", [
      "Visit-" + i,
      "A12",
      driver.id,
      now + 7200 + i * 14400,
      now + 14400 + i * 14400,
    ]);
  }
  await engine("allocate", ["Morning", driver.id, "CCS", 15, 60, now - 4500]);
  await engine("release", ["Morning", "completed"]);
  const rows = await query("SELECT * FROM parking_bills ORDER BY invoice");
  for (const i of [0, 1, 4]) {
    await checkout(fake.client, driver, rows[i].id);
    const s = [...fake.sessions.values()].at(-1);
    fake.pay(s);
    await settle(fake.client, s.id);
    await query(
      "UPDATE parking_bills SET paid_at=now()-$1::int * interval '1 day' WHERE id=$2",
      [i, rows[i].id],
    );
  }
  await engine("cancelBooking", ["Visit-1"]);
  await signIn(login);
  await btn("Billing").click();
  await page.locator(".entry").first().waitFor();
  await shot("customer");
  await btn("Pay").first().click();
  await btn("Continue to Stripe").waitFor();
  await shot("checkout");
  await btn("Close").click();
  const download = page.waitForEvent("download");
  await page.locator(".entry a").first().click();
  await (
    await download
  ).saveAs(
    fileURLToPath(
      new URL(
        "../../frontend/screenshots/billing/sample-test.pdf",
        import.meta.url,
      ),
    ),
  );
  await btn("Filters").click();
  await shot("customer-mobile", 390);
  await btn("Filters").click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await btn("Details").first().click();
  await shot("statement");
  await btn("Close").click();
  await btn("Sign out").click();
  await page.waitForURL(path+"login");
  await signIn(operator);
  await btn("Revenue").click();
  await btn("Refund").click();
  await btn("Check refund").waitFor();
  const r = [...fake.refunds.values()][0];
  r.status = "succeeded";
  await btn("Check refund").click();
  await page.getByText(/Refund processed/).waitFor();
  await btn("Switch theme").click();
  await shot("revenue");
  await shot("revenue-mobile", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await btn("Weekly").click();
  await btn("Monthly").click();
  await page.locator("select[name=kind]").selectOption("charging");
  await btn("Apply filters").click();
  await page.getByText(/Transactions · 1/).waitFor();
  const csv = page.waitForEvent("download");
  await page.getByText("Export CSV").click();
  assert.match((await csv).suggestedFilename(), /csv$/);
  assert.deepEqual(errors, []);
  console.log(
    "PASS customer billing, PDF, dashboard, mobile widths, refund reconciliation and filtered CSV",
  );
} finally {
  closeStreams();
  await browser?.close();
  server.close();
  await closeEngine();
}
