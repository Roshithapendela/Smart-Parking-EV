import {verifiedFixture} from "../scripts/verified-fixture.js";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { app } from "../src/app.js";
import { closeEngine } from "../src/services/engine.js";
import { closeStreams } from "../src/routes/streams.js";
import { createAccount } from "../src/services/accounts.js";
delete process.env.DATABASE_URL;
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
  await createAccount(login);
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
          "../../frontend/screenshots/members/" + name + ".png",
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
  await signIn(login);
  await btn("My profile").click();
  await field("Name").fill("Taylor Park");
  await field("Phone number").fill("+12025550123");
  await field("Preferred connector").selectOption("CCS2");
  await btn("Save profile").click();
  await page.getByText("Profile updated").waitFor();
  await shot("profile");
  await btn("My Garage").click();
  for (const [plate, brand, model, colour, fuel] of [
    ["PV1234", "Kia", "EV6", "Silver", "Electric"],
    ["PV6789", "Honda", "City", "Blue", "Petrol"],
  ]) {
    await btn("Add vehicle").click();
    for (const [k, v] of Object.entries({
      "Registration number": plate,
      Brand: brand,
      Model: model,
      Colour: colour,
    }))
      await field(k).fill(v);
    await field("Fuel type").selectOption(fuel);
    if (fuel === "Electric") await field("EV connector").selectOption("CCS2");
    await btn("Save vehicle").click();
    await page.getByText(plate, { exact: true }).waitFor();
  }
  await shot("garage");
  await btn("Switch theme").click();
  await shot("garage-mobile", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await btn("My reservations").click();
  await btn("Book slot").click();
  await field("Saved vehicle").selectOption({ index: 1 });
  await btn("Close").click();
  await btn("EV charging").click();
  await btn("Start charging").click();
  await field("Saved vehicle").selectOption({ index: 1 });
  assert.equal(
    await page.locator("dialog select[name=connector]").inputValue(),
    "CCS2",
  );
  await btn("Close").click();
  await btn("My Garage").click();
  await btn("Edit").first().click();
  await field("Model").fill("EV6 GT");
  await btn("Save vehicle").click();
  await page.getByText("Kia EV6 GT").waitFor();
  await btn("Remove").first().click();
  await page.getByText("Kia EV6 GT").waitFor({ state: "hidden" });
  await btn("My profile").click();
  await field("Current password").fill(login.password);
  await field("New password").fill(randomUUID());
  await btn("Change password").click();
  await btn("Sign in").waitFor();
  let token;
  app.locals.sendReset = (_, value) => {
    token = value;
  };
  await page.getByText("Forgot password?").click();
  await field("Email").fill(login.email);
  await btn("Send reset link").click();
  await page.getByText(/check your email/).waitFor();
  assert.ok(token);
  await page.goto(path + "reset/" + token);
  const nextPassword=randomUUID();
  await field("New password").fill(nextPassword);
  await field("Confirm password").fill(nextPassword);
  await btn("Reset password").click();
  await btn("Sign in").waitFor();
  await signIn(operator);
  await btn("User management").click();
  await page.getByText("Taylor Park").waitFor();
  await shot("users");
  await field("Name or email").fill("Taylor");
  await btn("Search accounts").click();
  await btn("Deactivate").click();
  await btn("Activate").click();
  await btn("Deactivate").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS account profile, garage, booking and charging selectors, reset, account search and status controls",
  );
} finally {
  closeStreams();
  await browser?.close();
  server.close();
  await closeEngine();
}
