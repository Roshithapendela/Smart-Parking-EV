import {test} from "node:test";
import assert from "node:assert/strict";
import processes from "node:child_process";
import {syncBuiltinESMExports} from "node:module";
import {once} from "node:events";
import {accountTransaction,engine,closeEngine} from "../src/services/engine.js";

test("concurrent writes, multi-session projection, worker loss and rollback",async t=>{
  delete process.env.DATABASE_URL;
  process.env.PARKING_DATA_DIR="memory://";
  const spawn=processes.spawn;
  let worker;
  t.mock.method(processes,"spawn",(...args)=>{
    const child=spawn(...args);
    if(String(args[0]).includes("parking_worker"))worker=child;
    return child;
  });
  syncBuiltinESMExports();
  t.after(async()=>{await closeEngine();t.mock.restoreAll();syncBuiltinESMExports();});
  const sql=query=>accountTransaction(async db=>(await db.query(query)).rows);
  const concurrent=await Promise.allSettled([1,2].map(()=>engine("slot",["A",1,200,true])));
  assert.equal(concurrent.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(concurrent.find(r=>r.status==="rejected").reason.status,409);
  for(const id of ["A","B","C"]){
    if(id!=="A")await engine("slot",[id,1,200,true]);
    await engine("charger",["C"+id,id,"CCS",50]);
  }
  for(const id of ["Q1","Q2","Q3","Q4"]){
    await engine("enqueue",[id,"driver",id==="Q2"?"Type2":"CCS",30,5]);
  }
  await engine("cancelWait",["Q3"]);
  await engine("allocate",["direct","owner","CCS",30,5,1000]);
  assert.deepEqual(await sql("SELECT id,position FROM parkvolt.waiting_queue"),[{id:"Q2",position:1}]);
  assert.equal((await sql("SELECT * FROM parkvolt.charging_sessions")).length,3);
  assert.equal((await sql("SELECT * FROM parkvolt.chargers WHERE available")).length,0);
  assert.equal((await sql("SELECT * FROM parkvolt.parking_slots WHERE available")).length,0);
  const state=await engine("state");
  const exited=once(worker,"exit");
  worker.kill();
  await exited;
  assert.deepEqual(await engine("state"),state);
  await engine("release",["direct","completed"]);
  assert.equal((await sql("SELECT * FROM parkvolt.chargers WHERE available")).length,1);
  await sql("ALTER TABLE parkvolt.parking_slots ADD CHECK(rate<>999)");
  const count=()=>sql("SELECT count(*) AS n FROM parking_engine_events");
  const before=await count();
  await assert.rejects(engine("editSlot",["A",2,999,true]),{code:"23514"});
  assert.deepEqual(await count(),before);
  assert.equal((await engine("getSlot",["A"])).slots[0].rate,200);
  assert.deepEqual(await sql("SELECT rate FROM parkvolt.parking_slots WHERE id='A'"),[{rate:200}]);
});
