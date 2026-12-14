import { Router } from "express";
import { engine,ServiceError } from "../services/engine.js";

export const facility=Router();
const text=v=>typeof v==="string" && v.length>0 && v.length<=160;
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const small=v=>integer(v)&&v<=2147483647;
const positive=v=>typeof v==="number" && Number.isFinite(v)&&v>0;
const bool=v=>typeof v==="boolean";
const types={id:text,slot:text,customer:text,connector:text,power:positive,energy:positive,floor:small,rate:small,
  start:integer,end:integer,now:integer,ev:bool,enabled:bool,outcome:v=>["completed","cancelled"].includes(v)};
facility.get("/state",async (_req,res)=>res.json(await engine("state")));
const actions=[
 ["parking","slot","id floor rate ev"],["parking/remove","removeSlot","id"],["parking/maintenance","maintenance","id enabled"],
 ["chargers","charger","id slot connector power"],["chargers/remove","removeCharger","id"],
 ["reservations","book","id slot customer start end"],["reservations/cancel","cancelBooking","id"],
 ["charging/allocate","allocate","id customer connector power energy start"],["charging/release","release","id outcome"],
 ["queue","enqueue","id customer connector power energy"],["queue/cancel","cancelWait","id"],["queue/dispatch","dispatch","now"]
];
for(const [route,op,keys] of actions){
  facility.post("/"+route,async(req,res)=>{
    const args=keys.split(" ").map(key=>{
      const v=req.body?.[key];
      if(!types[key](v))throw new ServiceError(400,"Invalid "+key);
      return v;
    });
    await engine(op,args);
    res.json({ok:true});
  });
}
facility.use((error,_req,res,next)=>{
  if(error instanceof ServiceError)return res.status(error.status).json({error:{code:"FACILITY_ERROR",message:error.message}});
  next(error);
});
