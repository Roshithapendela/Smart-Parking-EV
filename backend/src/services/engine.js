import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { getDatabasePool } from "../config/database.js";
import { PGlite } from "@electric-sql/pglite";

const fields = {
  slots:["id","floor","rate","available","ev","maintenance"],
  chargers:["id","slot","connector","power"], bookings:["id","slot","customer","start","end","status"],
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
    if(["OK","INVALID","CONFLICT"].includes(line)){
      pending=undefined;
      if(line==="OK")current.resolve(current.state);
      else current.reject(new ServiceError(line==="INVALID"?400:409,line==="INVALID"?"Invalid input":"Operation conflicts with the current facility state"));
      return;
    }
    const [kind,...cells]=line.split(" ");
    if(fields[kind]?.length!==cells.length){fail(proc);return;}
    const row={};
    fields[kind].forEach((key,i)=>{
      const cell=cells[i];
      row[key]=cell.startsWith("x")?Buffer.from(cell.slice(1),"hex").toString():
        ["available","ev","maintenance"].includes(key)?cell==="1":Number(cell);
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
async function execute(op,args){
  const line=[op,...args.map(v=>"x"+Buffer.from(String(v)).toString("hex"))].join(" ");
  // Each transaction catches this worker up with other committed writers before validation.
  const remote=Boolean(process.env.DATABASE_URL);
  const client=remote ? await getDatabasePool().connect() :
    (local??=new PGlite(process.env.PARKING_DATA_DIR || fileURLToPath(new URL("../../.parking-data/",import.meta.url))));
  try{
    await client.query("BEGIN");
    if(remote)await client.query("SELECT pg_advisory_xact_lock(58792133)");
    await client.query("CREATE TABLE IF NOT EXISTS parking_engine_events (id BIGSERIAL PRIMARY KEY, command TEXT NOT NULL)");
    const history=await client.query("SELECT id, command FROM parking_engine_events WHERE id > $1 ORDER BY id",[cursor]);
    for(const event of history.rows){await send(event.command);cursor=event.id;}
    const result=await send(line);
    if(op!=="state"){
      const saved=await client.query("INSERT INTO parking_engine_events(command) VALUES ($1) RETURNING id",[line]);
      cursor=saved.rows[0].id;
    }
    await client.query("COMMIT");
    return result;
  }catch(error){
    // Even a rejected request may have dispatched earlier queued jobs. Rebuild from committed history.
    stop();
    await client.query("ROLLBACK").catch(()=>{});
    throw error;
  }finally{if(remote)client.release();}
}
export function engine(op,args=[]){
  const run=tail.then(()=>execute(op,args));
  tail=run.catch(()=>{});
  return run;
}
