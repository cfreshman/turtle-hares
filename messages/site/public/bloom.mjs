// Sample the original rounded perimeter along rays from the physical button.
// Each ray is a damped spring. Preserve the original footprint on the far side.
function micRays(rect,x,y){
 const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2
 return Array.from({length:96},(_,i)=>{
   const angle=i*Math.PI/48,dx=Math.cos(angle),dy=Math.sin(angle)
   let lo=0,hi=Math.hypot(rect.width,rect.height)
   for(let j=0;j<15;j++){
     const r=(lo+hi)/2
     const a=Math.abs(x+dx*r-cx)-rect.width/2+23
     const b=Math.abs(y+dy*r-cy)-rect.height/2+23
     if(Math.hypot(Math.max(0,a),Math.max(0,b))>23)hi=r
     else lo=r
   }
   return {dx,dy,rest:lo}
 })
}
// A critically damped unit step. Shape runs from touch-down. Only color waits for audio.
const springStep=z=>1-(1+z)*Math.exp(-z)

export function geometry({bar,x,y,w,h,ratio}){
 const rays=micRays(bar,x,y),points=new Float64Array(rays.length*2)
 const edge=Math.hypot(Math.max(x,w-x),Math.max(y,h-y))+18
 const radius=Math.min(w*.45,h*.36,225)
 const height=h
 function setup(surface,full=false){
   const size=full?h:height
   if(surface.width!==Math.ceil(w*ratio))surface.width=Math.ceil(w*ratio)
   if(surface.height!==Math.ceil(size*ratio))surface.height=Math.ceil(size*ratio)
   const ctx=surface.getContext('2d')
   ctx.setTransform(ratio,0,0,ratio,0,(size-h)*ratio)
   return ctx
 }
 function paint(canvas,top,color,outline){
   if(!canvas)return
   canvas.clearRect(0,top,w,h-top)
   canvas.fillStyle=color
   canvas.beginPath()
   for(let j=0;j<=points.length;j+=2){
     const i=j===0?points.length-2:j-2,next=j%points.length
     const a=points[i],b=points[i+1],mx=(a+points[next])*.5,my=(b+points[next+1])*.5
     if(j===0)canvas.moveTo(mx,my)
     else canvas.quadraticCurveTo(a,b,mx,my)
   }
   canvas.closePath();canvas.fill()
   if(outline>0){
     canvas.strokeStyle='rgba(32,40,56,'+(.035*outline)+')'
     canvas.lineWidth=5;canvas.stroke()
     canvas.strokeStyle='rgba(52,68,85,'+(.21*outline)+')'
     canvas.lineWidth=1;canvas.stroke()
   }
 }

 function draw(ctx,t,ready=null){
   const p=.66*springStep(t*.022)+.34*t/(t+740)
   // Let the button form the first bulge, then smoothly accelerate the entire
   // perimeter. Capture changes neither elapsed time nor radial velocity.
   const q=springStep(.019*t*t*t/(t*t+180*180))
   const gold=ready===null?0:springStep(Math.max(0,t-ready)*.031)
   const ring=28+(radius-28)*p
   for(let i=0;i<rays.length;i++){
     const {dx,dy,rest}=rays[i],d=ring-rest
     const r=rest+(d+Math.sqrt(d*d+2600*p*p))/2
     const distance=r+(edge-r)*q
     points[i*2]=x+distance*dx
     points[i*2+1]=y+distance*dy
   }

   paint(ctx,0,'rgb(255,'+(255-61*gold)+','+(255-227*gold)+')',1-gold)
   return ready===null?q:Math.min(q,gold)
 }
 // The modal and paint worker share the very same perimeter and time origin.
 // Hand the browser a short interpolated clip track once per press.
 function mask(){
   return Array.from({length:21},(_,k)=>{
     draw(null,k*20)
     let polygon=''
     for(let i=0;i<points.length;i+=2)
       polygon+=(i?',':'')+points[i].toFixed(1)+'px '+points[i+1].toFixed(1)+'px'
     return {clipPath:'polygon('+polygon+')'}
   })
 }
 return {setup,height,draw,mask}
}

// Warm once. Never read the microphone, text or network in the drawing worker.
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope){
 let canvas,frame,run
 self.onmessage=({data})=>{
   if(data.canvas){
     canvas=data.canvas
     if(canvas.getContext('2d')&&self.requestAnimationFrame)self.requestAnimationFrame(()=>self.postMessage({ready:true}))
     else self.postMessage({unsupported:true})
     return
   }
   if(frame!==undefined)self.cancelAnimationFrame(frame)
   if(run){
     self.postMessage(run)
     run=null
   }
   if(!data.spec){
     const ctx=canvas.getContext('2d')
     ctx.resetTransform()
     ctx.clearRect(0,0,canvas.width,canvas.height)
     return
   }
   const shape=geometry(data.spec),ctx=shape.setup(canvas)
   let prev
   run={id:data.id,count:0,total:0,late:0,worst:0}
   function tick(now){
     if(prev!==undefined&&now>prev){
       const dt=now-prev
       run.count++;run.total+=dt;run.worst=Math.max(run.worst,dt)
       if(dt>22)run.late++
     }
     prev=now
     const progress=shape.draw(ctx,Math.max(0,performance.timeOrigin+now-data.start))
     if(progress<.997)frame=self.requestAnimationFrame(tick)
   }
   shape.draw(ctx,0)
   frame=self.requestAnimationFrame(tick)
 }
}
