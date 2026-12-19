import {createAccount} from "../src/services/accounts.js";
import {closeEngine} from "../src/services/engine.js";
import {closeDatabasePool} from "../src/config/database.js";
try{
  if(!["PARKING_ADMIN_NAME","PARKING_ADMIN_EMAIL","PARKING_ADMIN_PASSWORD"].every(k=>process.env[k]))throw Object.assign(Error("Set PARKING_ADMIN_NAME, PARKING_ADMIN_EMAIL and PARKING_ADMIN_PASSWORD privately."),{status:400});
  await createAccount({name:process.env.PARKING_ADMIN_NAME,email:process.env.PARKING_ADMIN_EMAIL,password:process.env.PARKING_ADMIN_PASSWORD},"ADMIN");
  console.log("Administrator account created.");
}catch(error){
  console.error(error.status?error.message:"Administrator initialization failed.");
  process.exitCode=1;
}finally{await closeEngine();await closeDatabasePool();}
