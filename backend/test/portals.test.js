import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { app } from "../src/app.js";
import { accountTransaction, closeEngine } from "../src/services/engine.js";
import { createAccount } from "../src/services/accounts.js";

test("both portals enforce role before creating sessions and consuming recovery tokens", async t => {
  delete process.env.DATABASE_URL;
  process.env.PARKING_DATA_DIR = "memory://";
  const server = app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const deliveries = [];
  app.locals.sendReset = (email,token,role) => deliveries.push({email,token,role});
  t.after(async()=>{server.close();delete app.locals.sendReset;await closeEngine()});
  async function post(path,body,status) {
    const res=await fetch("http://127.0.0.1:"+server.address().port+"/api/auth/"+path,{
      method:"POST",headers:{"content-type":"application/json","x-parking-request":"1"},body:JSON.stringify(body)
    });
    assert.equal(res.status,status,path);
    assert.equal(res.headers.has("set-cookie"),status===200 && path.endsWith("login"));
    return res.json();
  }
  const sql=(query)=>accountTransaction(db=>db.query(query));
  for(const role of ["ADMIN","CUSTOMER"]){
    const own=role==="ADMIN"?"admin/":"",other=own?"":"admin/";
    const identity={name:"Test",email:randomUUID()+"@example.test",password:randomUUID()};
    await createAccount(identity,role);
    const denied=await post(other+"login",{...identity,role,portal:role},401);
    assert.deepEqual(denied,await post(own+"login",{...identity,password:randomUUID()},401));
    assert.equal((await sql("SELECT * FROM parking_sessions")).rows.length,0);
    assert.equal((await post(own+"login",identity,200)).user.role,role);
    const forgot={email:identity.email};
    assert.deepEqual(await post(other+"forgot",forgot,200),await post(own+"forgot",forgot,200));
    assert.equal(deliveries.length,1);
    assert.equal(deliveries[0].role,role);
    const data={token:deliveries.pop().token,password:randomUUID()};
    await post(other+"reset",data,400);
    await sql("UPDATE parking_resets SET expires_at=now()-interval '1 second'");
    await post(own+"reset",data,400);
    await post(own+"forgot",forgot,200);
    data.token=deliveries.pop().token;
    await post(own+"reset",data,200);
    await post(own+"reset",data,400);
    assert.equal((await sql("SELECT * FROM parking_sessions")).rows.length,0);
    await post(own+"login",identity,401);
  }
});
