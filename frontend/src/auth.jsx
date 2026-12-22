import {Verify,Security,Challenge} from "./security.jsx";
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { Brand, Theme, Landing } from "./ui.jsx";
import "./styles/portals.css";
import { Eye, EyeOff, Zap, ShieldCheck, ArrowLeft, ArrowRight, LoaderCircle } from "lucide-react";
export const preview =
  import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === "true";
const simulation = preview ? import("./mocks/mockApi.js") : null;
export function DemoControls() {
  const [module, ready] = useState(null);
  useEffect(() => {
    simulation?.then(ready);
  }, []);
  if (!module) return null;
  const { scenario, scenarios, people, user } = module.settings();
  return (
    <div className="row demoBar">
      <b>Demo Mode · ParkVolt Tech Park</b>
      <select
        aria-label="Scenario"
        value={scenario}
        onChange={(e) => module.change("scenario", e.target.value)}
      >
        {scenarios.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <select
        aria-label="Demo persona"
        value={user.id}
        onChange={(e) => module.change("persona", e.target.value)}
      >
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} {p.vehicle?.id}
          </option>
        ))}
      </select>
      <small>Changing scenarios resets the simulation.</small>
    </div>
  );
}
const Auth = createContext(null);
export const useAuth = () => useContext(Auth);
export async function api(route, body, method = body ? "POST" : "GET") {
  if (preview)
    return structuredClone(
      await (await simulation).mockApi(route, body, method),
    );
  const response = await fetch("/api/" + route, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Parking-Request": "1" },
    body: JSON.stringify(body),
  });
  const json = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    if (!route.startsWith("auth/") && [401, 403].includes(response.status))
      window.dispatchEvent(
        new CustomEvent("access-error", { detail: response.status }),
      );
    throw Object.assign(new Error(json.error?.message || "Request failed"), {
      status: response.status,
    });
  }
  return json;
}
const home = user => user.role === "ADMIN" ? "/admin" : "/customer";
const signIn = admin => admin ? "/admin/login" : "/login";

