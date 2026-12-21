import {failure} from "../observability.js";
import {recordBilling} from "./pricing.js";
import {reconcile,recordChanges,publish} from "./lifecycle.js";
import {project} from "./projections.js";
import {applyMigrations} from "./migrations.js";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { getDatabasePool } from "../config/database.js";
import { PGlite } from "@electric-sql/pglite";

const fields = {
  slots:["id","floor","rate","available","ev","maintenance"],
  chargers:["id","slot","connector","power","enabled","available"], bookings:["id","slot","customer","start","end","status","checked_in"],
  sessions:["id","customer","charger","slot","start","end","status"],
  waiting:["id","customer","connector","power","energy"],
};
export class ServiceError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
let child, pending, cursor=0, tail=Promise.resolve();
let local;
function stop() { const old=child; child=undefined; cursor=0; old?.kill(); }
export async function closeEngine(){
  await tail;
  stop();
  if(local){await local.close();local=undefined;}
}
function fail(proc) {
  if(proc!==child)return;
  failure("worker");
  stop();pending?.reject(new ServiceError(503,"Parking engine unavailable"));pending=undefined;
}
function worker() {
  if(child)return child;
  const name="parking_worker_v4"+(process.platform==="win32"?".exe":"");
  const proc=spawn(fileURLToPath(new URL("../../../dsa-engine/build/"+name,import.meta.url)),[],
    {stdio:["pipe","pipe","inherit"],windowsHide:true});
  child=proc;
  proc.on("error",()=>fail(proc));proc.on("exit",()=>fail(proc));proc.stdin.on("error",()=>fail(proc));
  createInterface({input:proc.stdout}).on("line",line=>{
    if(proc!==child || !pending)return;
    const current=pending;
    if(["OK","INVALID","CONFLICT","MISSING"].includes(line)){
      if(line==="OK" && --current.remaining>0)return;
      pending=undefined;
      if(line==="OK")current.resolve(current.state);
      else if(line==="MISSING")current.reject(new ServiceError(404,"Record not found"));
      else current.reject(new ServiceError(line==="INVALID"?400:409,line==="INVALID"?"Invalid input":"Operation conflicts with the current facility state"));
      return;
    }
    const [kind,...cells]=line.split(" ");
    if(fields[kind]?.length!==cells.length){fail(proc);return;}
    const row={};
    fields[kind].forEach((key,i)=>{
      const cell=cells[i];
      row[key]=cell.startsWith("x")?Buffer.from(cell.slice(1),"hex").toString():
        ["enabled","available","ev","maintenance","checked_in"].includes(key)?cell==="1":Number(cell);
    });
    current.state[kind].push(row);
  });
  return proc;
}
async function send(line,remaining=1){
  const proc=worker();
  const timer=setTimeout(()=>fail(proc),15000);
  try{return await new Promise((resolve,reject)=>{
    pending={resolve,reject,remaining,state:Object.fromEntries(Object.keys(fields).map(k=>[k,[]]))};
    proc.stdin.write(line+"\n");
  });}finally{clearTimeout(timer);}
}
// A checked-out pg client can emit an error between SQL calls while C++ is working.
async function acquire(){
  try{return await getDatabasePool().connect()}
  catch(error){failure("database");throw error}
}
function watchConnection(db,remote){
  let broken=false;
  const lost=()=>{broken=true;failure("database")};
  if(remote)db.on("error",lost);
  return {
    async rollback(){
      try{await db.query("ROLLBACK");}catch{broken=true;}
    },
    finish(){
      if(!remote)return;
      db.off("error",lost);
      db.release(broken);
    }
  };
}
function encode(op,args){
  return [op,...args.map(v=>"x"+Buffer.from(String(v)).toString("hex"))].join(" ");
}
async function replay(db,ensureWorker){
  const batch=128;
  let count=0;
  while(true){
    const {rows}=await db.query("SELECT id,command FROM parking_engine_events WHERE id > $1 ORDER BY id LIMIT $2",[cursor,batch]);
    if(rows.length){
      if(rows.some(row=>/[\r\n]/.test(row.command)))throw Error("Invalid journal entry");
      ensureWorker();
      await send(rows.map(row=>row.command).join("\n"),rows.length);
      cursor=rows.at(-1).id;
      count+=rows.length;
    }
    if(rows.length<batch)return count;
  }
}
async function execute(op,args,owner,prepare){
  const line=encode(op,args);
  // Each transaction catches this worker up with other committed writers before validation.
  const remote=Boolean(process.env.DATABASE_URL);
  const client=remote ? await acquire() :
    (local??=new PGlite(process.env.PARKING_DATA_DIR || fileURLToPath(new URL("../../.parking-data/",import.meta.url))));
  const release=watchConnection(client,remote);
  try{
    await client.query("BEGIN");
    if(remote){
      await client.query("SET LOCAL search_path TO public");
      await client.query("SELECT pg_advisory_xact_lock(58792133)");
    }
    if(!child)await applyMigrations(client);
    const recovering=!child;
    const transactionWorker=worker();
    const ensureWorker=()=>{
      if(child!==transactionWorker)throw new ServiceError(503,"Worker interrupted during transaction");
    };
    const replayed=await replay(client,ensureWorker);
    ensureWorker();
    if(recovering && replayed){
      const snapshot=await send("state");
      const waiting=snapshot.waiting.map((request,index)=>({...request,position:index+1}));
      await client.query("SELECT parkvolt.refresh_facility($1::jsonb)",[JSON.stringify({...snapshot,waiting})]);
    }
    const now=Math.floor(Date.now()/1000);
    if(op==="checkIn")args=[args[0],now];
    if(owner && op==="book"){
      // Read through the worker under the same transaction lock as the booking.
      const slot=(await send(encode("getSlot",[args[1]]))).slots[0];
      if(!slot.available)throw new ServiceError(409,"Slot no longer available");
    }else if(owner){
      const [read,collection]=["cancelBooking","checkIn"].includes(op)?["getBookings","bookings"]:op==="release"?["getSessions","sessions"]:["getWaiting","waiting"];
      const rows=(await send(read))[collection];
      if(!rows.some(row=>row.id===args[0] && row.customer===owner))throw new ServiceError(404,"Record not found");
    }
    let changed=false;
    async function write(name,values){
      ensureWorker();
      const command=encode(name,values);
      const delta=await send("apply "+command);
      if(name==="dispatch"&&!delta.sessions.length)return delta;
      const saved=await client.query("INSERT INTO parking_engine_events(command) VALUES ($1) RETURNING id",[command]);
      ensureWorker();
      cursor=saved.rows[0].id;
      await project(client,name,values,(key,params)=>{ensureWorker();return send(encode(key,params));},delta);
      await recordBilling(client,name,values,delta,op==="tick"?(args[0]??now):now);
      await recordChanges(client,name,values,delta);
      changed=true;
      return delta;
    }
    ensureWorker();
    if(typeof prepare==="function")await prepare(client,args[0]??now);
    const result=op==="tick"?await reconcile(client,args[0]??now,write):
      op==="state"||op.startsWith("get")?await send(line):await write(op,args);
    if(prepare==="availableNow"){
      // The custom index tracks physical occupancy. Subtract current interval holds
      // under the same transaction lock, including back-to-back reservations.
      const {rows}=await client.query('SELECT slot FROM parkvolt.reservations WHERE status=\'active\' AND start<=$1 AND "end">$1',[now]);
      const held=new Set(rows.map(b=>b.slot));
      if(op==="getSlots")result.slots=result.slots.filter(s=>!held.has(s.id));
      else result.chargers=result.chargers.filter(c=>!held.has(c.slot));
    }
    ensureWorker();
    await client.query("COMMIT");
    if(changed||result.notices||replayed&&!recovering)publish(op);
    return result;
  }catch(error){
    // Even a rejected request may have dispatched earlier queued jobs. Rebuild from committed history.
    if(!(error instanceof ServiceError))failure("database");
    stop();
    await release.rollback();
    throw error;
  }finally{release.finish();}
}
function serialize(task){
  const run=tail.then(task);
  tail=run.catch(()=>{});
  return run;
}
export function reconcileWithPreview(prepare,clock){
  return serialize(()=>execute("tick",[clock],null,prepare));
}
export function availableNow(op,args){
  return serialize(()=>execute(op,args,null,"availableNow"));
}
export function engine(op,args=[],owner,prepare){
  return serialize(()=>execute(op,args,owner,prepare));
}

