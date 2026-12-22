import {activity,alertUser,issue,query,random,revoked} from "./security.js";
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
export async function login(email,password,oldToken,role="CUSTOMER",remember=false,agent="Unknown"){
  email=emailValue(email);
  if(typeof password!=="string"||!password.length||Buffer.byteLength(password)>256)throw new ServiceError(400,"Invalid password");
  await limitAttempt("account:"+email,10);
  const row=await accountTransaction(async db=>(await db.query("SELECT "+publicFields+",verified_at,password_hash FROM parking_users WHERE email=$1",[email])).rows[0]);
  const [,salt,expected]=row?.password_hash.split("$")??[];
  const actual=await hash(password,salt??dummySalt);
  if(!row||!timingSafeEqual(actual,Buffer.from(expected,"hex"))||row.status!=="ACTIVE"||row.role!==role ){
    if(row){
      const [count]=await accountTransaction(async db=>{
        await activity(db,row.id,'Login failed',agent)
        return query(db,"SELECT count(*)::int n FROM parking_activity WHERE user_id=$1 AND event='Login failed' AND at>now()-interval '15 minutes'",row.id)
      })
      if(count.n===5)await alertUser(row,'Repeated failed login attempts')
    }
    throw new ServiceError(401,"Invalid email or password")
  }
  const result=await accountTransaction(async db=>{
    const [active]=await query(db,"SELECT * FROM parking_users WHERE id=$1 AND password_hash=$2 AND status='ACTIVE' AND role=$3 FOR UPDATE",row.id,row.password_hash,role)
    if(!active)throw new ServiceError(401,"Invalid email or password")
    if(active.mfa_secret){
      const challenge=random()
      await query(db,"INSERT INTO parking_challenges(user_id,kind,digest,expires,remember) VALUES($1,'login',$2,now()+interval '3 minutes',$3) ON CONFLICT(user_id,kind) DO UPDATE SET digest=excluded.digest,expires=excluded.expires,remember=excluded.remember,created=now()",row.id,digest(challenge),remember)
      return {challenge}
    }
    return issue(db,active,oldToken,remember,agent)
  })
  return result
}
export async function sessionUser(token){
  if(!token)return;
  await migrate();
  const read=async db=>(await db.query("WITH touch AS (UPDATE public.parking_sessions SET seen=now() WHERE digest=$1 AND seen<now()-interval '2 minutes' AND expires_at>now()) SELECT u.id,u.email,u.name,u.role,u.status,u.verified_at FROM public.parking_sessions s JOIN public.parking_users u ON u.id=s.user_id WHERE digest=$1 AND expires_at>now() AND status='ACTIVE'",[digest(token)])).rows[0];
  // A single statement gets its own snapshot, without queuing behind unrelated engine work.
  if(!process.env.DATABASE_URL)return accountTransaction(read);
  try{return await read(getDatabasePool())}catch(error){failure("database");throw error}
}
export async function revoke(token){
  const {rows}=await accountTransaction(db=>db.query("DELETE FROM parking_sessions WHERE digest=$1 RETURNING user_id",[digest(token)]))
  if(rows.length)revoked.emit("check",rows[0].user_id)
}
