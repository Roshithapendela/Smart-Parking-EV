import React,{useEffect,useState} from "react";
import {Bar,BarChart,ResponsiveContainer,XAxis,YAxis,Tooltip,CartesianGrid} from "recharts";
import {api} from "./auth.jsx";

const groups=[
  ["Point search",["Mixed","Hit","Miss"]],
  ["Range queries",["Small","Medium","Large"]],
  ["Index construction",["Build","Sort","Composite build"]],
  ["Index updates",["Insert","Delete"]],
  ["ParkingService",["Mixed","Filter","Add","Availability","Edit","Remove"]]
];
const complexity=[
  ["Linear vector","O(n)","O(1) amortized append","O(n)","O(n)"],
  ["Sorted vector","O(log n)","O(n)","O(n)","O(log n + k)"],
  ["B-Tree","O(log n)","O(log n)","O(log n)","Unmeasured"],
  ["B+ Tree","O(log n)","O(log n)","O(log n)","O(log n + k)"],
];
function format(ns){
  const [scale,unit]=ns>=1e9?[1e9,"s"]:ns>=1e6?[1e6,"ms"]:ns>=1000?[1000,"µs"]:[1,"ns"];
  return Number((ns/scale).toPrecision(3))+" "+unit;
}
function Comparison({title,rows}){
  const points=rows.map(r=>({...r,label:title==="ParkingService"?r.operation:r.algorithm+" · "+r.operation}));
  return <section className="panel comparison">
    <h3>{title}</h3>
    <div aria-hidden="true">
      <ResponsiveContainer width="100%" height={points.length*36+40}>
        <BarChart layout="vertical" data={points} margin={{right:18}}>
          <CartesianGrid horizontal={false} stroke="var(--border)"/>
          <XAxis type="number" scale="log" domain={[1,"auto"]} tickFormatter={format} tick={{fill:"var(--muted)",fontSize:11}} minTickGap={20}/>
          <YAxis dataKey="label" type="category" width={125} interval={0} tick={{fill:"var(--ink)",fontSize:11}}/>
          <Tooltip cursor={false} formatter={value=>[format(value),"Median"]} contentStyle={{background:"var(--surface)",borderColor:"var(--border)"}}/>
          <Bar dataKey="median" fill="var(--accent)" barSize={14} radius={[0,4,4,0]} isAnimationActive={false}/>
        </BarChart>
      </ResponsiveContainer>
    </div>
    <div>{points.map(r=><div className="row" key={r.label}><span>{r.label}</span><b>{format(r.median)}</b></div>)}</div>
    <small>{[...new Set(rows.map(r=>r.workload+" ("+r.batch+"/trial)"))].join(" · ")}</small>
  </section>;
}

export default function Performance(){
  const [report,setReport]=useState(null),[error,setError]=useState("");
  const [size,setSize]=useState(100000),[algorithm,setAlgorithm]=useState("All"),[operation,setOperation]=useState("All");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    api("benchmarks").then(data=>{if(active)setReport(data);}).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[attempt]);
  if(error)return <div role="alert">{error} <button onClick={()=>{setError("");retry(attempt+1);}}>Retry</button></div>;
  if(!report)return <p className="skeleton" role="status">Loading measurements…</p>;
  if(!report.results.length)return <p className="empty">No measured results available.</p>;
  const rows=report.results.filter(r=>r.size===size&&(algorithm==="All"||r.algorithm===algorithm)&&(operation==="All"||r.operation===operation));
  const values=key=>["All",...new Set(report.results.map(r=>r[key]))];
  return <>
    <section className="panel">
      <h2>Performance analytics</h2>
      <p>Offline C++ measurements · Median time per operation across five trials. Each chart uses a logarithmic time axis starting at 1 ns. Shorter bars indicate lower latency.</p>
      <div className="fields">
        <label>Dataset size<select value={size} onChange={e=>setSize(Number(e.target.value))}>{report.dataset_sizes.map(n=><option value={n} key={n}>{n.toLocaleString()} slots</option>)}</select></label>
        <label>Algorithm<select value={algorithm} onChange={e=>setAlgorithm(e.target.value)}>{values("algorithm").map(a=><option key={a}>{a}</option>)}</select></label>
        <label>Operation<select value={operation} onChange={e=>setOperation(e.target.value)}>{values("operation").map(a=><option key={a}>{a}</option>)}</select></label>
      </div>
    </section>
    {rows.length?<><div className="metrics">
      {[["Records",size.toLocaleString()],["Measurements",rows.length],["Timed trials",rows.reduce((n,r)=>n+r.repetitions,0)]].map(([label,value])=><section className="panel" key={label}>{label}<strong>{value}</strong></section>)}
    </div>
    <div className="charts">{groups.map(([title,ops])=>{
      const subset=rows.filter(r=>ops.includes(r.operation)&&(title==="ParkingService")===(r.algorithm==="ParkingService"));
      return subset.length?<Comparison key={title} title={title} rows={subset}/>:null;
    })}</div></>:<p className="empty">No measured results available.</p>}
    <section className="panel"><h3>Measurement environment</h3>
      <dl>{Object.entries(report.environment).map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
      <p>{report.methodology}</p>{report.limitations.map(note=><p key={note}>{note}</p>)}
    </section>
    <section className="panel"><h3>Asymptotic costs</h3><div className="scroll"><table>
      <thead><tr>{["Structure","Lookup","Insert","Delete","Range"].map(k=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{complexity.map(row=><tr key={row[0]}>{row.map((cell,i)=><td key={i} data-label={["Structure","Lookup","Insert","Delete","Range"][i]}>{cell}</td>)}</tr>)}</tbody>
    </table></div>
    <p>Textbook bounds assume fixed node capacity and k returned keys. This B+ implementation can spend O(log² n) refreshing separators during cascading updates. ParkingService copies records and rebuilds both trees on writes.</p></section>
  </>;
}
