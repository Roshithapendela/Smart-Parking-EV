import {app} from "../src/app.js";
import {engine,closeEngine} from "../src/services/engine.js";
import {getDatabasePool,closeDatabasePool} from "../src/config/database.js";
import {randomBytes} from "node:crypto";
import {once} from "node:events";
import assert from "node:assert/strict";
const url=new URL(process.env.DATABASE_URL);
assert.ok(process.env.PARKVOLT_ISOLATED==="1" && url.hostname==="127.0.0.1" && url.username==="parkvolt");
const pool=getDatabasePool();
const server=app.listen(0,"127.0.0.1");
await once(server,"listening");
const base="http://127.0.0.1:"+server.address().port+"/api/";
const credentials={email:"load@example.test",password:randomBytes(32).toString("hex")};
const post=(path,body)=>fetch(base+"auth/"+path,{method:"POST",headers:{"Content-Type":"application/json","X-Parking-Request":"1"},body:JSON.stringify(body)});
let sample;
try {
 assert.equal((await post("register",{...credentials,name:"Load"})).status,201);
 const login=await post("login",credentials);
 assert.equal(login.status,200);
 const cookie=login.headers.get("set-cookie").split(";")[0];
 for(let i=0;i<100;i++)await engine("slot",["L"+i,i%5,100,true]);
 await closeEngine();
 let start=performance.now();
 assert.equal((await engine("state")).slots.length,100);
 const restart=performance.now()-start;
 start=performance.now();
 for(let i=0;i<20;i++)await engine("book",["R"+i,"L"+i,"Local",100,200]);
 const booking=(performance.now()-start)/20;
 let peak=0,active=0,queued=0;
 sample=setInterval(()=>{peak=Math.max(peak,process.memoryUsage().rss);active=Math.max(active,pool.totalCount-pool.idleCount);queued=Math.max(queued,pool.waitingCount)},5);
 const get=async i=>{const r=await fetch(base+"parking?floor="+(i%5),{headers:{cookie}});if(!r.ok|| (await r.json()).length!==20)throw Error("unexpected response "+r.status)};
 for(let i=0;i<20;i++)await get(i);
 for(let round=0;round<3;round++){
 const latency=[];let errors=0;
 start=performance.now();
 await Promise.all(Array.from({length:8},async(_,k)=>{for(let i=0;i<50;i++){
 const t=performance.now();try{await get(i+k)}catch{errors++}latency.push(performance.now()-t);
 }}));
 const rate=400000/(performance.now()-start);
 latency.sort((a,b)=>a-b);
 console.log(JSON.stringify({round,median:latency[199],p95:latency[379],rate,errors,rssMiB:peak/1048576,active,queued,restart,booking}));
 assert.equal(errors,0);
 }
}finally{
 clearInterval(sample);server.close();await closeEngine();await closeDatabasePool();
}
