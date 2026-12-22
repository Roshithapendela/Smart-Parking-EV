import express from "express";
import { fileURLToPath } from "node:url";
import { facility } from "./routes/facility.js";

import { healthRouter } from "./routes/healthRoutes.js";
import { errorHandler, notFound } from "./middleware/errors.js";

import {auth,sameOrigin} from "./routes/auth.js";
import {ServiceError} from "./services/engine.js";

export const app = express();

import {observe} from "./observability.js";
app.disable("x-powered-by");
app.use(observe);
app.use((_req,res,next)=>{res.set({"Permissions-Policy":"camera=(self), microphone=(), geolocation=()","X-Frame-Options":"DENY"});next()});
app.use((_req,res,next)=>{
  res.set({"X-Content-Type-Options":"nosniff","Referrer-Policy":"same-origin","Content-Security-Policy":"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
  next();
});
import {billing} from "./routes/billing.js";
import {webhook} from "./services/stripe.js";
app.post("/api/stripe/webhook",express.raw({type:"application/json",limit:"512kb",inflate:false}),webhook);
app.use(express.json({ limit: "1mb" }));
app.use("/api", healthRouter);
app.use("/api",sameOrigin);
import {security,audit} from "./routes/security.js";
app.use("/api",audit)
app.use("/api/security",security)
app.use("/api/auth",auth);
app.use("/api/billing",billing);
import {members} from "./routes/members.js";
import {visits} from "./routes/visits.js";
app.use("/api",visits);
app.use("/api",members);
app.use("/api", facility);
app.use((err,_req,res,next)=>err instanceof ServiceError?res.status(err.status).json({error:{message:err.message}}):next(err));
app.use(express.static(fileURLToPath(new URL("../../frontend/dist/", import.meta.url))));
app.use(notFound);
app.use(errorHandler);
