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
          "../../frontend/screenshots/visits/" + name + ".png",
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
  await btn("Visit calendar").waitFor();
  const api = async (path, data) =>
    page.evaluate(
      async ({ path, data }) => {
        const r = await fetch("/api/" + path, {
          method: data ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            "X-Parking-Request": "1",
          },
          body: JSON.stringify(data),
        });
        if (!r.ok) throw Error(path + " " + r.status);
        return r.json();
      },
      { path, data },
    );
  const car = await api("vehicles", {
    brand: "Kia",
    model: "EV6",
    registration: "PV1234",
    body_style: "SUV",
    fuel: "Electric",
    connector: "CCS2",
    colour: "Silver",
  });
  for (let i = 1; i <= 12; i++)
    await engine("slot", ["A" + String(i).padStart(2, "0"), 1, 225, i === 3]);
  await engine("slot", ["B01", 2, 300, false]);
  for (const id of ["A01", "A06", "A09"])
    await engine("availability", [id, false]);
  await engine("maintenance", ["A11", true]);
  await engine("charger", ["EV-03", "A03", "CCS2", 90]);
  await api("charging/allocate", {
    id: "Morning",
    vehicleId: car.id,
    connector: "CCS2",
    power: 50,
    energy: 32,
  });
  const second = await api("vehicles", {
    brand: "Honda",
    model: "City",
    registration: "PV5678",
    body_style: "Sedan",
    fuel: "Petrol",
    connector: "",
    colour: "Red",
  });
  const now = Math.floor(Date.now() / 1000);
  await api("reservations", {
    id: "Gate",
    vehicleId: second.id,
    slot: "A02",
    start: now - 90,
    end: now + 3600,
  });
  for (const n of [-5, -2, 2, 4, 6]) {
    await api("reservations", {
      id: "Trip" + n,
      vehicleId: car.id,
      slot: "A05",
      start: now + 86400 * n,
      end: now + 86400 * n + 3600,
    });
  }
  await engine("tick");
  await btn("My Garage").click();
  await btn("Make default").first().click();
  await btn("Default vehicle").waitFor();
  await btn("Home").click();
  await page.getByText("Kia EV6",{exact:false}).first().waitFor();
  await shot("driver-home");
  await shot("driver-home-mobile",360);
  await page.setViewportSize({width:1440,height:1000});
  await btn("Visit calendar").click();
  await btn("Parking pass").first().waitFor();
  await shot("calendar");
  await shot("calendar-mobile", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await btn("Week").click();
  await btn("Day").click();
  await field("Calendar floor").selectOption("2");
  await page.getByText("No reservations for this date.").waitFor();
  await field("Calendar floor").selectOption("1");
  await btn("Parking pass").first().click();
  const qr = await page.locator(".ticket svg").screenshot();
  await btn("Close").click();
  await btn("New reservation").click();
  await btn("Continue").click();
  await page
    .getByRole("dialog")
    .getByText(/PV1234/)
    .click();
  await btn("Continue").click();
  await btn("Continue").click();
  await page.getByRole("dialog").getByText(/A04/).first().click();
  await btn("Continue").click();
  await shot("review", 390);
  await btn("Confirm reservation").click();
  await page.locator(".ticket svg").waitFor();
  await shot("pass-mobile", 390);
  await btn("Close").click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await btn("Month").click();
  await btn("Sign out").click();
  await page.waitForURL(path+"login");
  await signIn(operator);
  await btn("Visit calendar").click();
  await page.evaluate(()=>{
 Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:async()=>{throw new DOMException("Denied","NotAllowedError")}});
 });
 await btn("Start camera").click();
 await page.getByText(/Camera permission denied/).waitFor();
 await page.evaluate(async bytes=>{
 const img=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:"image/png"}));
 const c=document.createElement("canvas");c.width=c.height=img.width;
 const ctx=c.getContext("2d");
 window.emitQR=()=>{const repeat=setInterval(()=>{if(!window.cameraStream.active)clearInterval(repeat);else ctx.drawImage(img,0,0)},100)};
 Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{window.cameraStream=c.captureStream(5);ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);return window.cameraStream}});
 },[...qr]);
 await btn("Start camera").click();
 await page.getByText("Hold the pass inside the frame.").waitFor();
 await page.evaluate(()=>window.emitQR());
 await page.getByText(/Scan paused/).waitFor();
 const pass=await field("Pass code").inputValue();
 assert.equal(pass.length,64);
 await shot("camera");
 await btn("Clear pass").click();
 await page.getByText(/Already scanned/).waitFor();
 assert.equal(await field("Pass code").inputValue(),"");
 await btn("Stop camera").click();
 await page.waitForFunction(()=>window.cameraStream.getTracks().every(t=>t.readyState==="ended"));
 await field("Pass code").fill("0".repeat(64));
 await btn("Verify check-in").click();
 await page.getByText(/Pass is invalid/).waitFor();
 await btn("Clear pass").click();
 console.log("PASS denied permission, local camera stream, duplicate suppression, shutdown and invalid manual entry");
  await field("Scan QR image").setInputFiles({
    name: "code.png",
    mimeType: "image/png",
    buffer: qr,
  });
  await btn("Verify check-in").click();
  await page.getByText("Gate checked in", { exact: true }).waitFor();
  await btn("Sign out").click();
  await page.waitForURL(path+"admin/login");
  await signIn(login);
  await btn("EV charging").click();
  await page.locator(".identity strong").waitFor();
  await btn("Switch theme").click();
  await page.getByText("Estimated cost",{exact:true}).waitFor();
  assert.equal(await page.locator(".cable").first().evaluate(el=>getComputedStyle(el).animationName),"flow");
  await shot("charging");
  await shot("charging-mobile", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: /Locate My Car/ })
    .first()
    .click();
  await page.locator(".located").waitFor();
  await shot("layout");
  await shot("layout-mobile", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await btn("Visit calendar").click();
  await btn("Cancel reservation").first().click();
  await page.locator(".visitRow .cancelled").first().waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS booking review, QR image verification, floor filters, calendar cancellation, personalized charging, car location and mobile widths",
  );
} finally {
  closeStreams();
  await browser?.close();
  server.close();
  await closeEngine();
}
