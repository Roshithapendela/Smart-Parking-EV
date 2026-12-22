import React,{useState,useEffect} from 'react'
import {QRCodeSVG} from 'qrcode.react'
import {ShieldCheck,Monitor,KeyRound,ArrowLeft} from 'lucide-react'
import {api,useAuth} from './auth.jsx'
import {Brand,Theme} from './ui.jsx'
import './styles/security.css'

const date=v=>new Date(v).toLocaleString()
function Shell({children,admin}){
 return <main className="safe"><header><Brand/><Theme/></header>
 <article><div className="safeTag"><ShieldCheck/> {admin?'Operations':'ParkVolt'} · Account security</div>{children}</article></main>
}
export function Verify({value,user,logout,done,sent}){
 const [status,set]=useState(''),[busy,wait]=useState(false),[success,ok]=useState(false)
 async function submit(){
 wait(true)
 try{
 if(value){await api('auth/verify',{token:value});ok(true);history.replaceState(null,'','#/verified')}
 else set((await api('auth/resend',{})).sent?'Email sent. Check your inbox.':'Delivery unavailable. Check with support.')
 }catch(e){set(e.message)}finally{wait(false)}
 }
 return <Shell><section><h1>{success?'Email verified':value?'Confirm your email':'Check your inbox'}</h1>
 <p>{success?'Your address is confirmed.':value?'Confirm this address to finish setting up your account.':'Open the verification link sent to '+user.email+' before using parking and charging.'}</p>
 {!value&&sent===false&&!status&&<p role="alert">Delivery unavailable. Contact support or retry in one minute.</p>}
 <p role="status">{status}</p>
 {success?<button onClick={done}>Continue</button>:<button disabled={busy} onClick={submit}>{busy?'Working…':value?'Verify email':'Resend email'}</button>}
 {user?<button onClick={logout}>Sign out</button>:<a href="#/login">Sign in</a>}</section></Shell>
}
export function Challenge({challenge,done,cancel}){
 const [message,set]=useState(''),[busy,wait]=useState(false)
 return <Shell admin><form onSubmit={async e=>{
 e.preventDefault();wait(true)
 try{const r=await api('auth/admin/challenge',{challenge,code:e.target.elements.code.value.trim()});done(r.user)}
 catch(e){set(e.message)}finally{wait(false)}
 }}><h1>One more step</h1><p>Use a current six-digit authenticator code or one unused recovery code within three minutes.</p>
 <label>Verification code<input required autoComplete="one-time-code" name="code" maxLength={32}/></label>
 <p role="alert">{message}</p><button disabled={busy}>{busy?'Checking…':'Verify and sign in'}</button><button type="button" onClick={cancel}>Start over</button></form></Shell>
}
export function Security(){
 const {user,logout}=useAuth(),admin=user.role==='ADMIN'
 const [data,set]=useState(),[message,say]=useState(''),[busy,wait]=useState(false),[secret,setup]=useState(''),[codes,show]=useState([])
 const load=()=>api('security').then(set)
 useEffect(()=>{load().catch(e=>say(e.message))},[])
 async function act(path,body={},prompt){
 if(busy||prompt&&!window.confirm(prompt))return
 wait(true);say('')
 try{
 const result=await api('security/'+path,body)
 if(result.secret)setup(result.secret)
 if(result.codes){show(result.codes);setup('')}
 if(path==='revoke'&&(body.scope==='all'||data.sessions.some(s=>s.current&&s.sid===body.scope)))return logout()
 await load()
 say(path==='confirm'?'Identity confirmed for five minutes.':path==='deletion'?'Request recorded for manual review.':'Security settings updated.')
 }catch(e){say(e.message)}finally{wait(false)}
 }
 const form=path=>e=>{e.preventDefault();act(path,Object.fromEntries(new FormData(e.target)));e.target.reset()}
 return <Shell admin={admin}><a href={admin?'#/admin':'#/customer'}><ArrowLeft size={16}/> Dashboard</a>
 <h1>Security and sessions</h1>
 <p role="status">{busy?'Updating…':message||(!data?'Loading…':'')}</p>
 {data&&<div className="safeGrid">
 <section><h2><KeyRound/> Confirm identity</h2><p>For sensitive actions, confirm your identity again after five minutes.</p>
 <form onSubmit={form('confirm')}><label>Current password<input type="password" name="password" required autoComplete="current-password"/></label>
 {data.enabled&&<label>Fresh authenticator code<input name="code" autoComplete="one-time-code" required pattern="[0-9]{6}"/></label>}
 <button disabled={busy}>Confirm identity</button></form></section>
 {admin?<section><h2>Authenticator · {data.enabled?'On':'Off'}</h2>
 {codes.length?<><p>Save these single-use codes offline now. They will only appear once.</p>
 {codes.map(c=><code key={c}>{c}</code>)}<button onClick={()=>show([])}>I saved my codes</button></>:secret?<><p>Scan in your authenticator app or enter this manual key. Never share it.</p>
 <QRCodeSVG size={160} marginSize={4} value={'otpauth://totp/ParkVolt:'+encodeURIComponent(user.email)+'?secret='+secret+'&issuer=ParkVolt'}/>
 <code>{secret}</code><form onSubmit={form('mfa/enable')}><label>Six-digit code<input required inputMode="numeric" pattern="[0-9]{6}" name="code"/></label>
 <button disabled={busy}>Enable MFA</button><button type="button" onClick={()=>setup('')}>Cancel</button></form></>:data.enabled?<><p>Use a fresh code to confirm your identity before changing protection.</p>
 <button onClick={()=>act('mfa/regenerate',{},'Replace all existing recovery codes?')}>Replace recovery codes</button>
 <button onClick={()=>act('mfa/disable',{},'Disable MFA and invalidate recovery codes?')}>Disable MFA</button></>:<><p>Add a second sign-in step using your authenticator app.</p><button disabled={busy} onClick={()=>act('mfa/setup')}>Set up authenticator</button></>}
 </section>:<section><h2>Privacy</h2><p>Download your profile, vehicles, visits, charging and billing records.</p>
 <button onClick={async()=>{try{const url=URL.createObjectURL(new Blob([JSON.stringify(await api('security/export'),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='parkvolt.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){say(e.message)}}}>Download my data</button>
 <p>Deletion requests require manual review. Billing and journal history are retained.</p>
 <button disabled={!!data.deletion_requested||busy} onClick={()=>act('deletion',{confirm:'REQUEST'},'Request manual review for account deletion?')}>{data.deletion_requested?'Review requested':'Request account deletion'}</button></section>}
 <section><h2><Monitor/> Active sessions</h2>{data.sessions.map(s=><div className="safeItem" key={s.sid}><b>{s.device} {s.current?'· Current':''}</b>
 <small>Signed in {date(s.started)}<br/>Last active {date(s.seen)}<br/>Expires {date(s.expires_at)}</small>
 <button onClick={()=>act('revoke',{scope:s.sid},'End this session?')}>Revoke</button></div>)}
 {['others','all'].map(scope=><button key={scope} onClick={()=>act('revoke',{scope},'End selected sessions?')}>{scope==='all'?'Sign out everywhere':'End other sessions'}</button>)}</section>
 <section><h2>Login activity</h2><p>Browser and device labels are approximate.</p><div className="safeFeed" tabIndex={0}>{data.history.map((h,i)=><div key={i} className="safeItem"><b>{h.event}</b><small>{date(h.at)} · {h.device}</small></div>)}</div></section>
 {admin&&<Audit/>}</div>}</Shell>
}
function Audit(){
 const [params,set]=useState(''),[page,go]=useState(0),[rows,show]=useState(),[error,fail]=useState('')
 const path='security/audit?page='+page+'&'+params
 useEffect(()=>{let active=true;show(null);fail('');api(path).then(r=>active&&show(r)).catch(e=>active&&fail(e.message));return()=>{active=false}},[path])
 return <section className="audit"><h2>Administrator audit</h2><form onSubmit={e=>{e.preventDefault();set(new URLSearchParams(new FormData(e.target)).toString());go(0)}}>
 {['search','action','actor','from','to'].map((key,i)=><label key={key}>{key==='actor'?'Administrator ID':key}<input name={key} type={i>2?'date':'search'}/></label>)}<button>Filter</button></form>
 {error||(!rows?'Loading…':!rows.length?'No matching actions':rows.map(r=><div className="safeItem" key={r.request}><b>{r.action} · {r.resource} · HTTP {r.result}</b><small>{date(r.at)} · Admin {r.actor} · Request {r.request}</small></div>))}
 <button disabled={!page} onClick={()=>go(page-1)}>Previous</button> {page+1} <button disabled={rows?.length!==25} onClick={()=>go(page+1)}>Next</button> <a href={'/api/'+path+'&csv=1'}>Export page CSV</a></section>
}
