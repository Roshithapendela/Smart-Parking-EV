import {Router} from "express";
import {createAccount,lifetime,limitAttempt,login,revoke,sessionUser} from "../services/accounts.js";

const secure=process.env.NODE_ENV==="production";
const demo=process.env.PARKVOLT_ISOLATED_DEMO==="yes"&&(!process.env.DATABASE_URL||process.env.DATABASE_URL===process.env.PARKVOLT_DEMO_DATABASE_URL);
const cookie=demo?"parking_demo_session":secure?"__Host-parking_session":"parking_session";
const options={httpOnly:true,sameSite:"strict",secure,path:"/"};
export function token(req){
  const entry=(req.headers.cookie??"").split(";").map(v=>v.trim()).find(v=>v.startsWith(cookie+"="));
  const value=entry?.slice(cookie.length+1);
  return /^[a-f0-9]{64}$/.test(value??"")?value:"";
}
export async function authenticated(req,res,next){
  req.user=await sessionUser(token(req));
  if(!req.user)return res.status(401).json({error:{message:"Sign in to continue"}});
  next();
}
export function administrator(req,res,next){
  if(req.user.role!=="ADMIN")return res.status(403).json({error:{message:"Administrator access required"}});
  next();
}
export function sameOrigin(req,res,next){
  res.set("Cache-Control","no-store");
  const origin=req.get("origin");
  if((origin && origin!==(process.env.APP_ORIGIN || req.protocol+"://"+req.get("host"))) ||
     (!["GET","HEAD","OPTIONS"].includes(req.method) && req.get("X-Parking-Request")!=="1"))
    return res.status(403).json({error:{message:"Request origin could not be verified"}});
  next();
}
export const auth=Router();
auth.post("/register",async(req,res)=>{
  await limitAttempt("register:"+req.ip,12);
  if(!req.body||Object.keys(req.body).some(k=>!["name","email","password"].includes(k)))
    return res.status(400).json({error:{message:"Invalid registration fields"}});
  res.status(201).json({user:await createAccount(req.body)});
});
// The route selects the required role. Never use a role supplied in JSON.
for (const [path, role] of [["/login","CUSTOMER"],["/admin/login","ADMIN"]]) {
  auth.post(path,async(req,res)=>{
  await limitAttempt("login:"+req.ip,60);
  const result=await login(req.body?.email,req.body?.password,token(req),role);
  res.cookie(cookie,result.token,{...options,maxAge:lifetime}).json({user:demo?{...result.user,demo:true}:result.user});
  });
}
auth.get("/me",authenticated,(req,res)=>res.json({user:demo?{...req.user,demo:true}:req.user}));
auth.post("/logout",authenticated,async(req,res)=>{
  await revoke(token(req));
  res.clearCookie(cookie,options).status(204).end();
});
