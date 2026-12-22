import { once } from "node:events";
import { chromium } from "playwright-core";
import { app } from "../src/app.js";
import { closeEngine } from "../src/services/engine.js";
import { closeDatabasePool } from "../src/config/database.js";
import { revoke } from "../src/services/accounts.js";

// Only enter credentials on our own ephemeral loopback listener. No screenshots,
// traces, credentials, user records or response bodies in verification output.
let server, browser, token;
let phase = "configuration";
function check(condition) {
  if (!condition) throw new Error("Verification failed");
}
try {
  const { PARKING_ADMIN_EMAIL: email, PARKING_ADMIN_PASSWORD: password } = process.env;
  check(email && password && !process.env.DEBUG && !process.env.PWDEBUG);
  phase = "local listener";
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  phase = "browser launch";
  browser = await chromium.launch(process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: "msedge" });
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const get = path => context.request.get(origin + "/api/" + path, {maxRedirects: 0});
  phase = "anonymous access";
  check((await get("state")).status() === 401);
  phase = "sign-in";
  await page.goto(origin + "/#/admin/login");
  check(new URL(page.url()).origin === origin);
  await page.getByLabel("Email").fill(email.trim());
  await page.getByLabel("Password", { exact: true }).fill(password);
  const login = page.waitForResponse(r => r.url() === origin + "/api/auth/admin/login");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  check((await login).ok());
  const cookie = (await context.cookies(origin)).find(c => c.name.endsWith("parking_session"));
  token = cookie?.value;
  check(token && cookie.httpOnly && cookie.sameSite === "Strict");
  phase = "administrator identity";
  const me = await (await get("auth/me")).json();
  check(me.user?.role === "ADMIN" && me.user.status === "ACTIVE" &&
        me.user.email === email.trim().toLowerCase());
  console.log("PASS sign-in, active ADMIN identity and protected cookie");
  phase = "dashboard and administrator permissions";
  await page.getByText("Parking occupancy", {exact:true}).waitFor();
  check((await get("state")).ok() && (await get("benchmarks")).ok());
  await page.locator("nav").getByRole("button",{name:"Parking management"}).click();
  await page.getByRole("button",{name:"Add slot",exact:true}).waitFor();
  console.log("PASS dashboard, parking controls, facility state and benchmark access");
  phase = "sign-out and session invalidation";
  const logout = page.waitForResponse(r => r.url() === origin + "/api/auth/logout");
  await page.getByRole("button",{name:"Sign out",exact:true}).click();
  check((await logout).status() === 204);
  await page.getByLabel("Email").waitFor();
  check(!(await context.cookies(origin)).some(c => c.name === cookie.name));
  check((await get("auth/me")).status() === 401 && (await get("state")).status() === 401);
  const old = await fetch(origin + "/api/state", {
    headers: {cookie: cookie.name + "=" + token}, redirect:"error"
  });
  check(old.status === 401);
  token = undefined;
  console.log("PASS logout, cookie removal and invalidation of the previous session");
} catch {
  console.error("Administrator verification failed during " + phase + ".");
  process.exitCode = 1;
} finally {
  if (token) await revoke(token).catch(() => { process.exitCode = 1; });
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await closeEngine();
  await closeDatabasePool();
}
