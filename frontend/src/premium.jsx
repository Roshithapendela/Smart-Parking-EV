import React,{useState} from "react";
import {ArrowRight,ArrowUpRight,PlugZap,CalendarDays,SquareParking,MapPin,Wallet,Menu,X,ChevronRight,CarFront,ScanLine,Zap,Layers3} from "lucide-react";
import {Brand,Theme} from "./ui.jsx";
import {Vehicle} from "./facility.jsx";
import {ReservationTime,SessionClock} from "./lifecycle.jsx";
import {date} from "./insights.jsx";

export function Rupees({paise}){
 const n=BigInt(paise);return <>₹{(n/100n).toLocaleString("en-IN")}.{String(n%100n).padStart(2,"0")}</>
}
export function Eyebrow({icon:Icon,children}){
 return <span className="eyebrow">{Icon&&<Icon aria-hidden="true"/>}{children}</span>
}
function Preview(){
 const [slot,select]=useState(1),[charging,set]=useState(false);
 const bays=["Occupied","Available","Charging","Available","Maintenance","Available","Occupied","Available"];
 const id=i=>(i<4?"A":"B")+"0"+(i%4+1);
 return <section className="showcase" id="preview">
 <div><Eyebrow icon={Layers3}>Interactive preview</Eyebrow>
 <h2>{charging?"A closer look at charging.":"See the floor before you arrive."}</h2>
 <p>{charging?"Match the connector to your vehicle. When charging starts, follow your session and estimated cost.":"Select a bay to see how ParkVolt distinguishes open spaces, parked vehicles and chargers."}</p>
 <div className="row">{["Parking","EV charging"].map((v,i)=><button key={v} aria-pressed={charging===!!i} onClick={()=>set(!!i)}>{v}</button>)}</div>
 <p className="sample">Example facility · No live customer data</p></div>
 <div className="modelLot">
 <div className="row"><strong className="spacer">{charging?"Charging preview":"Floor 01"}</strong><span>{charging?"CCS2 · 60 kW rated":id(slot)+" / "+bays[slot]}</span></div>
 {charging?<div className="sampleEV"><PlugZap/><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M17 50 C17 93 40 89 40 63"/></svg><Vehicle colour="silver" styleName="SUV" electric/></div>:
 <div className="sampleGrid">{bays.map((status,i)=><React.Fragment key={i}>
 {i===4&&<div className="previewRoad">IN <ArrowRight/> <span/> <ArrowRight/> OUT</div>}
 <button className={"sampleBay "+status} aria-label={id(i)+" "+status} aria-pressed={slot===i} onClick={()=>select(i)}>
 {status==="Available"?<span className="parkingSymbol" aria-hidden="true" />:status==="Maintenance"?<span>×</span>:<Vehicle colour={i===0?"silver":i===2?"blue":"red"}/>}
 {status==="Charging"&&<Zap/>}<small>{id(i)}</small></button></React.Fragment>)}</div>}
 </div></section>
}
export function Welcome(){
 const [open,set]=useState(false);
 return <div className="showroomPage">
 <a className="skip" href="#main" onClick={e=>{e.preventDefault();document.getElementById("main").focus()}}>Skip to main content</a>
 <header><Brand/><div className="spacer"/><div className="topLinks"><a href="#/how">How it works</a><button onClick={()=>document.getElementById("preview").scrollIntoView()}>Explore facility</button></div>
 <Theme/><a href="#/login">Sign in</a><a className="primary desktop" href="#/register">Get started <ArrowUpRight/></a>
 <button className="mobileNav" aria-expanded={open} aria-label="Site navigation" onClick={()=>set(!open)}>{open?<X/>:<Menu/>}</button>
 {open&&<div className="popLinks" onClick={()=>set(false)}><a href="#/how">How it works</a><a href="#/register">Register</a><button onClick={()=>document.getElementById("preview").scrollIntoView()}>Explore facility</button></div>}</header>
 <main id="main" tabIndex={-1}>
 <section className="drive">
 <Eyebrow icon={Zap}>Parking & EV charging</Eyebrow>
 <h1>Park with ease.<br/><em>Charge on arrival.</em></h1>
 <p>Choose your space, save your parking pass and find a compatible charger before you leave home.</p>
 <div className="row"><a className="primary" href="#/register">Create account <ArrowRight/></a><button onClick={()=>document.getElementById("preview").scrollIntoView()}>Try the preview</button></div>
 </section>
 <section id="how" className="sequence"><Eyebrow icon={MapPin}>How it works</Eyebrow>
 <h2>From booking to departure.</h2>
 <div>{[[SquareParking,"Choose a space","Compare hourly rates and availability by floor, date and time."],[ScanLine,"Arrive with your pass","Use a single-use QR code at the gate. Locate your car from your dashboard."],[PlugZap,"Plug in and go","Track your charger or queue position, then review your itemized statement."]].map(([Icon,title,desc],i)=><article key={title}><Icon/><span>0{i+1}</span><h3>{title}</h3><p>{desc}</p></article>)}</div></section>
 <Preview/>
 <section className="techStrip"><h3>Under the hood</h3><p>Custom C++ B-Tree and B+ Tree indexes power parking searches. PostgreSQL keeps a record of each visit, and live events update your view as spaces change.</p></section>
 </main>
 <footer><Brand/><a href="#/admin/login">Administrator Portal</a><div className="spacer"/><a href="#/login">Sign in</a><a href="#/register">Register</a></footer></div>
}

