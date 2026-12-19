import {attachVehicle,withCars} from "./members.js";
import {streams} from "./streams.js";
import {facilityView} from "../services/facilityView.js";
import {benchmarks} from "../services/benchmarks.js";
import { Router } from "express";
import { engine,ServiceError,availableNow } from "../services/engine.js";

import {authenticated,administrator} from "./auth.js";
const admin=[authenticated,administrator];
const isCustomer=req=>req.user.role==="CUSTOMER";
export const facility=Router();
const text=v=>typeof v==="string" && v.length>0 && v.length<=160 && v.trim()===v && !/[\x00-\x1f\x7f]/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const small=v=>integer(v)&&v<=2147483647;
const positive=v=>typeof v==="number" && Number.isFinite(v)&&v>0;
const bool=v=>typeof v==="boolean";
const types={id:text,slot:text,customer:text,connector:v=>["CCS","CCS1","CCS2","CHAdeMO","Type1","Type2","NACS"].includes(v),power:positive,energy:positive,floor:small,rate:small,
  start:integer,end:integer,now:integer,ev:bool,available:bool,enabled:bool,outcome:v=>["completed","cancelled"].includes(v)};
facility.use(streams);
facility.post("/reservations/:id/check-in",authenticated,async(req,res)=>{
  await engine("checkIn",[validate("id",req.params.id)],isCustomer(req)?req.user.id:null);
  res.json({ok:true});
});
facility.get("/benchmarks",...admin,benchmarks);
facility.get("/state",...admin,async (_req,res)=>res.json(await engine("state")));
facility.get("/experience/:view",authenticated,async(req,res)=>{
  const view=req.params.view;
  if(!["layout","charging","queue"].includes(view))throw new ServiceError(404,"Unknown view");
  const q=query(req,view==="layout"?["floor","page"]:[]);
  for(const v of Object.values(q))if(!/^\d+$/.test(v)||!small(Number(v)))throw new ServiceError(400,"Invalid layout selection");
  res.set("Cache-Control","private, no-store").json(await facilityView(req.user,view,q));
});
facility.post("/charging/end",authenticated,async(req,res)=>{
  await engine("release",[validate("id",req.body?.id),"completed"],isCustomer(req)?req.user.id:null);
  res.json({ok:true});
});
const actions=[
 ["parking","slot","id floor rate ev"],["parking/remove","removeSlot","id"],["parking/maintenance","maintenance","id enabled"],
 ["chargers","charger","id slot connector power"],["chargers/remove","removeCharger","id"],
 ["reservations","book","id slot customer start end"],["reservations/cancel","cancelBooking","id"],
 ["charging/allocate","allocate","id customer connector power energy start"],["charging/release","release","id outcome"],
 ["queue","enqueue","id customer connector power energy"],["queue/cancel","cancelWait","id"],["queue/dispatch","dispatch","now"]
];
for(const [route,op,keys] of actions){
  const selfService=["book","allocate","enqueue","cancelBooking","cancelWait"].includes(op);
  facility.post("/"+route,...(selfService?[authenticated]:admin),async(req,res)=>{
    const args=keys.split(" ").map(key=>{
      const v=isCustomer(req)&&key==="customer"?req.user.id:isCustomer(req)&&op==="allocate"&&key==="start"?Math.floor(Date.now()/1000):req.body?.[key];
      if(!types[key](v))throw new ServiceError(400,"Invalid "+key);
      return v;
    });
    await engine(op,args,isCustomer(req)&&["book","cancelBooking","cancelWait"].includes(op)?req.user.id:null,attachVehicle(req,op,args));
    res.json({ok:true});
  });
}
function validate(key,value){
  if(!types[key](value)) throw new ServiceError(400,"Invalid "+key);
  return value;
}
function query(req,allowed){
  for(const key of Object.keys(req.query)){
    if(!allowed.includes(key)||typeof req.query[key]!=="string")
      throw new ServiceError(400,"Invalid filter "+key);
  }
  return req.query;
}
facility.get("/parking",authenticated,async(req,res)=>{
  const q=query(req,["id","status","floor","minRate","maxRate"]);
  if(q.id!==undefined)validate("id",q.id);
  if(q.status!==undefined&&!["available","occupied","maintenance","unavailable"].includes(q.status))
    throw new ServiceError(400,"Invalid status");
  for(const k of ["floor","minRate","maxRate"]){
    if(q[k]!==undefined && (!/^\d+$/.test(q[k])||!small(Number(q[k])))) throw new ServiceError(400,"Invalid "+k);
  }
  if(Number(q.minRate)>Number(q.maxRate))throw new ServiceError(400,"Minimum rate exceeds maximum");
  if(isCustomer(req)&&q.status && q.status!=="available")return res.json([]);
  res.json((await (isCustomer(req)||q.status==="available"?availableNow:engine)("getSlots",[q.id??"",isCustomer(req)?"available":q.status??"",q.floor??"",q.minRate??"",q.maxRate??""])).slots);
});
facility.get("/chargers",authenticated,async(req,res)=>{
  const q=query(req,["connector","available"]);
  if(q.connector!==undefined)validate("connector",q.connector);
  if(q.available!==undefined&&!["true","false"].includes(q.available))throw new ServiceError(400,"Invalid available");
  if(isCustomer(req)&&q.available==="false")return res.json([]);
  res.json((await (isCustomer(req)||q.available==="true"?availableNow:engine)("getChargers",[q.connector??"",isCustomer(req)?"true":q.available??""])).chargers);
});
for(const [route,op,key] of [["reservations","getBookings","bookings"],["charging/sessions","getSessions","sessions"],["queue","getWaiting","waiting"]]){
  facility.get("/"+route,authenticated,async(req,res)=>{query(req,[]);const rows=(await engine(op))[key];
  const visible=isCustomer(req)?await withCars(req.user,key,rows.filter(r=>r.customer===req.user.id)):rows;
  res.json(key==="sessions"?visible.map(s=>({...s,overdue:s.status==="active"&&s.end<=Date.now()/1000})):visible);});
}
for(const [route,op,key] of [["parking","getSlot","slots"],["chargers","getCharger","chargers"],["reservations","getBooking","bookings"]]){
  facility.get("/"+route+"/:id",authenticated,async(req,res)=>{
    const row=(await engine(op,[validate("id",req.params.id)]))[key][0];
    if(isCustomer(req)&&(key==="bookings"?row.customer!==req.user.id:!row.available))throw new ServiceError(404,"Record not found");
    res.json(key==="bookings"?(await withCars(req.user,key,[row]))[0]:row);
  });
}
for(const [method,path,op,fields] of [
  ["put","parking/:id","editSlot",["floor","rate","ev"]],
  ["patch","parking/:id/availability","availability",["available"]],
  ["patch","parking/:id/maintenance","maintenance",["enabled"]],
  ["delete","parking/:id","removeSlot",[]],
  ["put","chargers/:id","editCharger",["slot","connector","power"]],
  ["patch","chargers/:id/status","chargerStatus",["enabled"]],
  ["delete","chargers/:id","removeCharger",[]],
  ["patch","reservations/:id/cancel","cancelBooking",[]]
]){
  facility[method]("/"+path,...(op==="cancelBooking"?[authenticated]:admin),async(req,res)=>{
    const args=[validate("id",req.params.id),...fields.map(k=>validate(k,req.body?.[k]))];
    await engine(op,args,isCustomer(req)&&["book","cancelBooking","cancelWait"].includes(op)?req.user.id:null);
    res.json({ok:true});
  });
}
facility.use((error,_req,res,next)=>{
  if(error instanceof ServiceError)return res.status(error.status).json({error:{code:"FACILITY_ERROR",message:error.message}});
  next(error);
});
