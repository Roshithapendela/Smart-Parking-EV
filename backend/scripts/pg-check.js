import assert from "node:assert/strict";
import {once} from "node:events";
import {createServer} from "node:net";
import {randomBytes} from "node:crypto";
import pg from "pg";
import {app} from "../src/app.js";
import {engine,closeEngine,accountTransaction} from "../src/services/engine.js";
import {getDatabasePool,closeDatabasePool} from "../src/config/database.js";

const phase=process.argv[2];
const url=new URL(process.env.DATABASE_URL);
if(url.hostname!=="127.0.0.1"||url.username!=="parkvolt"||process.env.PARKVOLT_ISOLATED!=="1")throw new Error("Run through verify-local-pg.js");
const pool=getDatabasePool();
const sql=(query,args)=>pool.query(query,args).then(result=>result.rows);
async function create(){
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  try{
    const response=await fetch("http://127.0.0.1:"+server.address().port+"/api/auth/register",{
      method:"POST",headers:{"content-type":"application/json","X-Parking-Request":"1"},
      body:JSON.stringify({name:"Test",email:"driver@example.test",password:randomBytes(32).toString("hex")})
    });
    assert.equal(response.status,201);
    const {user}=await response.json();
    await sql("INSERT INTO parking_vehicles (id,owner,registration,brand,model,colour,fuel,connector,is_default) VALUES(gen_random_uuid(),$1,'LOCAL-1','Test','A','Blue','EV','CCS',true)",[user.id]);
    await assert.rejects(sql("INSERT INTO parking_vehicles (id,owner,registration,brand,model,colour,fuel,connector,is_default) VALUES(gen_random_uuid(),$1,'LOCAL-2','Test','B','Blue','EV','CCS',true)",[user.id]),{code:"23505"});
    await engine("slot",["EV",0,50,true]);
    await engine("editSlot",["EV",3,250,true]);
    await engine("charger",["C","EV","CCS",50]);
    await engine("book",["R","EV",user.id,100,200]);
    assert.equal((await engine("getBooking",["R"])).bookings[0].status,"active");
    await engine("cancelBooking",["R"]);
    await engine("allocate",["S",user.id,"CCS",40,10,300]);
    for(const id of ["Q2","Q1"])await engine("enqueue",[id,user.id,"CCS",40,5]);
  }finally{await new Promise(resolve=>server.close(resolve));}
}
async function recover(){
  assert.deepEqual(await sql("SELECT registration FROM parking_vehicles WHERE is_default"),[{registration:"LOCAL-1"}]);
  assert.equal((await sql("SELECT role FROM parking_users"))[0].role,"CUSTOMER");
  assert.equal((await engine("getSlot",["EV"])).slots[0].rate,250);
  const matches=async status=>(await engine("getSlots",["",status,3,250,250])).slots.map(s=>s.id);
  assert.deepEqual(await matches("occupied"),["EV"]);
  const state=await engine("state");
  assert.deepEqual(state.waiting.map(q=>q.id),["Q2","Q1"]);
  assert.equal(state.bookings[0].status,"cancelled");
  assert.equal(state.sessions[0].status,"active");
  assert.deepEqual(await sql("SELECT id FROM parkvolt.waiting_queue ORDER BY position"),[{id:"Q2"},{id:"Q1"}]);
  assert.equal((await sql("SELECT status FROM parkvolt.reservations"))[0].status,"cancelled");
  assert.equal((await sql("SELECT available FROM parkvolt.chargers"))[0].available,false);
  await engine("release",["S","completed"]);
  await closeEngine();
  assert.deepEqual(await matches("available"),["EV"]);
  assert.equal((await sql("SELECT status FROM parkvolt.charging_sessions"))[0].status,"completed");
  assert.equal((await sql("SELECT rate FROM parkvolt.parking_slots"))[0].rate,250);
}
async function failures(){
  const bad=new URL(url);
  bad.password=randomBytes(24).toString("hex");
  const rejected=new pg.Client({connectionString:bad.href,connectionTimeoutMillis:3000});
  await assert.rejects(rejected.connect(),{code:"28P01"});
  await rejected.end();
  const stall=createServer(socket=>socket.on("error",()=>{}));
  stall.listen(0,"127.0.0.1");
  await once(stall,"listening");
  const config={host:"127.0.0.1",port:stall.address().port,connectionTimeoutMillis:350,ssl:false};
  try{
    await assert.rejects(new pg.Client(config).connect(),/timeout/i);
  }finally{stall.close();}
  await assert.rejects(new pg.Client(config).connect(),{code:"ECONNREFUSED"});
  await engine("state");
  const count=async()=>(await sql("SELECT count(*) AS n FROM parking_engine_events"))[0].n;
  const before=await count();
  await sql("ALTER TABLE parkvolt.parking_slots ADD CONSTRAINT simulated_failure CHECK (rate <> 999)");
  await assert.rejects(engine("editSlot",["EV",3,999,true]),{code:"23514"});
  assert.equal(await count(),before);
  assert.equal((await engine("getSlot",["EV"])).slots[0].rate,250);
  await assert.rejects(accountTransaction(async db=>{
    await db.query("UPDATE parking_users SET status='DISABLED'");
    await sql("SELECT pg_terminate_backend($1)",[db.processID]);
    await db.query("SELECT pg_sleep(0.2)");
  }),error=>error.code==="57P01" || /connection|terminated/i.test(error.message));
  assert.equal((await accountTransaction(db=>db.query("SELECT status FROM parking_users"))).rows[0].status,"ACTIVE");
  assert.equal((await engine("state")).slots[0].rate,250);
}
try{
  await ({create,recover,failures})[phase]();
  console.log("PASS standalone local PostgreSQL "+phase);
}catch(error){
  console.error("FAIL local PostgreSQL",phase,error.code||error.name,error.stack?.split("\n").find(line=>line.includes("pg-check.js:"))?.trim());
  process.exitCode=1;
}finally{
  await closeEngine();
  await closeDatabasePool();
}
