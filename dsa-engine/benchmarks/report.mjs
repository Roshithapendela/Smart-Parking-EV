import {readFileSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import os from "node:os";
import {sizes,validate,workloads} from "../../backend/src/services/benchmarks.js";

const path=file=>new URL(file,import.meta.url);
const lines=readFileSync(path("raw.csv"),"utf8").trim().split(/\r?\n/);
if(!/^size,trial,algorithm,operation,batch,total_ns(_or_bytes)?$/.test(lines.shift()))throw Error("Unexpected CSV header");
const groups=new Map();
for(const line of lines){
  const [size,trial,algorithm,operation,batch,ns]=line.split(",");
  if(algorithm==="Process")continue;
  const key=[size,operation,algorithm].join(":");
  if(!groups.has(key))groups.set(key,{size:+size,algorithm,operation,batch:+batch,samples:new Map()});
  const row=groups.get(key);
  if(!/^[1-5]$/.test(trial)||row.samples.has(trial)||+batch!==row.batch||
     !Number.isSafeInteger(+ns)||+ns<=0)throw Error("Invalid trial");
  row.samples.set(trial,+ns/+batch);
}
const results=Array.from(groups.values(),({samples,...row})=>({
  ...row,repetitions:samples.size,unit:"ns/op",median:[...samples.values()].sort((a,b)=>a-b)[2],
  workload:workloads[row.operation][2]
}));
const report=validate({
  environment:{
    cpu:os.cpus()[0].model.trim()+" · "+os.cpus().length+" logical processors",
    os:os.type()+" "+os.release()+" "+os.arch(),
    compiler:execFileSync("g++",["--version"],{encoding:"utf8"}).split(/\r?\n/)[0],
    flags:"-std=c++17 -O3 -DNDEBUG -pthread",
    memory:"Per-index allocations, process RSS and peak RSS unavailable"
  },
  dataset_sizes:sizes,
  methodology:"steady_clock · One warmup and five independent trials. Median of batch averages. Dataset seed 81073 + size, query seed 19273 + trial. Output checks run outside timing.",
  results,
  limitations:[
    "Synthetic data, fixed execution order and one machine. System load and cache state affect timings.",
    "ID vector construction excludes sorting. Composite builds include sorting. B+ Tree ID lookups use a dedicated ID index.",
    "Service writes include incremental index maintenance. HTTP, journal and PostgreSQL time are excluded.",
    "Small, medium and large ranges return 0.1%, 1% and 10% of records. Results are materialized, then checked as sets."
  ]
});
writeFileSync(path("results.json"),JSON.stringify(report,null,2)+"\n");
console.log(report.environment,results.length);
for(const r of results.filter(r=>r.size===100000))console.log(r.operation,r.algorithm,r.median);