export function DriverDesk({data,go,user}){
 const {vehicle:v,vehicles,due,notices}=data.personal;
 const now=Date.now()/1000;
 const visits=data.bookings.filter(b=>b.status==="active"&&b.end>now).sort((a,b)=>a.start-b.start);
 const active=visits.filter(b=>b.start<=now),future=visits.filter(b=>b.start>now);
 const charging=data.sessions.find(s=>s.status==="active");
 return <>
 <section className="driverDesk">
 <div><Eyebrow icon={CarFront}>Welcome, {user.name}</Eyebrow>
 <h2>Where are you headed?</h2>
 <p>{data.slots.length} spaces available · {data.chargers.length} chargers ready</p>
 <div className="row"><button className="primary" onClick={()=>go("Calendar")}><CalendarDays/>Book a space</button><button onClick={()=>go("Parking")}>Find parking</button><button onClick={()=>go("Charging")}><PlugZap/>Find a charger</button></div></div>
 <button className="deskCar" onClick={()=>go("Garage")}>
 {v?<><Vehicle colour={v.colour} styleName={v.body_style}/><b>{v.brand} {v.model} · {v.registration}</b><small>{vehicles} saved · My Garage ↗</small></>:<><CarFront/><b>Add your first car</b><small>Save details for your next visit</small></>}</button>
 </section>
 <div className="dailyGrid">
 <section className="panel"><Eyebrow icon={CalendarDays}>Your visits</Eyebrow>
 {!visits.length&&<p>No scheduled visits. Pick a date to get started.</p>}
 {[...active,...future].slice(0,3).map(b=><button key={b.id} onClick={()=>go("Calendar")}><b>Space {b.slot} · {date(b.start)}</b><ReservationTime record={b}/></button>)}
 <button onClick={()=>go("Calendar")}>All visits <ChevronRight/></button></section>
 <section className="panel"><Eyebrow icon={Zap}>EV charging</Eyebrow>
 {charging?<><h3>{charging.charger} · {charging.slot}</h3><SessionClock session={charging}/></>:<p>{data.waiting.length?data.waiting.length+" waiting requests":"No charging session in progress."}</p>}
 <button onClick={()=>go("Charging")}>View charging <ChevronRight/></button></section>
 <section className="panel"><Eyebrow icon={Wallet}>Amount due</Eyebrow><h2><Rupees paise={due}/></h2><button onClick={()=>go("Billing")}>Billing history <ChevronRight/></button></section>
 <section className="panel updatesDesk"><Eyebrow icon={Layers3}>Recent notifications</Eyebrow>{notices.length?notices.map((n,i)=><p key={i}>{n}</p>):<p>Your booking and charging updates will appear here.</p>}</section>
 </div></>
}

export function AdminDesk({data,go}){
 const {slots,chargers,waiting}=data;
 const occupied=slots.filter(s=>!s.available&&!s.maintenance).length;
 return <section className="operatorDesk"><div><Eyebrow icon={Layers3}>Facility control</Eyebrow>
 <h2>{occupied} of {slots.length} spaces occupied</h2>
 <progress aria-label="Occupied spaces" value={occupied} max={slots.length||1}/>
 <p>{chargers.filter(c=>c.available).length} available chargers · {waiting.length} waiting requests</p></div>
 <div className="row">{[["Layout","Open map"],["Calendar","Gate verification"],["Users","Manage customers"],["Billing","View revenue"]].map(([key,label])=><button key={key} onClick={()=>go(key)}>{label}<ArrowUpRight/></button>)}</div>
 </section>
}