import { randomBytes } from "node:crypto";
import { createAccount } from "../src/services/accounts.js";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { app } from "../src/app.js";
import { closeEngine } from "../src/services/engine.js";
delete process.env.DATABASE_URL;
process.env.PARKING_DATA_DIR = "memory://";
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
let browser;
try {
  browser = await chromium.launch(
    process.env.BROWSER_PATH
      ? { executablePath: process.env.BROWSER_PATH }
      : { channel: "msedge" },
  );
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" && !msg.text().includes("401"))
      errors.push(msg.text());
  });
  async function capture(name, width) {
    await page.setViewportSize({ width, height: width < 600 ? 800 : 960 });
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name + " overflow",
    );
    if (process.env.PARKVOLT_SHOTS)
      await page.screenshot({
        path: process.env.PARKVOLT_SHOTS + "/" + name + "-" + width + ".png",
        fullPage: true,
        animations: "disabled",
      });
  }
  let confirm = true,
    snapshots = 0;
  page.on("dialog", (dialog) => (confirm ? dialog.accept() : dialog.dismiss()));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/state") snapshots++;
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const form = (title) => page.getByRole("form", { name: title, exact: true });
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.getByRole("link", { name: "Sign in" }).first().waitFor();
  for (const width of [360, 768, 1024, 1920, 1440])
    await capture("landing", width);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),"Skip to main content");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(()=>document.activeElement.id),"main");
  await button("Try the preview").click();
  await button("A03 Charging").click();
  await button("EV charging").click();
  await page.getByText("Charging preview").waitFor();
  await page.emulateMedia({reducedMotion:"reduce"});
  assert.equal(await page.locator(".sampleEV svg").nth(1).evaluate(el=>getComputedStyle(el).animationName),"none");
  await page.emulateMedia({reducedMotion:"no-preference"});
  await button("Switch theme").click();
  await capture("preview-dark",1440);
  await button("Switch theme").click();
  await page.getByRole("link", { name: "Sign in" }).first().click();
  await capture("login",390);
  await capture("login",1440);
  await page.getByRole("link",{name:"ParkVolt",exact:true}).click();
  await page.getByRole("link",{name:"Administrator Portal"}).click();
  const password = randomBytes(24).toString("hex");
  await createAccount(
    { name: "Operator", email: "operator@example.test", password },
    "ADMIN",
  );
  await page.getByLabel("Email").fill("operator@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button("Sign in").click();
  await page.getByText("Available slots", { exact: false }).first().waitFor();
  await button("Parking management").click();
  await button("Add slot").click();
  await page.getByLabel("ID", { exact: true }).fill("Browser-EV");
  await page.getByLabel("Floor", { exact: true }).fill("1");
  await page.getByLabel("Hourly rate (paise)").fill("150");
  await page.getByLabel("EV capable").check();
  await form("Add slot").getByRole("button").click();
  await page.getByRole("cell", { name: "Browser-EV", exact: true }).waitFor();
  await page.reload();
  await button("Parking management").click();
  await page.getByRole("cell", { name: "Browser-EV", exact: true }).waitFor();
  await button("Details").click();
  await page.getByRole("button", { name: "Maintenance", exact: true }).click();
  await page.getByRole("cell", { name: "Maintenance" }).waitFor();
  await button("Details").click();
  await button("Edit").click();
  const editor = form("Save Browser-EV");
  await editor.getByLabel("Hourly rate (paise)").fill("300");
  await editor.getByRole("button").click();
  await page.getByRole("cell", { name: "300", exact: true }).waitFor();
  await page.getByLabel("Search slot ID").fill("Browser-EV");
  await page.getByLabel("Filter floor").fill("1");
  await page.getByLabel("Min rate").fill("300");
  await page.getByLabel("Max rate").fill("300");
  await page
    .getByLabel("Availability", { exact: true })
    .selectOption("available");
  await button("Apply filters").click();
  await page.getByText("No records yet.").waitFor();
  await page
    .getByLabel("Availability", { exact: true })
    .selectOption("maintenance");
  await button("Apply filters").click();
  await button("Details").click();
  await page.getByRole("heading", { name: "Record details" }).waitFor();
  await button("Close").click();
  await button("Details").click();
  confirm = false;
  await button("Remove").click();
  confirm = true;
  await button("Return to service").click();
  await page.getByText("No records yet.").waitFor();
  await button("EV charging").click();
  await button("Add charger").click();
  const charger = form("Add charger");
  await charger.getByLabel("ID", { exact: true }).fill("Browser-C");
  await charger.getByLabel("Slot ID").selectOption("Browser-EV");
  await charger.getByLabel("Power (kW)").fill("20");
  await charger.getByRole("button").click();
  await button("Details").click();
  await button("Edit").click();
  const chargerEdit = form("Save Browser-C");
  await chargerEdit.getByLabel("Connector").selectOption("Type2");
  await chargerEdit.getByLabel("Power (kW)").fill("55");
  await chargerEdit.getByRole("button").click();
  await page.getByRole("cell", { name: "55", exact: true }).waitFor();
  await button("Details").click();
  // A status mutation and its SSE refresh can arrive in either order.
  const chargerUrl = "/api/chargers/Browser-C";
  const responseFor = (path, method) => page.waitForResponse(response =>
    new URL(response.url()).pathname === path && response.request().method() === method);
  const disabled = responseFor(chargerUrl + "/status", "PATCH");
  await button("Disable").click();
  assert.ok((await disabled).ok());
  await button("Disable").waitFor({state:"hidden"});
  await page.getByRole("cell", { name: "Unavailable" }).waitFor();
  const detailsResponse = responseFor(chargerUrl, "GET");
  await page.getByRole("row").filter({hasText:"Browser-C"}).getByRole("button",{name:"Details"}).click();
  assert.equal((await (await detailsResponse).json()).enabled, false);
  await button("Enable").waitFor();
  await button("Close").click();
  await page.getByLabel("Filter connector").selectOption("CCS");
  await button("Apply filters").click();
  await button("Details").waitFor({ state: "hidden" });
  await button("Reservations").click();
  await button("Book slot").click();
  const booking = form("Book slot");
  await booking.getByLabel("ID", { exact: true }).fill("Browser-R");
  await booking.getByLabel("Customer ID").fill("operator");
  await booking.getByLabel("Slot ID").selectOption("Browser-EV");
  await booking.getByLabel("Start time").fill("2030-01-01T10:00");
  await booking.getByLabel("End time").fill("2030-01-01T11:00");
  await booking.getByRole("button").click();
  await button("Details").click();
  await page.getByRole("heading", { name: "Record details" }).waitFor();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel" })
    .click();
  await page.getByRole("cell", { name: "cancelled" }).waitFor();
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.equal(snapshots, 2);
  await button("Overview").click();
  await page.getByText("Available slots").first().waitFor();
  assert.equal(snapshots, 3);
  for (const width of [360, 768, 1024, 1920, 1440])
    await capture("overview", width);
  await button("Analytics").click();
  await page.getByText("Parking occupancy").waitFor();
  await button("Engine performance").click();
  await page.getByRole("heading",{name:"Performance analytics"}).waitFor();
  await page.getByRole("heading",{name:"Storage and memory"}).waitFor();
  await page.getByRole("combobox",{name:"Algorithm",exact:true}).selectOption("ParkingService");
  await page.getByRole("combobox",{name:"Operation",exact:true}).selectOption("Edit");
  if(process.env.PARKVOLT_PERFORMANCE_SHOTS){
    for(const width of [1440,360]){
      await page.setViewportSize({width,height:960});
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:process.env.PARKVOLT_PERFORMANCE_SHOTS+"/optimization-"+width+".png",fullPage:true,animations:"disabled"});
    }
  }
  await page.getByLabel("Dataset size").selectOption("1000");
  await page.getByRole("combobox",{name:"Algorithm",exact:true}).selectOption("B+ Tree");
  await page.getByRole("combobox",{name:"Operation",exact:true}).selectOption("Small");
  await page.getByRole("heading",{name:"Range queries"}).waitFor();
  await capture("performance",360);
  await capture("performance",1440);
  await button("Waiting queue").click();
  await button("Assign available chargers").waitFor();
  await button("Parking layout").click();
  await page.getByText("Schematic parking layout").waitFor();
  await button("Switch theme").click();
  await capture("layout", 768);
  await capture("layout", 1440);
  await button("Switch theme").click();
  await button("Sign out").click();
  await page.getByRole("link",{name:"Back to ParkVolt"}).click();
  await page.getByRole("link",{name:"Sign in"}).first().click();
  await page.getByText("Create account", { exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Customer");
  await page.getByLabel("Email").fill("driver@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill(password);
  await page.getByLabel("Confirm password").fill(password);
  let verification
  app.locals.sendVerification=(_,v)=>{verification=v}
  await button("Register").click();
  await page.getByText("Check your inbox").waitFor()
  await page.evaluate(value=>{location.hash="/verify/"+value},verification)
  await button("Verify email").click()
  await button("Continue").click()
  await page.getByRole("heading", { name: "Customer dashboard" }).waitFor();
  assert.equal(await button("Add slot").count(), 0);
  await page.getByText("Where are you headed?").waitFor();
  await capture("customer", 360);
  await capture("customer", 1440);
  await page
    .locator("nav")
    .getByRole("button", { name: "Find parking" })
    .click();
  await button("Reserve").click();
  await capture("booking", 360);
  await capture("booking", 1440);
  assert.equal(await page.getByLabel("Customer ID").count(), 0);
  await page.getByLabel("ID", { exact: true }).fill("Customer-R");
  await page.getByLabel("Start time").fill("2030-02-01T09:00");
  await page.getByLabel("End time").fill("2030-02-01T10:00");
  await form("Book slot").getByRole("button").click();
  await page.getByText(/Reservation Customer-R confirmed/).waitFor();
  await page.goto("http://127.0.0.1:" + server.address().port + "/#/admin");
  await page.getByRole("heading", { name: "Access forbidden" }).waitFor();
  await page.getByRole("link", { name: "Return to dashboard" }).click();
  await page.getByText("Where are you headed?").waitFor();
  await page.context().clearCookies();
  await button("Refresh").click();
  await page.getByRole("heading", { name: "Sign-in required" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS browser -> Express -> C++ -> PostgreSQL -> refreshed dashboard",
  );
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
  await closeEngine();
}
