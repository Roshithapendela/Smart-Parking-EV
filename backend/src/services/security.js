import {randomBytes,createCipheriv,createDecipheriv,timingSafeEqual} from 'node:crypto'
import {TOTP,Secret} from 'otpauth'
import {digest,hash,limitAttempt} from './accounts.js'
import {accountTransaction as tx,ServiceError} from './engine.js'
import {sendBrevo} from './brevo.js'
import {failure} from '../observability.js'
import {EventEmitter} from 'node:events'

export const revoked=new EventEmitter()
revoked.setMaxListeners(0)
export function device(ua=''){
 const browser=/Edg/.test(ua)?'Edge':/Firefox/.test(ua)?'Firefox':/Chrome/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'Other'
 return browser+' · '+(/Android/.test(ua)?'Android':/iPhone|iPad/.test(ua)?'iOS':/Windows/.test(ua)?'Windows':/Mac/.test(ua)?'Mac':/Linux/.test(ua)?'Linux':'Unknown')
}
export const random=()=>randomBytes(32).toString('hex')
export const reject=(message='Invalid or expired code',status=400)=>{throw new ServiceError(status,message)}
export const query=(db,sql,...args)=>db.query(sql,args).then(r=>r.rows)
export const run=(sql,...args)=>tx(db=>query(db,sql,...args))
export const bounded=(n,def,max)=>Number.isInteger(+n)&&+n>0&&+n<=max?+n:def
export async function activity(db,id,event,agent='Unknown'){
 await query(db,'INSERT INTO parking_activity(user_id,event,device) VALUES($1,$2,$3)',id,event,agent)
 await query(db,"DELETE FROM parking_activity WHERE at<now()-interval '90 days'")
}
export async function alertUser(user,message){
 try{
  if(user.role==='CUSTOMER'&&!user.verified_at)return
  await limitAttempt('notice:'+user.id+message,1)
  await limitAttempt('alerts:'+user.id,5)
  const {status}=await sendBrevo(user.email,'security',{message})
  if(['failed','retry'].includes(status))failure('email')
 }catch(e){if(e.status!==429)failure('email')}
}
export async function sendVerification(user,deliver){
 if(user.verified_at)reject('Email already verified',409)
 await limitAttempt('verify:'+user.id,4)
 const token=random(),minutes=bounded(process.env.VERIFY_MINUTES,30,1440)
 const rows=await run("INSERT INTO parking_challenges(user_id,kind,digest,expires) VALUES($1,'verify',$2,now()+$3*interval '1 minute') ON CONFLICT(user_id,kind) DO UPDATE SET digest=excluded.digest,created=now(),expires=excluded.expires WHERE parking_challenges.created<=now()-interval '60 seconds' RETURNING user_id",user.id,digest(token),minutes)
 if(!rows.length)reject('Wait one minute before resending',429)
 try{
 if(deliver)await deliver(user.email,token)
 else if((await sendBrevo(user.email,'verify',{token,message:'Valid for '+minutes+' minutes.'})).status!=='accepted')return false
 return true
 }catch{failure('email');return false}
}
export async function verify(token){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))reject()
 await tx(async db=>{
 const [row]=await query(db,"DELETE FROM parking_challenges WHERE digest=$1 AND kind='verify' AND expires>clock_timestamp() RETURNING user_id",digest(token))
 if(!row)reject('Link invalid, expired or already used')
 const changed=await query(db,"UPDATE parking_users SET verified_at=now() WHERE id=$1 AND status='ACTIVE' AND verified_at IS NULL RETURNING id",row.user_id)
 if(!changed.length)reject()
 await activity(db,row.user_id,'Email verified')
 })
}
function key(){
 const k=process.env.PARKVOLT_MFA_KEY
 if(!/^[a-f0-9]{64}$/i.test(k||''))reject('Authenticator key is not configured',503)
 return Buffer.from(k,'hex')
}
export function setup(id){
 const secret=new Secret({size:20}).base32
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv)
 cipher.setAAD(Buffer.from(id))
 const encrypted=Buffer.concat([iv,cipher.update(secret),cipher.final(),cipher.getAuthTag()]).toString('base64')
 return {secret,encrypted}
}
export async function factor(db,user,code,allowRecovery=false){
 if(typeof code!=='string')return
 if(allowRecovery&&/^[a-f0-9]{32}$/i.test(code)){
 const used=await query(db,'DELETE FROM parking_recovery WHERE user_id=$1 AND digest=$2 RETURNING user_id',user.id,digest(code.toLowerCase()))
 if(used.length)return 'Recovery code used'
 }
 if(!/^\d{6}$/.test(code)||!user.mfa_secret)return
 const b=Buffer.from(user.mfa_secret,'base64')
 const cipher=createDecipheriv('aes-256-gcm',key(),b.subarray(0,12))
 cipher.setAAD(Buffer.from(user.id))
 cipher.setAuthTag(b.subarray(-16))
 const secret=Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]).toString()
 const timestamp=Date.now()
 const offset=new TOTP({secret}).validate({token:code,timestamp,window:1})
 if(offset===null)return
 const step=Math.floor(timestamp/30000)+offset
 const updated=await query(db,'UPDATE parking_users SET last_step=$2 WHERE id=$1 AND last_step<$2 RETURNING id',user.id,step)
 if(updated.length)return 'MFA success'
}
export async function codes(db,id){
 const list=Array.from({length:10},()=>randomBytes(16).toString('hex'))
 await query(db,'DELETE FROM parking_recovery WHERE user_id=$1',id)
 await query(db,'INSERT INTO parking_recovery SELECT $1,unnest($2::text[])',id,list.map(digest))
 return list
}
export async function issue(db,user,oldToken,remember,agent){
 const admin=user.role==='ADMIN'
 const hours=remember?(admin?12:bounded(process.env.REMEMBER_HOURS,336,720)):(admin?2:8)
 const token=random()
 const [prior]=await query(db,"SELECT count(*)::int n,bool_or(device=$2) known FROM parking_activity WHERE user_id=$1 AND event='Signed in'",user.id,agent)
 await query(db,'DELETE FROM parking_sessions WHERE digest=$1 OR expires_at<=now()',digest(oldToken))
 await query(db,'DELETE FROM parking_sessions WHERE sid IN (SELECT sid FROM parking_sessions WHERE user_id=$1 ORDER BY started DESC OFFSET $2)',user.id,admin?2:7)
 await query(db,"INSERT INTO parking_sessions(digest,user_id,expires_at,device,confirmed) VALUES($1,$2,now()+$3*interval '1 hour',$4,now())",digest(token),user.id,hours,agent)
 await query(db,'DELETE FROM parking_auth_limits WHERE key=$1',digest('account:'+user.email))
 await activity(db,user.id,'Signed in',agent)
 const {id,name,email,role,status,verified_at}=user
 return {user:{id,name,email,role,status,verified_at},token,maxAge:hours*3600000,newDevice:prior.n>0&&!prior.known}
}
export async function challenge(value,code,oldToken,agent){
 if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))reject()
 await limitAttempt('challenge:'+digest(value),5)
 const result=await tx(async db=>{
 const [user]=await query(db,"SELECT u.*,c.remember FROM parking_users u JOIN parking_challenges c ON c.user_id=u.id WHERE c.digest=$1 AND kind='login' AND expires>clock_timestamp() AND role='ADMIN' AND status='ACTIVE' AND mfa_secret IS NOT NULL FOR UPDATE OF u",digest(value))
 if(!user)return
 const event=await factor(db,user,code,true)
 await activity(db,user.id,event||'MFA failed',agent)
 if(!event)return
 const removed=await query(db,"DELETE FROM parking_challenges WHERE digest=$1 AND expires>clock_timestamp() RETURNING user_id",digest(value))
 if(!removed.length)reject()
 return {...await issue(db,user,oldToken,user.remember,agent),event}
 })
 if(!result)reject()
 if(result.event==='Recovery code used')await alertUser(result.user,result.event)
 return result
}
export async function reauth(user,body,token){
 await limitAttempt('reauth:'+user.id,6)
 const p=body?.password
 if(typeof p!=='string'||!p||p.length>256)reject()
 const ok=await tx(async db=>{
 const [row]=await query(db,"SELECT * FROM parking_users WHERE id=$1 AND status='ACTIVE' FOR UPDATE",user.id)
 if(!row)return
 const [,salt,expected]=row.password_hash.split('$')
 if(!timingSafeEqual(await hash(p,salt),Buffer.from(expected,'hex')))return
 if(row.mfa_secret){
 const event=await factor(db,row,body.code)
 await activity(db,user.id,event||'MFA failed')
 if(!event)return
 }
 return (await query(db,'UPDATE parking_sessions SET confirmed=now() WHERE digest=$1 AND user_id=$2 AND expires_at>now() RETURNING sid',digest(token),user.id)).length
 })
 if(!ok)reject('Check your password and use a fresh authenticator code')
}
