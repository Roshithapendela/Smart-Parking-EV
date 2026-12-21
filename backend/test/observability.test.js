import {test} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {createServer} from "node:net";
import {app} from "../src/app.js";
import {closeDatabasePool} from "../src/config/database.js";

test("an unavailable database fails readiness without disclosing request data",async t=>{
  const dead=createServer();
  dead.listen(0,"127.0.0.1");
  await once(dead,"listening");
  process.env.DATABASE_URL="postgresql://127.0.0.1:"+dead.address().port+"/postgres";
  await new Promise(resolve=>dead.close(resolve));
  process.env.REQUEST_LOG="1";
  const rows=[];
  for(const key of ["log","error"])t.mock.method(console,key,value=>rows.push(JSON.parse(value)));
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(async()=>{server.close();await closeDatabasePool()});
  const url="http://127.0.0.1:"+server.address().port+"/api/";
  const r=await fetch(url+"ready?private=canary",{headers:{"X-Request-ID":"canary",cookie:"test=canary"}});
  assert.equal(r.status,503);
  assert.deepEqual(await r.json(),{status:"unavailable"});
  assert.equal((await fetch(url+"health")).status,200);
  assert.ok(rows.some(row=>row.component==="database" && row.requestId===r.headers.get("x-request-id")));
  assert.ok(rows.some(row=>row.event==="http" && row.status===503));
  assert.ok(!JSON.stringify(rows).includes("canary"));
});
