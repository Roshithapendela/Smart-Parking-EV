import { Router } from "express";

import { getHealth } from "../controllers/healthController.js";

export const healthRouter = Router();

import {engine} from "../services/engine.js";
healthRouter.get("/health", getHealth);

// Probe the same journal/worker path as authenticated reads. Coalesce concurrent probes.
let probe;
healthRouter.get("/ready", async (_req,res)=>{
  res.set("Cache-Control","no-store");
  if(!probe) {
    probe=engine("getChargers",["","true"]).then(()=>true,()=>false);
    probe.then(()=>setTimeout(()=>{probe=undefined},1500).unref());
  }
  const ready=await probe;
  res.status(ready?200:503).json({status:ready?"ready":"unavailable"});
});
