import {randomBytes} from "node:crypto";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("record APIs, filters, dependencies and replay across application processes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "parking-records-"));
  let child, base;
  const password=randomBytes(24).toString("hex");
  const headers={"content-type":"application/json","X-Parking-Request":"1"};
  const bootstrap=spawn(process.execPath,["scripts/init-admin.js"],{cwd:new URL("../",import.meta.url),env:{...process.env,DATABASE_URL:"",PARKING_DATA_DIR:dir,PARKING_ADMIN_NAME:"Operator",PARKING_ADMIN_EMAIL:"operator@example.test",PARKING_ADMIN_PASSWORD:password},stdio:"inherit",windowsHide:true});
  assert.equal((await once(bootstrap,"exit"))[0],0);
  async function start() {
    child = spawn(process.execPath, ["--input-type=module", "-e", `
      import { app } from "./src/app.js";
      import { closeEngine } from "./src/services/engine.js";
      const server = app.listen(0,"127.0.0.1",()=>process.send(server.address().port));
      process.once("message",()=>server.close(async()=>{await closeEngine();process.disconnect();}));
    `], { cwd:new URL("../",import.meta.url), env:{...process.env,DATABASE_URL:"",PARKING_DATA_DIR:dir},
      stdio:["ignore","inherit","inherit","ipc"], windowsHide:true });
    const [port] = await once(child,"message");
    base = "http://127.0.0.1:"+port+"/api/";
  }
  async function stop() {
    if(!child) return;
    const exited = once(child,"exit");
    child.send("stop");
    assert.equal((await exited)[0],0);
    child = undefined;
  }
  t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true});});
  async function call(method,path,body,status=200) {
    const res = await fetch(base+path,{method,headers,body:JSON.stringify(body)});
    const data = await res.json();
    assert.equal(res.status,status,method+" "+path+" "+JSON.stringify(data));
    return data;
  }
  await start();
  const login=await fetch(base+"auth/admin/login",{method:"POST",headers,body:JSON.stringify({email:"operator@example.test",password})});
  assert.equal(login.status,200,await login.text());
  headers.cookie=login.headers.get("set-cookie").split(";")[0];
  const slot={id:"A",floor:0,rate:100,ev:true};
  await call("POST","parking",slot);
  await call("POST","parking",{...slot,id:"B"});
  await call("PUT","parking/A",{floor:2,rate:220,ev:true});
  await call("PUT","parking/A",{floor:2,rate:-1,ev:true},400);
  assert.deepEqual((await call("GET","parking?id=A&floor=2&minRate=220&maxRate=220&status=available")).map(s=>s.id),["A"]);
  assert.deepEqual(await call("GET","parking?id=A&maxRate=219"),[]);
  await call("GET","parking?minRate=20&maxRate=10",undefined,400);
  await call("GET","parking/missing",undefined,404);
  await call("PATCH","parking/A/availability",{available:false});
  assert.equal((await call("GET","parking?status=occupied"))[0].id,"A");
  await call("PATCH","parking/A/maintenance",{enabled:true},409);
  await call("PATCH","parking/A/availability",{available:true});
  await call("PATCH","parking/B/maintenance",{enabled:true});
  await call("PATCH","parking/B/availability",{available:true},409);
  await call("POST","chargers",{id:"C",slot:"A",connector:"CCS",power:20});
  await call("PUT","chargers/C",{slot:"A",connector:"Type2",power:45});
  await call("PATCH","chargers/C/status",{enabled:false});
  assert.equal((await call("GET","chargers?connector=Type2&available=false"))[0].id,"C");
  await call("POST","reservations",{id:"R",slot:"A",customer:"one",start:100,end:200});
  await call("POST","reservations",{id:"R2",slot:"A",customer:"two",start:101,end:102},409);
  await call("PATCH","reservations/R/cancel",{});
  await stop();
  await start();
  assert.equal((await call("GET","parking/A")).rate,220);
  assert.equal((await call("GET","parking?status=maintenance"))[0].id,"B");
  assert.equal((await call("GET","chargers/C")).enabled,false);
  assert.equal((await call("GET","reservations/R")).status,"cancelled");
  assert.equal((await call("GET","reservations")).length,1);
  await call("PATCH","chargers/C/status",{enabled:true});
  await call("POST","charging/allocate",{id:"S",customer:"one",connector:"Type2",power:20,energy:1,start:300});
  await call("DELETE","chargers/C",undefined,409);
  await call("PATCH","chargers/C/status",{enabled:false},409);
  await call("PATCH","parking/A/availability",{available:true},409);
  await call("POST","charging/release",{id:"S",outcome:"completed"});
  await call("DELETE","chargers/C");
  await call("GET","chargers/C",undefined,404);
  await call("DELETE","parking/B");
  assert.deepEqual(await call("GET","parking?id=B"),[]);
});
