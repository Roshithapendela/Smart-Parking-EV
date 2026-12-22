import {randomBytes} from "node:crypto";
import {createAccount} from "../src/services/accounts.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../src/app.js";
import { closeEngine } from "../src/services/engine.js";

test("parking, bookings, charging and queue survive a PostgreSQL/worker restart",async t=>{
  delete process.env.DATABASE_URL;
  process.env.PARKING_DATA_DIR=await mkdtemp(join(tmpdir(),"parking-pg-test-"));
  const server=app.listen(0,"127.0.0.1");
  await new Promise((resolve,reject)=>server.once("listening",resolve).once("error",reject));
  t.after(async()=>{await new Promise(r=>server.close(r));await closeEngine();});
  const url="http://127.0.0.1:"+server.address().port+"/api/";
  const credentials={name:"Operator",email:"operator@example.test",password:randomBytes(24).toString("hex")};
  await createAccount(credentials,"ADMIN");
  const headers={"content-type":"application/json","X-Parking-Request":"1"};
  const login=await fetch(url+"auth/admin/login",{method:"POST",headers,body:JSON.stringify(credentials)});
  assert.equal(login.status,200,await login.text());
  headers.cookie=login.headers.get("set-cookie").split(";")[0];
  async function post(route,body,status=200){
    const response=await fetch(url+route,{method:"POST",headers,body:JSON.stringify(body)});
    assert.equal(response.status,status,await response.text());
  }
  async function state(){const response=await fetch(url+"state",{headers});assert.equal(response.status,200);return response.json();}
  await post("parking",{id:"EV-1",floor:2,rate:250,ev:true});
  await post("parking",{id:"EV-1",floor:2,rate:250,ev:true},409);
  await post("parking/maintenance",{id:"EV-1",enabled:"false"},400);
  await post("chargers",{id:"C1",slot:"EV-1",connector:"CCS",power:50});
  await post("reservations",{id:"B1",slot:"EV-1",customer:"driver",start:100,end:200});
  const request={id:"S1",customer:"driver",connector:"CCS",power:40,energy:10};
  await post("charging/allocate",{...request,start:150},409);
  await post("reservations/cancel",{id:"B1"});
  await post("charging/allocate",{...request,start:150});
  await post("queue",{...request,id:"Q1",customer:"next"});
  await post("charging/release",{id:"S1",outcome:"completed"});
  await post("queue/dispatch",{now:1100});
  await closeEngine();
  const snapshot=await state();
  assert.equal(snapshot.slots[0].available,false);
  assert.equal(snapshot.bookings[0].status,"cancelled");
  assert.equal(snapshot.sessions.find(s=>s.id==="Q1").end,2000);
  assert.equal(snapshot.waiting.length,0);
  await post("charging/release",{id:"Q1",outcome:"completed"});
  await post("chargers/remove",{id:"C1"});
  await post("parking/maintenance",{id:"EV-1",enabled:true});
  assert.equal((await state()).slots[0].maintenance,true);
});
