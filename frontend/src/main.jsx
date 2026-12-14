import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import "./styles/dashboard.css";

const tabs=["Parking","Reservations","Charging","Queue"];
const connectors=["CCS","CCS1","CCS2","CHAdeMO","Type1","Type2","NACS"];
const labels={id:"ID",floor:"Floor",rate:"Hourly rate (cents)",ev:"EV capable",slot:"Slot ID",customer:"Customer ID",start:"Start time",end:"End time",connector:"Connector",power:"Power (kW)",energy:"Energy (kWh)"};
async function api(route,body){
  const response=await fetch("/api/"+route,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{});
  const json=await response.json();
  if(!response.ok)throw Error(json.error?.message || "Request failed");
  return json;
}
function Form({title,fields,route,run,slots,evOnly=false}){
  async function submit(e){
    e.preventDefault(); const form=e.currentTarget, data=new FormData(form),body={};
    for(const key of fields){
      const val=data.get(key);
      if(key==="ev")body.ev=val==="on";
      else if(["start","end"].includes(key))body[key]=Math.floor(new Date(val).getTime()/1000);
      else if(["floor","rate","power","energy"].includes(key))body[key]=Number(val);
      else body[key]=val;
    }
    if(route==="charging/allocate")body.start=Math.floor(Date.now()/1000);
    if(await run(route,body))form.reset();
  }
  return <form onSubmit={submit}><h3>{title}</h3><div className="fields">{fields.map(key=><label key={key}>{labels[key]}{key==="connector"?<select name={key}>{connectors.map(c=><option key={c}>{c}</option>)}</select>:key==="slot"?<select name={key} required defaultValue=""><option value="" disabled>Select slot</option>{slots.filter(s=>!evOnly||s.ev).map(s=><option key={s.id}>{s.id}</option>)}</select>:<input name={key} required={key!=="ev"} type={key==="ev"?"checkbox":["start","end"].includes(key)?"datetime-local":["power","energy","floor","rate"].includes(key)?"number":"text"} min="0" step={["power","energy"].includes(key)?"any":undefined}/>}</label>)}</div><button>{title}</button></form>;
}
function Table({title,rows,columns,actions}){
  return <section><h3>{title}</h3>{!rows.length?<p>No records yet.</p>:<div className="scroll"><table><thead><tr>{columns.map(([k,l])=><th key={k}>{l}</th>)}{actions&&<th>Actions</th>}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{columns.map(([k,,fmt])=><td key={k}>{fmt?fmt(r):r[k]}</td>)}{actions&&<td>{actions(r)}</td>}</tr>)}</tbody></table></div>}</section>;
}
function Dashboard(){
  const [state,setState]=useState(null),[tab,setTab]=useState(tabs[0]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  async function refresh(){try{setState(await api("state"));setError("");}catch(e){setError(e.message);}}
  useEffect(()=>{refresh();},[]);
  async function run(path,body){setBusy(true);try{await api(path,body);await refresh();return true;}catch(e){setError(e.message);return false;}finally{setBusy(false);}}
  const btn=(label,path,body)=><button type="button" onClick={()=>run(path,body)}>{label}</button>;
  const time=k=>r=>new Date(r[k]*1000).toLocaleString();
  const form=(title,fields,route,evOnly=false)=><Form {...{title,fields,route,run,evOnly}} slots={state.slots}/>;
  return <main><header><div><h1>Parking operations</h1><p>Parking, reservations and EV charging</p></div><button disabled={busy} onClick={refresh}>Refresh</button></header>
  {error&&<p role="alert">{error}</p>}{!state&&!error&&<p>Loading facility…</p>}
  {state&&<><div className="stats">{[["Available slots",state.slots.filter(s=>s.available).length],["Active bookings",state.bookings.filter(b=>b.status==="active").length],["Charging now",state.sessions.filter(s=>s.status==="active").length],["Waiting",state.waiting.length]].map(([label,n])=><div key={label}><strong>{n}</strong>{label}</div>)}</div>
  <nav>{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav>
  <fieldset disabled={busy}><legend>{tab}</legend>
  {tab==="Parking"&&<>{form("Add slot",["id","floor","rate","ev"],"parking")}<Table title="Slots" rows={state.slots} columns={ [["id","Slot"],["floor","Floor"],["rate","Cents/hour"],["ev","EV",r=>r.ev?"Yes":"No"],["available","Status",r=>r.maintenance?"Maintenance":r.available?"Available":"Occupied"]] } actions={r=><>{btn(r.maintenance?"Return to service":"Maintenance","parking/maintenance",{id:r.id,enabled:!r.maintenance})}{btn("Remove","parking/remove",{id:r.id})}</>}/></>}
  {tab==="Reservations"&&<>{form("Book slot",["id","customer","slot","start","end"],"reservations")}<Table title="Bookings" rows={state.bookings} columns={ [["id","Booking"],["customer","Customer"],["slot","Slot"],["start","From",time("start")],["end","Until",time("end")],["status","Status"]] } actions={r=>r.status==="active"&&btn("Cancel","reservations/cancel",{id:r.id})}/></>}
  {tab==="Charging"&&<>{form("Add charger",["id","slot","connector","power"],"chargers",true)}<Table title="Chargers" rows={state.chargers} columns={ [["id","Charger"],["slot","Slot"],["connector","Connector"],["power","kW"]] } actions={r=>btn("Remove","chargers/remove",{id:r.id})}/>{form("Start charging",["id","customer","connector","power","energy"],"charging/allocate")}<Table title="Sessions" rows={state.sessions} columns={ [["id","Session"],["customer","Customer"],["charger","Charger"],["end","Estimated finish",time("end")],["status","Status"]] } actions={r=>r.status==="active"&&<>{btn("Finish","charging/release",{id:r.id,outcome:"completed"})}{btn("Cancel","charging/release",{id:r.id,outcome:"cancelled"})}</>}/></>}
  {tab==="Queue"&&<>{form("Join queue",["id","customer","connector","power","energy"],"queue")}<button onClick={()=>run("queue/dispatch",{now:Math.floor(Date.now()/1000)})}>Assign available chargers</button><Table title="Waiting in arrival order" rows={state.waiting} columns={ [["id","Request"],["customer","Customer"],["connector","Connector"],["power","kW"],["energy","kWh"]] } actions={r=>btn("Cancel","queue/cancel",{id:r.id})}/></>}
  </fieldset></>}</main>;
}
createRoot(document.getElementById("root")).render(<Dashboard/>);
