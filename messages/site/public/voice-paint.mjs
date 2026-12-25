export function activeCue(cues,time){
 let lo=0,hi=cues.length
 while(lo<hi){const i=(lo+hi)>>1;if(time<cues[i].start)hi=i;else lo=i+1}
 const q=cues[lo-1]
 return q&&time<q.end?q:null
}
function lines(ctx,text,width){
 const rows=[]
 for(const word of text.trim().split(/\s+/)){
   if(!word)continue
   const last=rows.at(-1)
   if(last&&ctx.measureText(last+' '+word).width<=width){rows[rows.length-1]+=' '+word;continue}
   let rest=''
   for(const c of word){
     if(rest&&ctx.measureText(rest+c).width>width){rows.push(rest);rest=''}
     rest+=c
   }
   rows.push(rest)
 }
 return rows
}
function fit(ctx,text,width,height,size){
 let rows
 do{
   ctx.font='600 '+size+'px Noto, monospace'
   rows=lines(ctx,text,width)
   if(rows.length*size*1.26<=height)return {rows,line:size*1.26}
   size=Math.max(6,Math.floor(size*.9))
 }while(size>6)
 throw Error('Split the long caption into shorter lines.')
}
export function paint(ctx,m,seconds,background,waveform=true){
 const {width:w,height:h}=ctx.canvas
 const d=Math.min(w,h),p=seconds/m.seconds
 const margin=d*.055,inner=w-2*margin
 ctx.clearRect(0,0,w,h)
 if(background){
   const bw=background.videoWidth||background.naturalWidth||background.width,bh=background.videoHeight||background.naturalHeight||background.height
   const s=Math.max(w/bw,h/bh)
   if(bw&&bh)ctx.drawImage(background,(w-s*bw)/2,(h-s*bh)/2,s*bw,s*bh)
 }else if(background===null){
   const wash=ctx.createLinearGradient(0,0,w,h)
   wash.addColorStop(0,'#162e35');wash.addColorStop(.62,'#135664');wash.addColorStop(1,'#80aca3')
   ctx.fillStyle=wash;ctx.fillRect(0,0,w,h)
 }
 ctx.textAlign='left';ctx.textBaseline='middle'
 if(m.title.trim()){
   const t=fit(ctx,m.title,inner-d*.06,h*.21,d*.034)
   const tw=Math.max(...t.rows.map(r=>ctx.measureText(r).width))
   ctx.fillStyle='rgba(255,250,235,.96)'
   ctx.beginPath();ctx.roundRect(margin,margin,tw+d*.046,t.rows.length*t.line+d*.025,d*.015);ctx.fill()
   ctx.fillStyle='#101511'
   t.rows.forEach((r,i)=>ctx.fillText(r,margin+d*.023,margin+d*.0125+t.line*(i+.5)))
 }
 const waveY=h-d*.108
 const cue=activeCue(m.cues,seconds)
 if(cue){
   const {rows,line}=fit(ctx,cue.text,inner,h*.46,d*(w>h?.052:.046))
   const top=waveY-d*.102-line*rows.length
   ctx.fillStyle='#fff';ctx.textAlign='center'
   ctx.shadowColor='rgba(0,0,0,.86)';ctx.shadowBlur=.007*d;ctx.shadowOffsetY=.0018*d
   ctx.lineJoin='round';ctx.lineWidth=d*.0053;ctx.strokeStyle='rgba(0,0,0,.84)'
   rows.forEach((r,i)=>{const y=top+line*(i+.5);ctx.strokeText(r,w/2,y);ctx.fillText(r,w/2,y)})
   ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0
 }
 if(!waveform)return
 paintBars(ctx,m,p,w,h)
 paintCursor(ctx,m,seconds)
}
export function paintBars(ctx,m,p,w,h){
 const d=Math.min(w,h),margin=d*.055,inner=w-2*margin,waveY=h-d*.108
 const bars=Math.min(m.wave.length,Math.round(103*w/d))
 const step=inner/bars
 ctx.lineCap='round';ctx.lineWidth=step*.53
 for(let i=0;i<bars;i++){
   let peak=0
   for(let j=Math.floor(i*m.wave.length/bars);j<Math.floor((i+1)*m.wave.length/bars);j++)peak=Math.max(peak,m.wave[j])
   const ht=peak/255*d*.043
   const x=margin+(i+.5)*step
   const tone=(i+.5)/bars<p?'#ffda59':'#fff'
   ctx.beginPath();ctx.moveTo(x,waveY-Math.max(.3,ht));ctx.lineTo(x,waveY+Math.max(.3,ht))
   ctx.strokeStyle='#000a';ctx.lineWidth=step*.88;ctx.stroke()
   ctx.strokeStyle=tone;ctx.lineWidth=step*.53;ctx.stroke()
 }
}
export function paintCursor(ctx,m,seconds){
 const {width:w,height:h}=ctx.canvas
 const d=Math.min(w,h),margin=d*.055,inner=w-2*margin,waveY=h-d*.108,p=seconds/m.seconds
 ctx.lineCap='round'
 const x=margin+Math.max(0,Math.min(1,p))*inner
 ctx.lineWidth=d*.0042;ctx.strokeStyle='#fff'
 ctx.beginPath();ctx.moveTo(x,waveY-d*.061);ctx.lineTo(x,waveY+d*.061)
 ctx.strokeStyle='#000b';ctx.lineWidth=d*.0075;ctx.stroke()
 ctx.strokeStyle='#fff';ctx.lineWidth=d*.0042;ctx.stroke()
}
