import {Router} from 'express'
import {authenticated,administrator,token} from './auth.js'
import {digest,limitAttempt} from '../services/accounts.js'
import {accountTransaction as tx} from '../services/engine.js'
import {activity,alertUser,codes,factor,query,reauth,reject,revoked,run,setup} from '../services/security.js'
import {failure} from '../observability.js'

export const security=Router()
security.use(authenticated)
export async function recent(req,res,next){
 const [row]=await run("SELECT sid FROM parking_sessions WHERE digest=$1 AND user_id=$2 AND confirmed>now()-interval '5 minutes' AND expires_at>now()",digest(token(req)),req.user.id)
 if(!row)reject("Confirm your identity in Security and sessions first",428)
 next()
}
security.post('/confirm',async(req,res)=>{
 await reauth(req.user,req.body,token(req))
 res.json({ok:true})
})
security.get('/',async(req,res)=>{
 const id=req.user.id
 const [info]=await run("SELECT verified_at,mfa_secret IS NOT NULL AS enabled,deletion_requested FROM parking_users WHERE id=$1",id)
 const sessions=await run('SELECT sid,started,seen,device,expires_at,digest=$2 AS current FROM parking_sessions WHERE user_id=$1 AND expires_at>now() ORDER BY started DESC',id,digest(token(req)))
 const history=await run("SELECT event,device,at FROM parking_activity WHERE user_id=$1 AND at>now()-interval '90 days' ORDER BY at DESC LIMIT 60",id)
 res.json({...info,sessions,history})
})
security.post('/revoke',async(req,res)=>{
 const id=req.user.id,scope=req.body?.scope
 if(typeof scope!=='string')reject('Choose a session')
 const removed=await tx(async db=>{
 const rows=await query(db,"DELETE FROM parking_sessions WHERE user_id=$1 AND ($2='all' OR ($2='others' AND digest<>$3) OR sid::text=$2) RETURNING sid",id,scope,digest(token(req)))
 if(rows.length)await activity(db,id,'Session revoked')
 if(scope==='all')await query(db,"DELETE FROM parking_challenges WHERE user_id=$1 AND kind='login'",id)
 return rows.length
 })
 revoked.emit('check',id)
 if(removed)await alertUser(req.user,'Session revoked')
 res.json({removed})
})
security.post('/mfa/setup',administrator,recent,async(req,res)=>{
 const id=req.user.id
 await limitAttempt('setup:'+id,5)
 const {encrypted,secret}=setup(id)
 await tx(async db=>{
 const [u]=await query(db,'SELECT mfa_secret FROM parking_users WHERE id=$1 FOR UPDATE',id)
 if(u.mfa_secret)reject('Already enabled')
 await query(db,"INSERT INTO parking_challenges(user_id,kind,digest,secret,expires) VALUES($1,'setup',$2,$3,now()+interval '5 minutes') ON CONFLICT(user_id,kind) DO UPDATE SET digest=excluded.digest,secret=excluded.secret,expires=excluded.expires",id,digest('setup:'+token(req)),encrypted)
 })
 res.json({secret})
})
for(const action of ['enable','regenerate','disable']){
 security.post('/mfa/'+action,administrator,recent,async(req,res)=>{
 const id=req.user.id
 await limitAttempt('mfa:'+id,6)
 const message={enable:'Authenticator enabled',disable:'Authenticator disabled',regenerate:'Recovery codes replaced'}[action]
 const result=await tx(async db=>{
 const [u]=await query(db,'SELECT id,mfa_secret FROM parking_users WHERE id=$1 FOR UPDATE',id)
 const valid=await query(db,"SELECT sid FROM parking_sessions WHERE digest=$1 AND user_id=$2 AND expires_at>now() AND confirmed>now()-interval '5 minutes' FOR UPDATE",digest(token(req)),id)
 if(!valid.length)reject('Confirm your identity again',428)
 if(action==='enable'){
 const [pending]=await query(db,"SELECT secret FROM parking_challenges WHERE user_id=$1 AND kind='setup' AND digest=$2 AND expires>clock_timestamp()",id,digest('setup:'+token(req)))
 if(u.mfa_secret||!pending||!await factor(db,{id,mfa_secret:pending.secret},req.body?.code)){
 await activity(db,id,'MFA failed')
 return
 }
 await query(db,'UPDATE parking_users SET mfa_secret=$2 WHERE id=$1',id,pending.secret)
 }else{
 if(!u.mfa_secret)reject('Enable MFA first')
 if(action==='disable'){
 await query(db,'UPDATE parking_users SET mfa_secret=NULL,last_step=-1 WHERE id=$1',id)
 await query(db,'DELETE FROM parking_recovery WHERE user_id=$1',id)
 }
 }
 await query(db,"DELETE FROM parking_challenges WHERE user_id=$1",id)
 await query(db,"DELETE FROM parking_sessions WHERE user_id=$1 AND digest<>$2",id,digest(token(req)))
 await query(db,"UPDATE parking_sessions SET confirmed=NULL WHERE user_id=$1",id)
 await activity(db,id,message)
 return {codes:action==='disable'?[]:await codes(db,id)}
 })
 if(!result)reject()
 revoked.emit('check',id)
 await alertUser(req.user,message)
 res.json(result)
 })
}
function driver(req,res,next){
 if(req.user.role!=='CUSTOMER')reject('Customer required',403)
 next()
}
security.get('/export',driver,recent,async(req,res)=>{
 const id=req.user.id
 const data=await tx(async db=>({
 account:(await query(db,'SELECT id,name,email,phone,preferred_connector,preferred_floor,created_at,verified_at FROM parking_users WHERE id=$1',id))[0],
 vehicles:await query(db,'SELECT * FROM parking_vehicles WHERE owner=$1',id),
 visits:await query(db,'SELECT * FROM parking_vehicle_history WHERE owner=$1',id),
 reservations:await query(db,'SELECT * FROM parkvolt.reservations WHERE customer=$1',id),
 charging:await query(db,'SELECT * FROM parkvolt.charging_sessions WHERE customer=$1',id),
 queue:await query(db,'SELECT * FROM parkvolt.waiting_queue WHERE customer=$1',id),
 bills:await query(db,'SELECT invoice,kind,reference,location,begins,seconds,discount,rate,subtotal,tax,total,status,issued,refund_due,refund_status FROM parking_bills WHERE customer=$1',id)
 }))
 res.attachment('parkvolt.json').json(data)
})
security.post('/deletion',driver,recent,async(req,res)=>{
 if(req.body?.confirm!=='REQUEST')reject('Confirmation required')
 await run('UPDATE parking_users SET deletion_requested=coalesce(deletion_requested,now()) WHERE id=$1',req.user.id)
 res.json({requested:true})
})
security.get('/audit',administrator,async(req,res)=>{
 const {search='',action='',actor='',from='',to='',page='0',csv=''}=req.query
 if(![search,action,actor,from,to,page,csv].every(v=>typeof v==='string'&&v.length<=120)||!/^\d{1,6}$/.test(page)||[from,to].some(v=>v&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)))reject('Invalid filters')
 const rows=await run("SELECT at,actor,action,resource,result,request FROM parking_audit WHERE strpos(lower(action||' '||resource||' '||request::text),lower($1))>0 AND strpos(lower(action),lower($2))>0 AND strpos(actor::text,$3)>0 AND ($4='' OR at>=nullif($4,'')::date) AND ($5='' OR at<nullif($5,'')::date+1) ORDER BY at DESC,id DESC LIMIT 25 OFFSET $6",search,action,actor,from,to,Number(page)*25)
 if(!csv)return res.json(rows)
 const cell=v=>'"'+String(v instanceof Date?v.toISOString():v).replace(/^[\s=+@-]/,"'$&").replaceAll('"','""')+'"'
 res.attachment('audit.csv').send(['UTC,Admin,Action,Resource,HTTP,Request',...rows.map(row=>Object.values(row).map(cell).join(','))].join('\r\n'))
})
export function audit(req,res,next){
 if(!['GET','HEAD','OPTIONS'].includes(req.method)){
 res.once('finish',()=>{
 if(req.user?.role!=='ADMIN'||!req.route)return
 const action=req.method+' '+(req.originalUrl.startsWith('/api/security/')?'security':req.originalUrl.startsWith('/api/billing/')?'billing':'')+req.route.path
 const id=req.auditId||(/^\/api\/(parking|reservations|queue|charging|chargers)(?:[/?]|$)/.test(req.originalUrl)?req.body?.id:null)
 const resource=typeof id==='string'&&/^[a-z0-9_-]{1,64}$/i.test(id)&&!/^([a-f0-9]{32}|[a-f0-9]{64})$/i.test(id)?id:'—'
 run("INSERT INTO parking_audit(actor,action,resource,result,request) VALUES($1,$2,$3,$4,$5)",req.user.id,action,resource,res.statusCode,res.getHeader('X-Request-ID')).catch(()=>failure('database'))
 })
 }
 next()
}
