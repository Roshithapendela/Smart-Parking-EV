import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {TOTP} from 'otpauth'
import {app} from '../src/app.js'
import {createAccount} from '../src/services/accounts.js'
import {run} from '../src/services/security.js'
import {closeEngine} from '../src/services/engine.js'

test('verification, devices, revocation, identity checks, audit, MFA and recovery',async t=>{
 delete process.env.DATABASE_URL
 process.env.PARKING_DATA_DIR='memory://'
 process.env.PARKVOLT_MFA_KEY=randomBytes(32).toString('hex')
 let link
 app.locals.sendVerification=(_,v)=>{link=v}
 const server=app.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(async()=>{server.closeAllConnections();server.close();await closeEngine()})
 const base='http://127.0.0.1:'+server.address().port+'/api/'
 async function call(path,status,body,cookie=''){
 const r=await fetch(base+path,{method:body?'POST':'GET',headers:{cookie,'content-type':'application/json','X-Parking-Request':'1'},body:body?JSON.stringify(body):undefined})
 assert.equal(r.status,status,path)
 const data=path.includes('csv=')?await r.text():await r.json()
 return {...data,cookie:r.headers.get('set-cookie')?.split(';')[0]}
 }
 const u={name:'Customer',email:'c@example.test',password:randomUUID()}
 const a={name:'Admin',email:'a@example.test',password:randomUUID()}
 await createAccount(a,'ADMIN')
 await call('auth/register',201,u)
 const c=(await call('auth/login',200,{...u,remember:true})).cookie
 for(const path of ['reservations','charging/allocate','queue'])await call(path,403,{},c)
 await call('auth/resend',429,{},c)
 await run("UPDATE parking_challenges SET expires=now(),created=now()-interval '2 minutes'")
 await call('auth/verify',400,{token:link})
 await call('auth/resend',200,{},c)
 await call('auth/verify',200,{token:link})
 await call('auth/verify',400,{token:link})
 await call('auth/resend',409,{},c)
 await call('security/audit',403,null,c)
 const profile=await call('security',200,null,c)
 assert.ok(new Date(profile.sessions[0].expires_at)-Date.now()>86400000)
 assert.equal((await call('security/export?user=other',200,null,c)).account.email,u.email)
 await call('security/deletion',400,{},c)
 await run("UPDATE parking_sessions SET confirmed=NULL")
 await call('security/export',428,null,c)
 await call('security/confirm',200,u,c)
 await call('security/deletion',200,{confirm:'REQUEST'},c)
 const other=(await call('auth/login',200,u)).cookie
 const stream=await fetch(base+'events',{headers:{cookie:other},signal:AbortSignal.timeout(5000)})
 await call('security/revoke',200,{scope:profile.sessions[0].sid},other)
 await call('auth/me',401,null,c)
 await call('security/revoke',200,{scope:'all'},other)
 assert.match(await stream.text(),/event: expired/)
 await call('auth/me',401,null,other)
 const admin=(await call('auth/admin/login',200,a)).cookie
 const {secret}=await call('security/mfa/setup',200,{},admin)
 const otp=new TOTP({secret})
 const code=otp.generate()
 const {codes}=await call('security/mfa/enable',200,{code},admin)
 assert.equal(codes.length,10)
 assert.ok((await run('SELECT mfa_secret FROM parking_users WHERE role=\'ADMIN\''))[0].mfa_secret!==secret)
 await call('security/mfa/regenerate',428,{},admin)
 await call('security/audit?csv=1',200,null,admin)
 assert.ok((await run('SELECT * FROM parking_audit')).length)
 await assert.rejects(run('DELETE FROM parking_audit'))
 const start=async()=>{
 const r=await call('auth/admin/login',202,a)
 assert.ok(!r.cookie)
 return r.challenge
 }
 let challenge=await start()
 const submit=(status,code)=>call('auth/admin/challenge',status,{challenge,code})
 await submit(400,code)
 for(let n=0;n<4;n++)await submit(400,'bad')
 await submit(429,codes[0])
 challenge=await start()
 await run("UPDATE parking_challenges SET expires=now() WHERE kind='login'")
 await submit(400,codes[0])
 challenge=await start()
 await submit(200,codes[0])
 challenge=await start()
 await submit(400,codes[0])
 const next=otp.generate({timestamp:Date.now()+30000})
 const verified=await submit(200,next)
 await submit(400,next)
 const refreshed=await call('security/mfa/regenerate',200,{},verified.cookie)
 assert.equal(refreshed.codes.length,10)
 challenge=await start()
 await submit(400,codes[1])
 await submit(200,refreshed.codes[1])
 await call('security/confirm',400,{...a,code:'bogus'},verified.cookie)
 await call('security/mfa/disable',428,{},verified.cookie)
 await run("UPDATE parking_sessions SET expires_at=now()")
 await call('auth/me',401,null,admin)
})
