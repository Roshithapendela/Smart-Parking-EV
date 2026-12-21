import {randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync,unlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createServer} from "node:net";
import {once} from "node:events";
import {fileURLToPath} from "node:url";

const binaries=process.env.PG_BIN || (process.platform==="win32"?"C:/Program Files/PostgreSQL/18/bin":"");
const root=mkdtempSync(join(tmpdir(),"parkvolt-test-"));
const dir=join(root,"data");
const secret=join(root,"init-password");
const password=randomBytes(32).toString("hex");
const listener=createServer();
listener.listen(0,"127.0.0.1");
await once(listener,"listening");
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
delete process.env.DATABASE_URL;
delete process.env.NEON_TEST_DATABASE_URL;
function pg(command,args){
  const result=spawnSync(join(binaries,command),args,{stdio:"ignore",windowsHide:true});
  if(result.status!==0)throw new Error(command+" failed. Check PG_BIN and local PostgreSQL permissions. "+(result.error?.code||""));
}
function run(script,phase){
  const result=spawnSync(process.execPath,[script,...(phase?[phase]:[])],{
    cwd:fileURLToPath(new URL("../",import.meta.url)),stdio:"inherit",windowsHide:true
  });
  if(result.status!==0)throw new Error("Local verification failed at "+(phase||script));
}
let started=false;
try{
  writeFileSync(secret,password+"\n",{mode:0o600});
  pg("initdb",["-D",dir,"-U","parkvolt","--auth=scram-sha-256","--pwfile="+secret,"--encoding=UTF8","--locale=C"]);
  unlinkSync(secret);
  pg("pg_ctl",["-D",dir,"-l",join(dir,"server.log"),"-o","-h 127.0.0.1 -p "+port,"-w","start"]);
  started=true;
  process.env.DATABASE_URL="postgresql://parkvolt:"+password+"@127.0.0.1:"+port+"/postgres?sslmode=disable";
  process.env.PARKVOLT_ISOLATED="1";
  run("scripts/migrate.js");
  if(process.argv.includes("--profile"))run("scripts/profile-http.js");
  else {
    run("scripts/pg-check.js","create");
    run("scripts/migrate.js");
    run("scripts/pg-check.js","recover");
    run("scripts/pg-check.js","failures");
  }
}finally{
  if(started)pg("pg_ctl",["-D",dir,"-m","fast","-w","stop"]);
  rmSync(root,{recursive:true,force:true,maxRetries:5});
}
