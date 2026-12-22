import {verifiedFixture} from "../scripts/verified-fixture.js";
import { chromium } from "playwright-core";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import { app } from "../src/app.js";
import { createAccount } from "../src/services/accounts.js";
import { seedDemo } from "../src/services/demo.js";
import { closeEngine } from "../src/services/engine.js";
import { generateDemoData } from "../../frontend/src/mocks/generateDemoData.js";

delete process.env.DATABASE_URL;
process.env.PARKING_DATA_DIR="memory://";
const password=randomBytes(24).toString("hex");
const demo=generateDemoData();
const server=app.listen(0,"127.0.0.1");
await once(server,"listening");
const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:"msedge"});
const failures=[];
const common=["Parking layout","Visit calendar","EV charging"];
const widths=[320,360,375,390,414,430,768,820,1024,1280,1366,1440,1920,2560];
try {
  await seedDemo(demo,password);
  await verifiedFixture();
  await createAccount({name:"Tester",email:"tester@example.test",password},"ADMIN");
  for(const [email,views] of [
    [demo.users[0].email,["Home","Find parking","My reservations",...common,"My waiting requests","Billing","My Garage","My profile"]],
    ["tester@example.test",["Overview","Parking management","Reservations",...common,"Waiting queue","Analytics","Revenue","User management","Engine performance"]]
  ]){
    const p=await browser.newPage({hasTouch:true,reducedMotion:"reduce"});
    p.on("pageerror",e=>failures.push(e.name));
    const button=name=>p.getByRole("button",{name,exact:true});
    await p.goto("http://127.0.0.1:"+server.address().port);
    await p.getByRole("link",{name:email===demo.users[0].email?"Sign in":"Administrator Portal"}).first().tap();
    await p.getByLabel("Email").fill(email);
    await p.getByLabel("Password",{exact:true}).fill(password);
    await button("Sign in").tap();
    for(const view of views){
      await p.setViewportSize({width:1440,height:940});
      await p.locator("nav").getByRole("button",{name:view,exact:true}).click();
      await p.waitForFunction(()=>document.querySelector('[aria-label="Refresh"]')?.disabled===false);
      await p.waitForLoadState("networkidle");
      await p.evaluate(()=>document.fonts.ready);
      for(const width of widths){
        const height=width<600?844:width===820?390:width===768?1024:900;
        await p.setViewportSize({width,height});
        const bad=await p.evaluate(async()=>{
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          return document.documentElement.scrollWidth-innerWidth;
        });
        if(bad>1)failures.push([view,width,bad]);
        if(width===320){
          await button("Toggle navigation").tap();
          await p.locator("nav").getByRole("button",{name:view,exact:true}).tap();
          await button("Switch theme").tap();
          await p.keyboard.press("Tab");
        }
        if((view==="Home"||view==="Overview")&&[375,768,1366,1920].includes(width))
          await p.screenshot({path:"frontend/screenshots/responsive/"+view+"-"+width+".png",animations:"disabled",fullPage:true});
      }
    }
    console.log(views.length+" pages x "+widths.length+" widths");
    await p.close();
  }
  assert.deepEqual(failures,[]);
}finally{await browser.close();server.close();await closeEngine()}
