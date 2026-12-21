import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";

const context = new AsyncLocalStorage();
const kinds = new Set(["database","worker","lifecycle","payment","email","webhook","request","server"]);
export function failure(component) {
  console.error(JSON.stringify({time:new Date().toISOString(),event:"failure",
    component:kinds.has(component)?component:"server",requestId:context.getStore()}));
}

export function observe(req,res,next) {
  const requestId=randomUUID();
  res.set("X-Request-ID",requestId);
  const start=performance.now();
  res.once("finish",()=>{
    // Never include URLs, route parameters, headers, bodies or exception text.
    if(process.env.NODE_ENV==="production" || process.env.REQUEST_LOG==="1")
      console.log(JSON.stringify({time:new Date().toISOString(),event:"http",requestId,
        method:req.method,status:res.statusCode,ms:Math.round(performance.now()-start)}));
  });
  context.run(requestId,next);
}
