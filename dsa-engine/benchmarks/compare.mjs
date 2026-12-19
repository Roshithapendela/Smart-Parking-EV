import {readFileSync,writeFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import os from "node:os";
import {validate,sizes,workloads} from "../../backend/src/services/benchmarks.js";

const file=name=>new URL(name,import.meta.url);
function load(phase){
  const samples=new Map();
  function add(size,algorithm,operation,trial,value){
    const key=[size,algorithm,operation].join(":");
    if(!samples.has(key))samples.set(key,new Map());
    const group=samples.get(key);
    if(group.has(trial)||!Number.isFinite(value)||value<=0)throw Error("Invalid sample "+key);
    group.set(trial,value);
  }
  const csv=readFileSync(file(phase+".csv"),"utf8").trim().split(/\r?\n/);
  for(const line of csv.slice(1)){
    const [size,trial,algorithm,operation,batch,total]=line.split(",");
    if(algorithm!=="Process"&&workloads[operation][1]!==+batch)throw Error("Unexpected batch");
    add(+size,algorithm,operation,+trial,+total/+batch);
  }
  for(const row of JSON.parse(readFileSync(file(phase+"-storage.json")))){
    for(const op of ["sync","replay","rss"])add(row.size,"Storage",op,row.trial,row[op]);
  }
  return (size,algorithm,operation)=>{
    const group=samples.get([size,algorithm,operation].join(":"));
    const n=algorithm==="Storage"?3:5;
    const sorted=Array.from({length:n},(_,i)=>group.get(i+1)).sort((a,b)=>a-b);
    if(group.size!==n||sorted.some(v=>!Number.isFinite(v)))throw Error("Missing trial");
    return [sorted[Math.floor(n/2)],sorted.at(-1)];
  };
}
const before=load("before"),after=load("after");
function comparison(size,algorithm,operation){
  const [baseline,baselineMax]=before(size,algorithm,operation);
  const [median,max]=after(size,algorithm,operation);
  return {size,algorithm,operation,baseline,baselineMax,median,max};
}
const results=[],resources=[];
for(const size of sizes){
  for(const [op,[names,batch,workload]] of Object.entries(workloads)){
    for(const name of names)results.push({...comparison(size,name,op),unit:"ns/op",batch,workload,repetitions:5});
  }
  for(const op of ["sync","replay","rss"])resources.push(comparison(size,"Storage",op));
  for(const op of ["Working set","Peak working set"])resources.push(comparison(size,"Process",op));
}
const report=validate({
  dataset_sizes:sizes,results,resources,
  environment:{cpu:os.cpus()[0].model.trim(),os:os.type()+" "+os.release()+" "+os.arch(),
    compiler:execFileSync("g++",["--version"],{encoding:"utf8"}).split(/\r?\n/)[0],
    flags:"-std=c++17 -O3 -DNDEBUG -pthread -lpsapi",
    memory:"Windows whole-process working set and cumulative peak. Node RSS includes PGlite. Per-index memory unavailable."},
  methodology:"One warmup, five C++ trials and three storage trials. Median and maximum batch averages. MT19937 seeds 81073 + size and 19273 + trial.",
  limitations:["Storage uses isolated in-memory PGlite. Sync measures one slot edit projection. Replay uses one slot and repeated empty dispatches. HTTP and network latency excluded.",
    "Service changes are single timed operations. Timings vary with clock granularity, load, cache state and allocator reuse.",
    "Remaining costs include long journal replay, full recovery refresh, queue compaction and conflict scans."]
});
writeFileSync(file("comparison.json"),JSON.stringify(report,null,2)+"\n");
for(const r of [...results,...resources].filter(r=>r.size===100000))
  console.log(r.algorithm,r.operation,r.baseline,r.median,r.baselineMax,r.max);
