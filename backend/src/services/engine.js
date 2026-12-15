import {applyMigrations} from "./migrations.js";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { getDatabasePool } from "../config/database.js";
import { PGlite } from "@electric-sql/pglite";

const fields = {
  slots:["id","floor","rate","available","ev","maintenance"],
  chargers:["id","slot","connector","power","enabled","available"], bookings:["id","slot","customer","start","end","status"],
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
  stop();pending?.reject(new ServiceError(503,"Parking engine unavailable"));pending=undefined;
}
function worker() {
  if(child)return child;
  const name="parking_worker"+(process.platform==="win32"?".exe":"");
  const proc=spawn(fileURLToPath(new URL("../../../dsa-engine/build/"+name,import.meta.url)),[],
    {stdio:["pipe","pipe","inherit"],windowsHide:true});
  child=proc;
  proc.on("error",()=>fail(proc));proc.on("exit",()=>fail(proc));proc.stdin.on("error",()=>fail(proc));
  createInterface({input:proc.stdout}).on("line",line=>{
    if(proc!==child || !pending)return;
    const current=pending;
    if(["OK","INVALID","CONFLICT","MISSING"].includes(line)){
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
        ["enabled","available","ev","maintenance"].includes(key)?cell==="1":Number(cell);
    });
    current.state[kind].push(row);
  });
  return proc;
}
async function send(line){
  const proc=worker();
  const timer=setTimeout(()=>fail(proc),15000);
  try{return await new Promise((resolve,reject)=>{
    pending={resolve,reject,state:Object.fromEntries(Object.keys(fields).map(k=>[k,[]]))};
    proc.stdin.write(line+"\n");
  });}finally{clearTimeout(timer);}
}
// A checked-out pg client can emit an error between SQL calls while C++ is working.
function watchConnection(db,remote){
  let broken=false;
  const lost=()=>{broken=true;};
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
async function execute(op,args,owner){
  const line=[op,...args.map(v=>"x"+Buffer.from(String(v)).toString("hex"))].join(" ");
  // Each transaction catches this worker up with other committed writers before validation.
  const remote=Boolean(process.env.DATABASE_URL);
  const client=remote ? await getDatabasePool().connect() :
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
    const history=await client.query("SELECT id, command FROM parking_engine_events WHERE id > $1 ORDER BY id",[cursor]);
    for(const event of history.rows){await send(event.command);cursor=event.id;}
    if(owner){
      const [read,collection]=op==="cancelBooking"?["getBookings","bookings"]:["getWaiting","waiting"];
      const rows=(await send(read))[collection];
      if(!rows.some(row=>row.id===args[0] && row.customer===owner))throw new ServiceError(404,"Record not found");
    }
    const result=await send(line);
    const changed=op!=="state" && !op.startsWith("get");
    if(changed){
      const saved=await client.query("INSERT INTO parking_engine_events(command) VALUES ($1) RETURNING id",[line]);
      cursor=saved.rows[0].id;
    }
    if(changed || (recovering && history.rows.length)){
      const snapshot=op==="state"?result:await send("state");
      const waiting=snapshot.waiting.map((request,index)=>({...request,position:index+1}));
      await client.query("SELECT parkvolt.refresh_facility($1::jsonb)",[JSON.stringify({...snapshot,waiting})]);
    }
    await client.query("COMMIT");
    return result;
  }catch(error){
    // Even a rejected request may have dispatched earlier queued jobs. Rebuild from committed history.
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
export function engine(op,args=[],owner){
  return serialize(()=>execute(op,args,owner));
}

// Share the embedded database connection and its transaction queue with the worker journal.
export function accountTransaction(task){
  return serialize(async()=>{
    const remote=Boolean(process.env.DATABASE_URL);
    const db=remote?await getDatabasePool().connect():(local??=new PGlite(process.env.PARKING_DATA_DIR || fileURLToPath(new URL("../../.parking-data/",import.meta.url))));
    const release=watchConnection(db,remote);
    try{
      await db.query("BEGIN");
      if(remote)await db.query("SET LOCAL search_path TO public");
      const result=await task(db);
      await db.query("COMMIT");
      return result;
    }catch(e){await release.rollback();throw e;}
    finally{release.finish();}
  });
}