// Share the embedded database connection and its transaction queue with the worker journal.
export function accountTransaction(task){
  return serialize(async()=>{
    const remote=Boolean(process.env.DATABASE_URL);
    const db=remote?await acquire():(local??=new PGlite(process.env.PARKING_DATA_DIR || fileURLToPath(new URL("../../.parking-data/",import.meta.url))));
    const release=watchConnection(db,remote);
    try{
      await db.query("BEGIN");
      if(remote)await db.query("SET LOCAL search_path TO public");
      const result=await task(db);
      await db.query("COMMIT");
      return result;
    }catch(e){if(!(e instanceof ServiceError))failure("database");await release.rollback();throw e;}
    finally{release.finish();}
  });
}

// Offline seed only. The caller holds the transaction
// and the journal lock. Never expose this operation through an HTTP route.
export async function importDemoCommands(db, commands, verify, append=false) {
  if(child || cursor)throw Error("Import requires a fresh worker");
  const proc=worker();
  try{
    let prior;
    if(append){
      await replay(db,()=>{if(child!==proc)throw Error("Worker interrupted")});
      prior=await send("state");
      if(prior.waiting.length)throw Error("Cannot dispatch an existing queue during import");
      // Do not let the allocator use an existing charger for synthetic history.
      const guards=prior.chargers.filter(c=>c.available);
      commands=[...guards.map(c=>["chargerStatus",c.id,false]),...commands,
        ...guards.map(c=>["chargerStatus",c.id,true])];
    }
    const lines=commands.map(([op,...args])=>encode(op,args));
    for(let i=0;i<lines.length;i+=128){
      const batch=lines.slice(i,i+128);
      if(child!==proc)throw Error("Worker interrupted");
      await send(batch.join("\n"),batch.length);
    }
    await send("getIndexCheck");
    const state=await send("state");
    if(child!==proc)throw Error("Worker interrupted");
    const additions=verify(state,prior);
    await db.query("INSERT INTO parking_engine_events(command) SELECT unnest($1::text[])",[lines]);
    if(append){
      // Only project the verified worker delta. Existing records remain untouched.
      for(const [table,key] of [["parking_slots","slots"],["chargers","chargers"],["reservations","bookings"],["charging_sessions","sessions"],["waiting_queue","waiting"]]){
        const rows=key==="waiting"?additions[key].map((r,i)=>({...r,position:i+1})):additions[key];
        await db.query("INSERT INTO parkvolt."+table+" SELECT * FROM jsonb_populate_recordset(NULL::parkvolt."+table+",$1::jsonb)",[JSON.stringify(rows)]);
      }
      return;
    }
    // Single projection initialization from the validated worker, like cold recovery.
    const waiting=state.waiting.map((row,index)=>({...row,position:index+1}));
    await db.query("SELECT parkvolt.refresh_facility($1::jsonb)",[JSON.stringify({...state,waiting})]);
  }finally{stop();cursor=0}
}