export function Access({ children }) {
  const [user,setUser]=useState(null);
  const [checking,check]=useState(true);
  const [error,fail]=useState("");
  const [notice,say]=useState("");
  const [path,setPath]=useState(location.hash.slice(1)||"/");
  const signingOut=useRef(false);
  const [expiredAdmin,remember]=useState(false);
  const admin=path==="/admin"||path.startsWith("/admin/");
  const reset=/^\/(?:admin\/)?reset\//.test(path);
  const forgot=path==="/forgot"||path==="/admin/forgot";
  const register=path==="/register";
  const verification=path.startsWith("/verify/");
  const dashboard=path==="/security"||path==="/admin"||path==="/customer"||path==="/billing";
  function replace(next){
    history.replaceState(null,"","#"+next);
    setPath(next);
  }
  useEffect(()=>{
    const navigate=()=>{
      setPath(location.hash.slice(1)||"/");
      fail("");say("");
    };
    window.addEventListener("hashchange",navigate);
    let current=true;
    api("auth/me").then(r=>{if(current)setUser(r.user)})
      .catch(e=>{if(current&&e.status!==401)fail("Cannot check your session. Please try again.")})
      .finally(()=>{if(current)check(false)});
    return ()=>{current=false;window.removeEventListener("hashchange",navigate)};
  },[]);
  useEffect(()=>{
    if(!user)return;
    function denied(event){
      if(signingOut.current)return;
      if(event.detail===401){
        remember(user.role==="ADMIN");
        setUser(null);
        replace("/unauthorized");
      }else replace("/forbidden");
    }
    window.addEventListener("access-error",denied);
    return ()=>window.removeEventListener("access-error",denied);
  },[user]);
  useEffect(()=>{
    if(checking)return;
    if(user&&!verification&&!forgot&&!reset&&!dashboard&&path!=="/forbidden"&&!preview)replace(home(user));
    if(path==="/how")document.getElementById("how")?.scrollIntoView();
    else window.scrollTo(0,0);
  },[path,checking,user,reset,forgot,verification,dashboard]);

  async function logout(){
    signingOut.current=true;
    try{await api("auth/logout",{})}
    catch(e){if(e.status!==401){signingOut.current=false;fail("Could not sign out. Please try again.");return}}
    fail("");say("");setUser(null);replace(signIn(user.role==="ADMIN"));
  }
  if(checking)return <main className="portalGate" role="status">Checking session…</main>;
  if(verification||user?.role==="CUSTOMER"&&!user.verified_at&&!user.demo&&!preview&&!reset&&!forgot)
    return <Verify value={verification?path.split("/").at(-1):null} user={user} sent={user?.sent} logout={logout} done={()=>location.reload()}/>
  const blocked=path==="/forbidden"||(user&&["/admin","/customer"].includes(path)&&path!==home(user));
  if(blocked||(!user&&(dashboard||path==="/unauthorized"))){
    return <main className="portalGate"><Brand/><ShieldCheck size={36}/>
      <h1>{blocked?"Access forbidden":"Sign-in required"}</h1>
      <p>{blocked?"Your account cannot open this dashboard.":"Your session is missing or has expired."}</p>
      <a className="primary" href={"#"+(user?home(user):signIn(admin||expiredAdmin))}>{user?"Return to dashboard":"Sign in"}</a>
    </main>;
  }
  if(!user&&["/","/how"].includes(path))return <Landing/>;
  if(!user||reset||forgot)return <Portal key={path} {...{admin,forgot,register,reset,path,notice,error}}
    signedIn={account=>{signingOut.current=false;fail("");say("");setUser(account);replace(home(account))}}
    updated={async()=>{
      // Reset revokes sessions for the target. Do not leave another account open.
      if(user)await api("auth/logout",{}).catch(e=>{if(e.status!==401)throw e});
      setUser(null);fail("");say("Password updated. Sign in again.");replace(signIn(admin));
    }}/>;
  return <Auth.Provider value={{user,logout,setUser}}>
    {error&&<p role="alert">{error}</p>}{path==="/security"?<Security/>:children}
  </Auth.Provider>;
}

