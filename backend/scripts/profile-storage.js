// Dedicated in-memory database. No connection to the configured facility.
import {writeFileSync} from "node:fs";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";
import {accountTransaction,engine,closeEngine} from "../src/services/engine.js";
import {migrate} from "../src/services/accounts.js";

delete process.env.DATABASE_URL;
process.env.PARKING_DATA_DIR="memory://";
const phase=process.argv[2];
assert.ok(["before","after"].includes(phase));
const samples=[];
for(const size of [1000,10000,50000,100000]){
  const slots=Array.from({length:size},(_,i)=>({id:"S"+i,available:true,floor:i%10,rate:100,ev:false,maintenance:false}));
  for(let trial=0;trial<=3;trial++){
    await migrate();
    await accountTransaction(async db=>{
      await db.query("INSERT INTO parking_engine_events(command) VALUES ('slot x5330 x30 x313030 x66616c7365')");
      await db.query("INSERT INTO parking_engine_events(command) SELECT 'dispatch x30' FROM generate_series(1,$1::integer)",[size-1]);
    });
    const start=performance.now();
    const result=await engine("getSlot",["S0"]);
    const replay=performance.now()-start;
    assert.equal(result.slots[0].rate,100);
    const snapshot={slots,chargers:[],bookings:[],sessions:[],waiting:[]};
    const full=db=>db.query("SELECT parkvolt.refresh_facility($1::jsonb)",[JSON.stringify(snapshot)]);
    await accountTransaction(full);
    slots[0].rate=200;
    const begin=performance.now();
    await accountTransaction(async db=>{
      if(phase==="before")await full(db);
      else{
        const {project}=await import("../src/services/projections.js");
        await project(db,"editSlot",["S0"],async()=>({slots:[slots[0]]}));
      }
    });
    const sync=performance.now()-begin;
    const rows=await accountTransaction(db=>db.query("SELECT count(*) AS n, max(rate) AS rate FROM parkvolt.parking_slots"));
    assert.equal(Number(rows.rows[0].n),size);
    assert.equal(rows.rows[0].rate,200);
    if(trial)samples.push({size,trial,replay,sync,rss:process.memoryUsage().rss});
    slots[0].rate=100;
    await closeEngine();
  }
  writeFileSync(new URL("../../dsa-engine/benchmarks/"+phase+"-storage.json",import.meta.url),JSON.stringify(samples,null,2));
  console.log("Validated storage",size);
}
