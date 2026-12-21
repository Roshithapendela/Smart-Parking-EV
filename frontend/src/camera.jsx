import React,{useEffect,useRef,useState} from "react";
import {Camera} from "lucide-react";

// Decode locally at a bounded rate. Never upload camera frames.
export function CameraReader({paused,onCode}){
 const [enabled,enable]=useState(false),[side,face]=useState("environment"),[status,say]=useState("");
 const video=useRef(null),last=useRef(""),read=useRef(onCode),hold=useRef(paused);
 read.current=onCode;hold.current=paused;
 useEffect(()=>{
 if(!enabled)return;
 let stream,closed=false,timer;
 const node=video.current;
 const canvas=document.createElement("canvas");
 const ctx=canvas.getContext("2d",{willReadFrequently:true});
 const stop=()=>stream?.getTracks().forEach(t=>t.stop());
 async function start(){
 try{
 if(!navigator.mediaDevices?.getUserMedia){say("Camera access requires HTTPS or localhost and a supported browser.");enable(false);return}
 say("Waiting for camera permission…");
 stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:side},width:{ideal:1280}}});
 if(closed){stop();return}
 node.srcObject=stream;await node.play();
 const decode=(await import("jsqr")).default;
 if(closed)return;
 say("Hold the pass inside the frame.");
 function tick(){
 if(closed)return;
 if(!document.hidden&&!hold.current&&node.readyState>=2&&node.videoWidth){
 const factor=Math.min(1,720/Math.max(node.videoWidth,node.videoHeight));
 const w=Math.floor(node.videoWidth*factor),h=Math.floor(node.videoHeight*factor);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 ctx.drawImage(node,0,0,w,h);
 const code=decode(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:"dontInvert"})?.data;
 if(code&&code!==last.current){
 if(/^[a-f0-9]{64}$/.test(code)){last.current=code;hold.current=true;read.current(code);say("Scan paused. Verify or clear this pass.")}
 else say("Unrecognized QR code. Show a ParkVolt pass.");
 }else if(code)say("Already scanned. Present a different pass.");
 else say("Hold the pass inside the frame.");
 }
 timer=setTimeout(tick,240)
 }
 tick();
 }catch(e){
 if(closed)return;
 say(e.name==="NotAllowedError"?"Camera permission denied. Allow access or use an image or pass code.":"Camera unavailable. Try the other camera or use an image or pass code.");
 enable(false);stop()
 }
 }
 start();
 return ()=>{closed=true;clearTimeout(timer);stop();node.srcObject=null};
 },[enabled,side]);
 return <div className="cameraReader"><div className="row"><button onClick={()=>{say("");enable(!enabled)}}><Camera/>{enabled?"Stop camera":"Start camera"}</button>
 {enabled&&<button onClick={()=>face(side==="environment"?"user":"environment")}>Switch camera</button>}
 <span role="status">{status}</span></div>
 {enabled&&<video muted playsInline ref={video} aria-label="Live parking pass scanner"/>}</div>
}