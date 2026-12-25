// Scores are radial distances in the horizontal plane. The height of each
// octagon is its place in the sequence, never a strength or a second rating.
const ink=['#1279a8','#6843b7','#af3b8f','#be502f','#956000','#79822b','#088566','#2261b3']
const el=(tag,cls,text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node}
const W=350,H=295
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
function arrow(name){
 const icon=document.createElementNS('http://www.w3.org/2000/svg','svg')
 const ref=document.createElementNS(icon.namespaceURI,'use')
 ref.setAttribute('href','/icons.svg#caret-'+name)
 icon.setAttribute('aria-hidden','true');icon.append(ref)
 return icon
}
export function messageStack(all,names,state,{open,rank,excerpt}){
 const root=el('section','stackHistory')
 const n=all.length
 const values=all.map(row=>row.rating.ratings.map(pair=>pair[0]))
 let selected=all.findIndex(r=>r.m.id===state.id)
 if(selected<0)selected=n-1
 const stage=el('div','stackStage')
 const canvas=el('canvas','scoreStack')
 canvas.setAttribute('role','img')
 canvas.dataset.layers=n
 const ratio=Math.max(2,Math.min(3,window.devicePixelRatio||1))
 canvas.width=W*ratio;canvas.height=H*ratio
 const ctx=canvas.getContext('2d')
 ctx.scale(ratio,ratio);ctx.lineJoin='round'
 const bar=el('div','stackBar')
 const track=el('input','stackRange')
 track.type='range';track.min=1;track.max=n;track.step=1;track.disabled=n===1
 track.setAttribute('aria-label','Message in score history')
 const info=el('div','stackInfo')
 const position=el('b','stackPosition'),stamp=el('span','stackDate')
 info.append(position,stamp)
 const prev=el('button','stackStep'),next=el('button','stackStep')
 prev.type=next.type='button'
 prev.append(arrow('left'));prev.setAttribute('aria-label','Earlier score slice')
 next.append(arrow('right'));next.setAttribute('aria-label','Later score slice')
 const chooser=el('div','stackChooser')
 chooser.append(info,track)
 bar.append(prev,chooser,next)
 const scores=el('div','stackScores')
 const metrics=names.map((name,i)=>{
   const b=el('button','stackMetric'),v=el('b','')
   b.type='button';b.style.setProperty('--trait',ink[i])
   b.append(el('span','',name),v)
   b.onclick=()=>rank(i)
   scores.append(b)
   return v
 })
 const card=el('button','stackMessage'),author=el('strong',''),body=el('span','pickQuote')
 const summary=el('span','rankDetails')
 summary.append(author,body);card.type='button';card.append(summary,arrow('right'))
 card.onclick=()=>open(all[selected],values[selected].indexOf(Math.max(...values[selected])))
 stage.append(canvas);root.append(stage,bar,scores,card)
 function path(points,stroke,width,fill,close=true){
   ctx.beginPath()
   for(const [x,y] of points)ctx.lineTo(x,y)
   if(close)ctx.closePath()
   if(fill){ctx.fillStyle=fill;ctx.fill()}
   if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
 }
 function dot([x,y],r,color){
   ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill()
 }
 function label(text,x,y){
   ctx.font='600 11px Noto, monospace';ctx.textBaseline='middle';ctx.textAlign='center'
   const w=ctx.measureText(text).width
   x=clamp(x,w/2+5,W-5-w/2);y=clamp(y,10,H-10)
   ctx.strokeStyle='#ffffffee';ctx.lineWidth=4;ctx.strokeText(text,x,y)
   ctx.fillStyle='#111';ctx.fillText(text,x,y)
 }
 let layers=[],frame=0
 // Retain the front and rear intersections separately. Compositing each
 // skin once keeps the interior visible as hundreds of slices overlap.
 const surface=document.createElement('canvas')
 const scale=2
 surface.width=W*scale;surface.height=H*scale
 const pixels=surface.getContext('2d'),buffer=pixels.createImageData(surface.width,surface.height)
 const depth=new Float32Array(surface.width*surface.height)
 const backDepth=new Float32Array(depth.length),rear=new Float32Array(depth.length)
 let lastAngle
 function solid(){
   if(lastAngle===state.angle){ctx.drawImage(surface,0,0,W,H);return}
   lastAngle=state.angle
   depth.fill(-Infinity);backDepth.fill(Infinity);buffer.data.fill(0)
   const width=surface.width,rgba=buffer.data
   function triangle(a,b,c,cap=0){
     const ax=a[0]*scale,ay=a[1]*scale,bx=b[0]*scale,by=b[1]*scale,cx=c[0]*scale,cy=c[1]*scale
     const dx=bx-ax,dy=by-ay,ex=cx-ax,ey=cy-ay,det=dx*ey-ex*dy
     if(Math.abs(det)<.00001)return
     const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))),x1=Math.min(width-1,Math.ceil(Math.max(ax,bx,cx)))
     const y0=Math.max(0,Math.floor(Math.min(ay,by,cy))),y1=Math.min(surface.height-1,Math.ceil(Math.max(ay,by,cy)))
     // A broad key light from upper left, with a quiet highlight on the end caps.
     const dz=(b[2]-a[2])*scale,ez=(c[2]-a[2])*scale
     const sign=det>0?1:-1,nx=(dy*ez-dz*ey)*sign,ny=(dz*ex-dx*ez)*sign,nz=Math.abs(det)
     const light=cap ? .88 : clamp(.49+.4*(-.67*nx-.5*ny+.48*nz)/Math.hypot(nx,ny,nz),.09,.94)
     const ix=[ax,bx,cx],iy=[ay,by,cy]
     for(let y=y0;y<=y1;y++){
       const py=y+.5-ay
       let left=x1,right=x0
       for(let j=0;j<3;j++){
         const k=(j+1)%3
         if((iy[j]>y+.5)===(iy[k]>y+.5))continue
         const x=ix[j]+(ix[k]-ix[j])*(y+.5-iy[j])/(iy[k]-iy[j])
         left=Math.min(left,x);right=Math.max(right,x)
       }
       for(let x=Math.max(x0,Math.floor(left));x<=Math.min(x1,Math.ceil(right));x++){
         const px=x+.5-ax,u=(px*ey-py*ex)/det,v=(py*dx-px*dy)/det
         if(u<-.00001||v<-.00001||u+v>1.00001)continue
         const at=y*width+x,z=a[2]+u*(b[2]-a[2])+v*(c[2]-a[2])
         if(z<=depth[at]&&z>=backDepth[at])continue
         const height=a[3]+u*(b[3]-a[3])+v*(c[3]-a[3])
         if(z<backDepth[at]){
           backDepth[at]=z
           rear[at]=.12+.15*light+.06*height
         }
         if(z<=depth[at])continue
         depth[at]=z
         const glow=light*light,ix=4*at
         rgba[ix]=17+height*(-15)+42*glow
         rgba[ix+1]=32+height*92+111*glow
         rgba[ix+2]=126+height*18+99*light
         rgba[ix+3]=cap?64:Math.round(116-58*light)
       }
     }
   }
   for(let i=1;i<n;i++)for(let k=0;k<8;k++){
     const l=(k+1)%8,a=layers[i-1].data,b=layers[i].data
     triangle(a[k],a[l],b[l]);triangle(a[k],b[l],b[k])
   }
   for(const p of n===1?[layers[0]]:[layers[0],layers[n-1]]){
     for(let k=0;k<8;k++)triangle(p.center,p.data[k],p.data[(k+1)%8],1)
   }
   for(let p=0;p<depth.length;p++){
     const index=p*4
     if(!rgba[index+3])continue
     const front=rgba[index+3]/255,back=(1-front)*rear[p]
     const alpha=front+back
     rgba[index]=(rgba[index]*front+51*back)/alpha
     rgba[index+1]=(rgba[index+1]*front+80*back)/alpha
     rgba[index+2]=(rgba[index+2]*front+178*back)/alpha
     const edge=!rgba[index-1]||!rgba[index+7]||!rgba[index+3-width*4]||!rgba[index+3+width*4]
     rgba[index+3]=edge?182:Math.round(255*alpha)
   }
   pixels.putImageData(buffer,0,0)
   ctx.drawImage(surface,0,0,W,H)
 }
 const draw=()=>{
   frame=0
   ctx.clearRect(0,0,W,H)
   const angles=names.map((_,i)=>state.angle+i*Math.PI/4-Math.PI/2)
   const vectors=angles.map(a=>[Math.cos(a),Math.sin(a)])
   const space=n===1?0:Math.min(165,88*(n-1)),tilt=n>1 ? .39 : .72
   function plane(i){
     const z=n===1?1:i/(n-1),cy=H/2+(.5-z)*space
     const size=.93+.07*z
     const point=(k,v)=>{
       const distance=size*v*1.18,y=vectors[k][1]*distance
       return [W/2+vectors[k][0]*distance,cy+y*tilt,y+(z-.5)*space*tilt,z]
     }
     // A small inner radius keeps zero scores distinct at the centre.
     return {cy,z,point,center:point(0,0),ring:v=>vectors.map((_,k)=>point(k,v)),data:values[i].map((v,k)=>point(k,(v+10)/1.1))}
   }
   layers=values.map((_,i)=>plane(i))
   const focus=layers[selected]
   solid()
   if(n>1){
     // Draw the eight seams only once. No full-scale exterior cage.
     ctx.globalAlpha=clamp(36/n,.16,1)
     for(let k=0;k<8;k++){
       const front=vectors[k][1]>=0
       path(layers.map(p=>p.data[k]),front?'#0b467852':'#59439849',front?1.05:.84,null,false)
     }
     ctx.globalAlpha=1
     // Keep every section in the mesh. Bound only the density of linework.
     const stride=Math.max(1,Math.ceil((n-1)/12))
     for(let i=0;i<n;i++){
       if(i===selected||i!==n-1&&i%stride)continue
       const cap=i===0||i===n-1
       path(layers[i].data,cap?'#26477599':'#16396a39',cap?1.05:.75)
     }
   }
   ctx.setLineDash([2,4])
   path(focus.ring(100),'#37485678',.85,null)
   ctx.setLineDash([])
   for(let k=0;k<8;k++){
     path([focus.center,focus.point(k,100)],'#465c6e48',.8,null,false)
     dot(focus.point(k,100),1.75,ink[k])
   }
   path(focus.data,'#0c1d32',4.2,'#ffda4d64')
   path(focus.data,'#ffde45',2.55)
   for(const [i,point] of focus.data.entries()){dot(point,3.7,'#fff');dot(point,2.75,ink[i])}
   for(let k=0;k<8;k++){
     const [x,y]=focus.point(k,100)
     label(names[k],x+vectors[k][0]*30,y+vectors[k][1]*15)
   }
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(draw)}
 function update(i){
   selected=clamp(i,0,n-1)
   const m=all[selected].m
   state.id=m.id
   const time=new Date(m.at).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
   prev.disabled=!selected;next.disabled=selected===n-1
   track.value=selected+1
   position.textContent=(selected+1)+' of '+n
   stamp.textContent=time
   track.setAttribute('aria-valuetext',position.textContent+' · '+time)
   const label=names.map((name,k)=>name+' '+values[selected][k]+'%')
   canvas.setAttribute('aria-label','3D message history, '+position.textContent+'. '+label.join(', '))
   canvas.dataset.index=selected
   canvas.dataset.angle=state.angle.toFixed(2)
   for(const [k,metric] of metrics.entries()){
     metric.textContent=values[selected][k]+'%'
     metric.parentElement.setAttribute('aria-label',label[k]+'. Rank messages by '+names[k])
   }
   author.textContent=m.agentLabel||m.author.slice(0,1).toUpperCase()+m.author.slice(1)
   body.textContent=excerpt(m.body)||'View message'
   schedule()
 }
 prev.onclick=()=>update(selected-1)
 next.onclick=()=>update(selected+1)
 track.oninput=()=>update(Number(track.value)-1)
 const point=e=>{const b=canvas.getBoundingClientRect();return [(e.clientX-b.left)*W/b.width,(e.clientY-b.top)*H/b.height]}
 let drag
 canvas.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0)return
   const [x,y]=point(e)
   canvas.setPointerCapture(e.pointerId)
   drag={x,y,angle:state.angle,index:selected,id:e.pointerId}
 }
 canvas.onpointermove=e=>{
   if(!drag||e.pointerId!==drag.id)return
   const [x,y]=point(e),dx=x-drag.x,dy=y-drag.y
   if(!drag.axis&&Math.max(Math.abs(dx),Math.abs(dy))<5)return
   if(!drag.axis)drag.axis=Math.abs(dx)>Math.abs(dy)?'x':'y'
   if(drag.axis==='x'){
     state.angle=drag.angle+dx*Math.PI/154
     canvas.dataset.angle=state.angle.toFixed(2);schedule()
   }else if(n>1)update(drag.index-Math.round(dy*(n-1)/Math.max(1,layers[0].cy-layers[n-1].cy)))
 }
 canvas.onpointerup=e=>{
   if(!drag||e.pointerId!==drag.id)return
   const [x,y]=point(e)
   if(!drag.axis&&layers.length){
     let index=selected,distance=Infinity
     for(let j=0;j<layers.length;j++){
       const points=layers[j].data
       for(let k=0;k<8;k++){
         const a=points[k],b=points[(k+1)%8],dx=b[0]-a[0],dy=b[1]-a[1]
         const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1),0,1)
         const d=Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)
         if(d<distance){index=j;distance=d}
       }
     }
     update(index)
   }
   drag=null
 }
 canvas.onlostpointercapture=canvas.onpointercancel=()=>{drag=null}
 update(selected)
 return root
}
