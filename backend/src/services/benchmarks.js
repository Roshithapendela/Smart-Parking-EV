import {readFile} from "node:fs/promises";

export const sizes=[1000,10000,50000,100000];
const indexes=["Linear","Sorted","B-Tree","B+ Tree"];
const range=["Linear","Sorted","B+ Tree"];
const service=["ParkingService"];
export const workloads={
  Build:[indexes,1,"Construct from shuffled IDs, excluding vector sort"],
  Sort:[["Sorted"],1,"Sort copied IDs in place"],
  "Composite build":[["Sorted","B+ Tree"],1,"Build ordered availability key and ID pairs, including sorting"],
  Hit:[indexes,512,"Existing IDs"],
  Miss:[indexes,512,"Absent IDs"],
  Mixed:[[...indexes,...service],512,"Alternating hits and misses"],
  Small:[range,12,"Inclusive composite range returning 0.1%"],
  Medium:[range,12,"Inclusive composite range returning 1%"],
  Large:[range,12,"Inclusive composite range returning 10%"],
  Insert:[indexes,64,"Unique interleaved IDs"],
  Delete:[indexes,64,"Remove inserted IDs by value"],
  Filter:[service,1,"Available slots on floor 3"],
  Add:[service,1,"Add EV slot"],
  Availability:[service,1,"Mark added slot occupied"],
  Edit:[service,1,"Change hourly rate"],
  Remove:[service,1,"Remove added slot"]
};
export function validate(data){
  const expected=new Set();
  for(const size of sizes)for(const [op,[names]] of Object.entries(workloads)){
    for(const name of names)expected.add([size,op,name].join(":"));
  }
  if(JSON.stringify(data.dataset_sizes)!==JSON.stringify(sizes)||!Array.isArray(data.results)||
    !Array.isArray(data.limitations)||!data.limitations.every(v=>typeof v==="string")||
    !["cpu","os","compiler","flags","memory"].every(k=>typeof data.environment[k]==="string")||
    typeof data.methodology!=="string")throw Error("Invalid benchmark metadata");
  for(const r of data.results){
    if(!sizes.includes(r.size)||!expected.delete([r.size,r.operation,r.algorithm].join(":"))||
       r.batch!==workloads[r.operation][1]||r.workload!==workloads[r.operation][2]||
       r.repetitions!==5||r.unit!=="ns/op"||!Number.isFinite(r.median)||r.median<=0)
      throw Error("Invalid benchmark row");
  }
  if(expected.size)throw Error("Incomplete benchmark run");
  if(data.resources){
    const required=new Set(sizes.flatMap(size=>["sync","replay","rss","Working set","Peak working set"].map(op=>size+":"+op)));
    for(const r of data.resources){
      if(!required.delete(r.size+":"+r.operation))throw Error("Invalid resource measurement");
    }
    if(required.size)throw Error("Missing resource measurement");
    for(const row of [...data.results,...data.resources]){
      if(![row.baseline,row.baselineMax,row.median,row.max].every(v=>Number.isFinite(v)&&v>0)||
         row.max<row.median||row.baselineMax<row.baseline)throw Error("Invalid comparison");
    }
  }
  return data;
}
export async function benchmarks(req,res){
  try{
    const content=await readFile(new URL("../../../dsa-engine/benchmarks/comparison.json",import.meta.url),"utf8");
    res.json(validate(JSON.parse(content)));
  }catch(error){
    if(error.code==="ENOENT")return res.json({results:[]});
    res.status(503).json({error:{message:"Benchmark data could not be validated."}});
  }
}
