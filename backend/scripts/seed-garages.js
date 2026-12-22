import { generateDemoData } from "../../frontend/src/mocks/generateDemoData.js";
import { seedGarages } from "../src/services/seedGarages.js";
import { getDatabasePool,closeDatabasePool } from "../src/config/database.js";
import { statSync } from "node:fs";

async function main(){
 const [mode,confirmation,backup]=process.argv.slice(2);
 const target=new URL(process.env.DATABASE_URL);
 if(!target.hostname.endsWith(".neon.tech"))throw Error();
 const apply=mode==="--apply";
 if(apply && (target.pathname!=="/"+confirmation || !statSync(backup).isFile() || !statSync(backup).size))throw Error();
 if(!apply && mode!=="--dry-run")throw Error();
 const db=await getDatabasePool().connect();
 try {
   await db.query(apply?"BEGIN":"BEGIN READ ONLY");
   if(apply){
     await db.query("SET LOCAL lock_timeout='3s'");
     await db.query("LOCK TABLE parking_vehicles IN SHARE ROW EXCLUSIVE MODE");
     if((await db.query("SELECT current_database() AS name")).rows[0].name!==confirmation)throw Error();
   }
   const users=generateDemoData().users;
   const n=await seedGarages(db,users,apply);
   await db.query(apply?"COMMIT":"ROLLBACK");
   console.log(apply?"Added synthetic default vehicles":"Would add synthetic default vehicles",n);
 } catch(e){await db.query("ROLLBACK");throw e}
 finally{db.release()}
}
try{await main()}catch{console.error("Garage seed stopped. Check target, options, schema and backup.");process.exitCode=1}
finally{await closeDatabasePool()}