function Portal({admin,forgot,register,reset,path,notice,error,signedIn,updated}){
  const [challenge,ask]=useState("");
  const [visible,reveal]=useState(false);
  const [busy,wait]=useState(false);
  const [message,report]=useState(error);
  const [info,say]=useState(notice);
  const [password,setPassword]=useState("");
  const prefix=admin?"auth/admin/":"auth/";
  const creating=register||reset;
  const login=!creating&&!forgot;
  const title=register?"Create customer account":forgot?"Recover your account":reset?"Choose a new password":admin?"Administrator sign in":"Welcome back";
  const button=register?"Register":reset?"Reset password":forgot?"Send reset link":"Sign in";
  const bytes=new TextEncoder().encode(password).length;
  const score=password.length<15?1:new Set(password).size<7?2:password.length<20?3:4;
  const current=useRef(true);
  useEffect(()=>{
    current.current=true;
    document.title=title+" | ParkVolt"+(admin?" Operations":"");
    return ()=>{current.current=false;document.title="ParkVolt"};
  },[title,admin]);
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    const {email,name,confirmation,remember}=Object.fromEntries(new FormData(e.currentTarget));
    report("");say("");
    if(register&&!name.trim())return report("Enter your name.");
    if(creating&&password.length<15)return report("Use at least 15 characters.");
    if(!forgot&&bytes>256)return report("Password exceeds 256 bytes. Try a shorter passphrase.");
    if(creating&&confirmation!==password)return report("Passwords do not match.");
    wait(true);
    try{
      if(forgot){
        await api(prefix+"forgot",{email});
        say("If an eligible account matches, check your email for a link valid for 20 minutes.");
      }else if(reset){
        await api(prefix+"reset",{token:path.split("/").at(-1),password});
        if(current.current)await updated();
      }else{
        const sent=register?(await api("auth/register",{name:name.trim(),email,password})).sent:undefined;
        if(!current.current)return;
        const {user,challenge}=await api(prefix+"login",{email,password,remember:!!remember});
        if(challenge){setPassword("");ask(challenge);return}
        user.sent=sent;
        if(current.current)signedIn(user);
        else location.reload();
      }
    }catch(e){
      report(e.status===401?"Invalid email or password.":e.status===409&&register?"This email is already registered. Sign in or recover your password.":e.status?e.message:"Could not reach ParkVolt. Please try again.");
    }finally{wait(false)}
  }
  if(challenge)return <Challenge challenge={challenge} done={signedIn} cancel={()=>ask("")}/>;
  return <main className={"portal"+(admin?" ops":"")}>
    <div className="portalFrame">
      <header><Brand/>{admin&&<strong>Operations</strong>}<Theme/></header>
      <section className="portalArt" aria-label={admin?"Parking facility illustration":"Electric vehicle"}>
        <div><span>{admin?"PARKVOLT OPERATIONS":"PARKVOLT FOR DRIVERS"}</span>
          <h2>{admin?<>Facility<br/>management.</>:<>Your parking.<br/>Your <em>charge.</em></>}</h2></div>
      </section>
      <div className="portalPane">
        <form onSubmit={submit} aria-busy={busy}>
          <div className="portalTag">{admin?<ShieldCheck/>:<Zap/>}{admin?"Restricted access":"Customer portal"}</div>
          <h1>{title}</h1>
          <p>{forgot?"Enter your email to request a secure reset link.":reset?"Changing your password ends your active sessions.":register?"Save your car and reserve your first space.":admin?"Use your administrator credentials to continue.":"Sign in to manage parking, charging and visits."}</p>
          {register&&<label>Name<input name="name" autoComplete="name" required maxLength={100} placeholder="Your full name"/></label>}
          {!reset&&<label>Email<input name="email" type="email" autoComplete="username" required maxLength={254} placeholder={admin?"Work email address":"Your email address"}/></label>}
          {!forgot&&<div>
            <label htmlFor="portalPassword">{reset?"New password":"Password"}</label>
            <div className="secretField">
              <input id="portalPassword" name="password" type={visible?"text":"password"} value={password}
                onChange={e=>setPassword(e.target.value)} required autoComplete={creating?"new-password":"current-password"}
                minLength={creating?15:1} maxLength={256} placeholder={creating?"At least 15 characters":"Enter your password"}
                aria-describedby={creating?"strength":undefined}/>
              <button type="button" aria-label={visible?"Hide password":"Show password"} onClick={()=>reveal(!visible)}>
                {visible?<EyeOff/>:<Eye/>}
              </button>
            </div>
          </div>}
          {creating&&<>
            <small id="strength" aria-live="polite">
              {password&&<meter min="0" max="4" value={score} aria-label="Password strength"/>}
              {bytes>256?"Too long":!password?"Use at least 15 characters.":['','Too short','Add more variety','Good length','Long passphrase'][score]}
            </small>
            <label>Confirm password<input name="confirmation" type="password" autoComplete="new-password" required maxLength={256} placeholder="Repeat your password"/></label>
          </>}
          {login&&!preview&&<label className="remember"><input type="checkbox" name="remember"/>Remember me</label>}
          {login&&!preview&&<a className="lost" href={admin?"#/admin/forgot":"#/forgot"}>Forgot password?</a>}
          {message&&<p role="alert">{message}</p>}
          {info&&<p role="status">{info}</p>}
          <button className="primary" disabled={busy}>{busy?<><LoaderCircle className="spin"/>Please wait…</>:<>{button}<ArrowRight/></>}</button>
          {login&&!admin&&<p className="portalJoin">New to ParkVolt? <a href="#/register">Create account</a></p>}
          {!login&&<a href={"#"+signIn(admin)}>{register?"Sign in":"Back to sign in"}</a>}
          {reset&&message&&<a href={admin?"#/admin/forgot":"#/forgot"}>Request another link</a>}
          {admin&&<a className="return" href="#/"><ArrowLeft/>Back to ParkVolt</a>}
        </form>
      </div>
    </div>
  </main>;
}
