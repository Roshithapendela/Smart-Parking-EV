import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {app} from "../src/app.js";
import {engine,closeEngine} from "../src/services/engine.js";

test("overlapping bookings and concurrent allocation survive worker replay",async t=>{
  delete process.env.DATABASE_URL;
  const dir=await mkdtemp(join(tmpdir(),"parkvolt-races-"));
  process.env.PARKING_DATA_DIR=dir;
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(async()=>{
    server.close();
    await closeEngine();
    await rm(dir,{recursive:true,force:true,maxRetries:4});
  });
  const base="http://127.0.0.1:"+server.address().port+"/api/";
  const replies=await Promise.all([1,2].map(()=>fetch(base+"ready",{headers:{"X-Request-ID":"untrusted"}})));
  for(const r of replies) {
    assert.equal(r.status,200);
    assert.match(r.headers.get("x-request-id"),/^[a-f0-9-]{36}$/);
    assert.deepEqual(await r.json(),{status:"ready"});
  }
  assert.notEqual(replies[0].headers.get("x-request-id"),replies[1].headers.get("x-request-id"));
  const race=async fn=>{
    const results=await Promise.allSettled(Array.from({length:5},(_,i)=>fn(i)));
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    for(const r of results)if(r.status==="rejected")assert.equal(r.reason.status,409);
  };
  const now=Math.floor(Date.now()/1000);
  await engine("slot",["A",1,100,false]);
  await race(i=>engine("book",["B"+i,"A","U"+i,now+100+i,now+200+i]));
  await engine("slot",["E",1,200,true]);
  await engine("charger",["C","E","CCS",50]);
  await race(i=>engine("allocate",["S"+i,"U"+i,"CCS",20,10,now]));
  await closeEngine();
  const snapshot=await engine("state");
  assert.equal(snapshot.bookings.length,1);
  assert.equal(snapshot.sessions.length,1);
  assert.equal(snapshot.chargers[0].available,false);
  assert.deepEqual((await engine("getSlots",["","occupied",1,200,200])).slots.map(s=>s.id),["E"]);
});
