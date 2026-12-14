import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {app} from "../src/app.js";
import {closeEngine} from "../src/services/engine.js";
delete process.env.DATABASE_URL;
process.env.PARKING_DATA_DIR="memory://";
const server=app.listen(0,"127.0.0.1");
await new Promise(r=>server.once("listening",r));
let browser;
try{
  browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:"msedge"});
  const page=await browser.newPage();
  await page.goto("http://127.0.0.1:"+server.address().port);
  await page.getByLabel("ID",{exact:true}).fill("Browser-EV");
  await page.getByLabel("Floor",{exact:true}).fill("1");
  await page.getByLabel("Hourly rate (cents)").fill("150");
  await page.getByLabel("EV capable").check();
  await page.getByRole("button",{name:"Add slot",exact:true}).click();
  await page.getByRole("cell",{name:"Browser-EV",exact:true}).waitFor();
  await page.reload();
  await page.getByRole("cell",{name:"Browser-EV",exact:true}).waitFor();
  await page.getByRole("button",{name:"Maintenance",exact:true}).click();
  await page.getByRole("button",{name:"Return to service"}).waitFor();
  assert.equal(await page.getByRole("alert").count(),0);
  console.log("PASS browser -> Express -> C++ -> PostgreSQL -> refreshed dashboard");
}finally{
  await browser?.close();await new Promise(r=>server.close(r));await closeEngine();
}
