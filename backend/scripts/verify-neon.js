// Explicitly opt in with a dedicated Neon test database. Uses generated test identities.
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {once} from "node:events";
import {fileURLToPath} from "node:url";
import {app} from "../src/app.js";
import {engine,closeEngine,accountTransaction} from "../src/services/engine.js";
import {getDatabasePool,closeDatabasePool} from "../src/config/database.js";
import {migrate} from "../src/services/accounts.js";

const [phase,runId]=process.argv.slice(2);
const id=runId||randomBytes(6).toString("hex");
const slot="PV-"+id, charger="C-"+id, booking="R-"+id, session="EV-"+id;
const queue=["Q2-"+id,"Q1-"+id];
const email=id+"@example.test";
const sql=(query,args)=>getDatabasePool().query(query,args).then(r=>r.rows);

async function create(){
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  try{
    const response=await fetch("http://127.0.0.1:"+server.address().port+"/api/auth/register",{
      method:"POST",headers:{"content-type":"application/json","X-Parking-Request":"1"},
      body:JSON.stringify({name:"ParkVolt verification",email,password:randomBytes(32).toString("hex")})
    });
    assert.equal(response.status,201);
    const {user}=await response.json();
    assert.equal(user.role,"CUSTOMER");
    await engine("slot",[slot,1,100,true]);
    await engine("editSlot",[slot,3,250,true]);
    await engine("charger",[charger,slot,"CCS",50]);
    await engine("book",[booking,slot,user.id,100,200]);
    assert.equal((await engine("getBooking",[booking])).bookings[0].status,"active");
    await engine("cancelBooking",[booking]);
    await engine("allocate",[session,user.id,"CCS",40,10,300]);
    for(const request of queue)await engine("enqueue",[request,user.id,"CCS",40,5]);
    assert.equal((await sql("SELECT rate FROM parkvolt.parking_slots WHERE id=$1",[slot]))[0].rate,250);
    assert.equal((await sql("SELECT available FROM parkvolt.chargers WHERE id=$1",[charger]))[0].available,false);
  }finally{await new Promise(resolve=>server.close(resolve));}
}
async function recover(){
  assert.equal((await sql("SELECT role FROM parking_users WHERE email=$1",[email]))[0].role,"CUSTOMER");
  assert.equal((await engine("getSlot",[slot])).slots[0].rate,250);
  const matches=async status=>(await engine("getSlots",["",status,3,250,250])).slots.some(s=>s.id===slot);
  assert.ok(await matches("occupied"));
  assert.equal((await engine("getBooking",[booking])).bookings[0].status,"cancelled");
  assert.equal((await sql("SELECT status FROM parkvolt.reservations WHERE id=$1",[booking]))[0].status,"cancelled");
  const state=await engine("state");
  assert.deepEqual(state.waiting.map(q=>q.id),queue);
  assert.deepEqual((await sql("SELECT id FROM parkvolt.waiting_queue ORDER BY position")).map(q=>q.id),queue);
  assert.equal(state.sessions.find(s=>s.id===session).charger,charger);
  await engine("release",[session,"completed"]);
  for(const request of queue)await engine("cancelWait",[request]);
  await closeEngine();
  assert.ok(await matches("available"));
  assert.equal((await sql("SELECT status FROM parkvolt.charging_sessions WHERE id=$1",[session]))[0].status,"completed");
  assert.equal((await engine("getWaiting")).waiting.length,0);
}
async function failures(){
  await engine("state");
  const pool=getDatabasePool();
  const count=async()=>(await sql("SELECT count(*) AS n FROM parking_engine_events"))[0].n;
  const before=await count();
  // Fail after a real journal insert and before commit, on this process's own client.
  const connect=pool.connect;
  pool.connect=async function(){
    const db=await connect.call(pool);
    const query=db.query;
    db.query=async function(text,...args){
      const result=await query.call(db,text,...args);
      if(text.startsWith("INSERT INTO parking_engine_events")){
        db.query=query;
        await query.call(db,"SELECT 1/0");
      }
      return result;
    };
    return db;
  };
  try{await assert.rejects(engine("editSlot",[slot,3,999,true]),{code:"22012"});}
  finally{pool.connect=connect;}
  assert.equal(await count(),before);
  assert.equal((await engine("getSlot",[slot])).slots[0].rate,250);
  await assert.rejects(accountTransaction(async db=>{
    await db.query("UPDATE parking_users SET status='DISABLED' WHERE email=$1",[email]);
    const lost=once(db,"error");
    db.connection.stream.destroy();
    await lost;
    await db.query("SELECT 1");
  }));
  assert.equal((await sql("SELECT status FROM parking_users WHERE email=$1",[email]))[0].status,"ACTIVE");
  assert.equal((await engine("getSlot",[slot])).slots[0].rate,250);
}
try{
  if(!process.env.DATABASE_URL||!new URL(process.env.DATABASE_URL).hostname.endsWith(".neon.tech"))throw Error("Invalid target");
  if(phase==="--dedicated-test"){
    const client=await getDatabasePool().connect();
    try{assert.equal(client.connection.stream.authorized,true);}finally{client.release();}
    await migrate();
    assert.deepEqual((await sql("SELECT version FROM parking_migrations ORDER BY version")).map(r=>r.version),[1,2,3,4,5,6,7,8,9]);
    assert.equal((await sql("SELECT count(*) AS n FROM parking_engine_events"))[0].n,"0");
    console.log("PASS verified TLS, migrations and empty journal");
    await closeDatabasePool();
    for(const step of ["create","recover","failures"]){
      const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),step,id],{stdio:"inherit",windowsHide:true,timeout:180000});
      if(result.status!==0)throw Error("Child verification failed");
    }
  }else{
    assert.match(runId,/^[a-f0-9]{12}$/);
    await ({create,recover,failures})[phase]();
    console.log("PASS Neon",phase);
  }
}catch(error){
  console.error("Neon verification failed",error.code||error.name,error.stack?.split("\n").find(line=>line.includes("verify-neon.js:"))?.trim());
  process.exitCode=1;
}finally{
  await closeEngine();
  await closeDatabasePool();
}
