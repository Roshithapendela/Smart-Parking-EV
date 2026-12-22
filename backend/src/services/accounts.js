import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from "node:crypto";
import {promisify} from "node:util";
import {failure} from "../observability.js";
import {getDatabasePool} from "../config/database.js";
import {applyMigrations} from "./migrations.js";
import {accountTransaction,ServiceError} from "./engine.js";

const derive=promisify(scrypt);
const dummySalt=randomBytes(16).toString("hex");
const publicFields="id,name,email,role,status";
export const lifetime=8*60*60*1000;
export const digest=value=>createHash("sha256").update(value).digest("hex");
// A new pool (including after restart) must verify schema once. Retry failed checks.
const migrations = new WeakMap();
export async function migrate(){
  if(!process.env.DATABASE_URL) return accountTransaction(applyMigrations);
  const pool=getDatabasePool();
  if(!migrations.has(pool)){
    migrations.set(pool,accountTransaction(applyMigrations).catch(error=>{
      migrations.delete(pool);
      throw error;
    }));
  }
  return migrations.get(pool);
}
export function emailValue(email){
  if(typeof email!=="string"||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email.trim())||email.split("@").length!==2)
    throw new ServiceError(400,"Enter a valid email address");
  return email.trim().toLowerCase();
}
export async function hash(password,salt){
  return derive(password,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024});
}
export async function prepareAccount({name,email,password}){
  email=emailValue(email);
  if(typeof name!=="string"||!name.trim()||name.length>100||typeof password!=="string"||password.length<15||Buffer.byteLength(password)>256)
    throw new ServiceError(400,"Enter a name and a password of at least 15 characters and at most 256 bytes");
  const salt=randomBytes(16).toString("hex");
  const encoded="scrypt1$"+salt+"$"+(await hash(password,salt)).toString("hex");
  return {name:name.trim(),email,encoded};
}
export async function createAccount(fields,role="CUSTOMER"){
  const {name,email,encoded}=await prepareAccount(fields);
  await migrate();
  return accountTransaction(async db=>{
    const result=await db.query("INSERT INTO parking_users(id,name,email,password_hash,role) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING RETURNING "+publicFields,[randomUUID(),name.trim(),email,encoded,role]);
    if(!result.rows.length)throw new ServiceError(409,"Account could not be created");
    return result.rows[0];
  });
}
export async function limitAttempt(key,max){
  await migrate();
  const attempts=await accountTransaction(async db=>{
    await db.query("DELETE FROM parking_auth_limits WHERE expires_at<=now()");
    const r=await db.query("INSERT INTO parking_auth_limits VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET attempts=parking_auth_limits.attempts+1 RETURNING attempts",[digest(key)]);
    return r.rows[0].attempts;
  });
  if(attempts>max)throw new ServiceError(429,"Too many attempts. Try again later.");
}
export async function login(email,password,oldToken,role="CUSTOMER"){
  email=emailValue(email);
  if(typeof password!=="string"||!password.length||Buffer.byteLength(password)>256)throw new ServiceError(400,"Invalid password");
  await limitAttempt("account:"+email,10);
  const row=await accountTransaction(async db=>(await db.query("SELECT "+publicFields+",password_hash FROM parking_users WHERE email=$1",[email])).rows[0]);
  const [,salt,expected]=row?.password_hash.split("$")??[];
  const actual=await hash(password,salt??dummySalt);
  if(!row||!timingSafeEqual(actual,Buffer.from(expected,"hex"))||row.status!=="ACTIVE"||row.role!==role)throw new ServiceError(401,"Invalid email or password");
  const token=randomBytes(32).toString("hex");
  await accountTransaction(async db=>{
    const active=await db.query("SELECT id FROM parking_users WHERE id=$1 AND password_hash=$2 AND status='ACTIVE' AND role=$3 FOR UPDATE",[row.id,row.password_hash,role]);
    if(!active.rows.length)throw new ServiceError(401,"Invalid email or password");
    await db.query("DELETE FROM parking_sessions WHERE digest=$1 OR expires_at<=now()",[digest(oldToken)]);
    await db.query("INSERT INTO parking_sessions VALUES($1,$2,now()+interval '8 hours')",[digest(token),row.id]);
    await db.query("DELETE FROM parking_auth_limits WHERE key=$1",[digest("account:"+email)]);
  });
  delete row.password_hash;
  return {user:row,token};
}
export async function sessionUser(token){
  if(!token)return;
  await migrate();
  const read=async db=>(await db.query("SELECT u.id,u.email,u.name,u.role,u.status FROM public.parking_sessions s JOIN public.parking_users u ON u.id=s.user_id WHERE digest=$1 AND expires_at>now() AND status='ACTIVE'",[digest(token)])).rows[0];
  // A single statement gets its own snapshot, without queuing behind unrelated engine work.
  if(!process.env.DATABASE_URL)return accountTransaction(read);
  try{return await read(getDatabasePool())}catch(error){failure("database");throw error}
}
export function revoke(token){
  return accountTransaction(db=>db.query("DELETE FROM parking_sessions WHERE digest=$1",[digest(token)]));
}
