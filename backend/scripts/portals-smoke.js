import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { app } from "../src/app.js";
import { createAccount } from "../src/services/accounts.js";
import { closeEngine, accountTransaction } from "../src/services/engine.js";

delete process.env.DATABASE_URL;
delete process.env.APP_ORIGIN;
process.env.PARKING_DATA_DIR="memory://";
process.env.VITE_DEMO_MODE="false";
const server=app.listen(0,"127.0.0.1");
await once(server,"listening");
const production="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{channel:"msedge"});
let vite,delivery,verification;
app.locals.sendVerification=(_,value)=>{verification=value};
app.locals.sendReset=(_,value,role)=>{delivery={value,role}};
const widths=[320,360,375,390,414,430,768,820,1024,1280,1366,1440,1920,2560];
const issues=[];
const route=path=>"/#/"+path;
const shot="frontend/screenshots/portals/";
try{
  const customer={name:"Driver",email:"portal@example.test",password:randomUUID()};
  const staff={name:"Staff",email:"staff@example.test",password:randomUUID()};
  await createAccount(staff,"ADMIN");
  const p=await browser.newPage({hasTouch:true,reducedMotion:"reduce"});
  p.setDefaultTimeout(12000);
  p.on("pageerror",()=>issues.push("page error"));
  const btn=name=>p.getByRole("button",{name,exact:true});
  const link=name=>p.getByRole("link",{name,exact:true});
  const fill=(name,value)=>p.getByLabel(name,{exact:true}).fill(value);
  const visit=async path=>{
    await p.goto(production+route(path));
    await p.locator(".portal h1").waitFor();
    await p.evaluate(()=>document.fonts.ready);
  };
  const more=["login","admin/login","register","forgot","admin/forgot","reset/"+randomUUID(),"admin/reset/"+randomUUID()];
  for(const path of more){
    await visit(path);
    for(const theme of ["light","dark"]){
      if(await p.locator("html").getAttribute("data-theme")!==theme)await btn("Switch theme").tap();
      for(const width of widths){
        await p.setViewportSize({width,height:width===820?390:width<600?844:960});
        const overflow=await p.evaluate(async()=>{
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const form=document.querySelector("form");
          return document.documentElement.scrollWidth>innerWidth+1 ||
          [...form.querySelectorAll("input,button,a")].some(el=>{
            const b=el.getBoundingClientRect();
            return b.left<0||b.right>innerWidth+1||b.bottom>document.documentElement.scrollHeight+1;
          });
        });
        if(overflow)issues.push([path.split("/")[0],theme,width]);
        if(!path.includes("reset")&&[390,1440].includes(width)){
          await p.screenshot({path:shot+path.replace("/","-")+"-"+theme+"-"+width+".png",fullPage:true,animations:"disabled"});
        }
      }
    }
  }
  assert.deepEqual(issues,[]);
  console.log("PASS 196 portal width/theme checks");
  await p.setViewportSize({width:375,height:760});
  await visit("register");
  await fill("Name",customer.name);
  await fill("Email",customer.email);
  await fill("Password",customer.password);
  await fill("Confirm password",randomUUID());
  await btn("Register").tap();
  await p.getByText("Passwords do not match.").waitFor();
  await fill("Confirm password",customer.password);
  await btn("Register").tap();
  await p.getByText("Check your inbox").waitFor();
  await p.goto(production+route("verify/"+verification));
  await btn("Verify email").tap();
  await btn("Continue").tap();
  await p.waitForURL("**/#/customer");
  await btn("Toggle navigation").tap();await btn("Sign out").tap();
  await p.waitForURL("**/#/login");
  await visit("register");
  await fill("Name",customer.name);
  await fill("Email",customer.email);
  await fill("Password",customer.password);
  await fill("Confirm password",customer.password);
  await btn("Register").tap();
  await p.getByText(/already registered/).waitFor();
  for(const admin of [false,true]){
    const prefix=admin?"admin/":"",correct=admin?staff:customer,wrong=admin?customer:staff;
    await visit(prefix+"login");
    if(admin)assert.equal(await link("Create account").count(),0);
    await fill("Email",wrong.email);
    await fill("Password",wrong.password);
    await btn("Show password").tap();
    assert.equal(await p.locator("#portalPassword").getAttribute("type"),"text");
    await btn("Hide password").tap();
    await btn("Sign in").tap();
    await p.getByText("Invalid email or password.").waitFor();
    await link("Forgot password?").tap();
    await fill("Email",correct.email);
    await btn("Send reset link").tap();
    await p.getByText(/check your email/).waitFor();
    assert.equal(delivery.role,admin?"ADMIN":"CUSTOMER");
    await visit(prefix+"reset/"+delivery.value);
    correct.password=randomUUID();
    await fill("New password",correct.password);
    await fill("Confirm password",correct.password);
    await btn("Reset password").tap();
    await p.waitForURL("**/#/"+prefix+"login");
    await fill("Email",correct.email);
    await fill("Password",correct.password);
    await p.keyboard.press("Tab");
    assert.ok(await p.evaluate(()=>document.activeElement.matches(':focus-visible')));
    await btn("Sign in").tap();
    await p.waitForURL("**/#/"+(admin?"admin":"customer"));
    await p.reload();
    await p.locator(".app").waitFor();
    await p.goto(production+route(admin?"customer":"admin"));
    await p.getByText("Access forbidden").waitFor();
    await link("Return to dashboard").tap();
    await p.locator(".app").waitFor();
    await accountTransaction(db=>db.query("UPDATE parking_sessions SET expires_at=now()-interval '1 second'"));
    await p.reload();
    await p.getByText("Sign-in required").waitFor();
    await link("Sign in").tap();
    await p.waitForURL("**/#/"+prefix+"login");
  }
  console.log("PASS registration, role isolation, reset, expiry, persistence, touch and keyboard");
  const {createServer}=await import("../../frontend/node_modules/vite/dist/node/index.js");
  vite=await createServer({root:fileURLToPath(new URL("../../frontend/",import.meta.url)),configFile:false,
    server:{host:"127.0.0.1",port:0,proxy:{"/api":production}},logLevel:"error"});
  await vite.listen();
  const dev="http://127.0.0.1:"+vite.httpServer.address().port;
  process.env.APP_ORIGIN=dev;
  for(const prefix of ["","admin/"]){
    const u=prefix?staff:customer;
    await p.goto(dev+route(prefix+"login"));
    await fill("Email",u.email);await fill("Password",u.password);
    const response=p.waitForResponse(r=>r.url()===dev+"/api/auth/"+prefix+"login");
    await btn("Sign in").tap();
    assert.equal((await response).status(),200);
    await p.waitForURL("**/#/"+(prefix?"admin":"customer"));
    await btn("Toggle navigation").tap();await btn("Sign out").tap();
    await p.waitForURL("**/#/"+prefix+"login");
  }
  assert.deepEqual(issues,[]);
  console.log("PASS direct Vite sign-in and sign-out for both portals");
}finally{
  await browser.close();await vite?.close();server.close();await closeEngine();
}
