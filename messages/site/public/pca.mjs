// These eight scores have the same 0–100 scale. Center the columns without
// rescaling them, so a trait with a one-point range stays a small effect.
export function principalScores(values){
 const d=8,n=values.length
 if(values.some(row=>row.length!==d||row.some(x=>!Number.isFinite(x))))throw Error('Expected eight numeric scores.')
 const map=fn=>Array.from({length:d},(_,i)=>fn(i))
 const mean=map(i=>n?values.reduce((s,v)=>s+v[i],0)/n:0)
 const centered=values.map(row=>row.map((x,i)=>x-mean[i]))
 const a=map(i=>map(j=>centered.reduce((s,v)=>s+v[i]*v[j],0)/Math.max(1,n-1)))
 const total=map(i=>a[i][i]).reduce((s,x)=>s+x,0)
 if(n<2||total<=1e-12)return {mean,total:0,axes:[],points:values.map(()=>[])}
 const v=map(i=>map(j=>+(i===j)))
 // Symmetric Jacobi eigensolver. Columns of v are the principal directions.
 for(let sweep=0;sweep<64;sweep++){
   let changed=false
   for(let p=0;p<d-1;p++)for(let q=p+1;q<d;q++){
     const apq=a[p][q]
     if(Math.abs(apq)<total*1e-13)continue
     changed=true
     const angle=.5*Math.atan2(2*apq,a[q][q]-a[p][p]),c=Math.cos(angle),s=Math.sin(angle)
     const app=a[p][p],aqq=a[q][q]
     for(let i=0;i<d;i++){
       if(i!==p&&i!==q){
         const x=a[i][p],y=a[i][q]
         a[p][i]=a[i][p]=c*x-s*y
         a[q][i]=a[i][q]=s*x+c*y
       }
       const x=v[i][p],y=v[i][q]
       v[i][p]=c*x-s*y
       v[i][q]=s*x+c*y
     }
     a[p][p]=c*c*app-2*c*s*apq+s*s*aqq
     a[q][q]=s*s*app+2*c*s*apq+c*c*aqq
     a[p][q]=a[q][p]=0
   }
   if(!changed)break
 }
 const axes=map(i=>{
   const vector=map(j=>v[j][i])
   const dominant=vector.reduce((b,x,k)=>Math.abs(x)>Math.abs(vector[b])+1e-12?k:b,0)
   const sign=vector[dominant]<0?-1:1
   return {weight:vector.map(x=>x*sign),variance:a[i][i],share:a[i][i]/total,dominant}
 }).filter(e=>e.share>1e-10).sort((x,y)=>y.variance-x.variance)
 const points=centered.map(row=>axes.map(e=>row.reduce((sum,x,j)=>sum+x*e.weight[j],0)))
 return {mean,total,axes,points}
}

const html=(tag,cls='',value='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=value;return e}
const svg=(tag,props,txt='')=>{
 const e=document.createElementNS('http://www.w3.org/2000/svg',tag)
 for(const [k,v] of Object.entries(props))e.setAttribute(k,v)
 e.textContent=txt;return e
}
const button=(cls,name,action)=>{
 const b=html('button',cls,name);b.type='button';b.onclick=action;return b
}
const percent=x=>x>0&&x<.005?'<1%':Math.round(x*100)+'%'
const side=v=>Math.abs(v)<.005?'0':(v>0?'+':'−')+Math.abs(v).toFixed(2).replace(/^0/,'')
export function pcaView(rows,names,state,{open,excerpt}){
 const wrap=html('div','pcaView')
 const values=rows.map(r=>r.rating.ratings.map(x=>x[0]))
 const {axes,points}=principalScores(values)
 if(!axes.length){
   wrap.append(html('p','pcaEmpty',rows.length<2?'PCA needs at least two scored messages.':'These messages have identical scores. There’s no variation to plot yet.'))
   return wrap
 }
 let x=axes[state.x]?state.x:0
 let y=axes.length<2?-1:axes[state.y]&&state.y!==x?state.y:x===0?1:0
 let ix=rows.findIndex(r=>r.m.id===state.id)
 if(ix<0)ix=rows.length-1
 let trait=state.trait??-1
 const header=html('div','pcaHeadline'),keys=html('div','pcaKeys'),panel=html('div','pcaPanel')
 const quick=html('div','pcaQuick'),inspect=html('div','pcaInspect'),legend=html('div','pcaLegend'),weights=html('div','pcaWeights')
 const dots=svg('svg',{viewBox:'0 0 336 186',role:'img','aria-label':'Message positions relative to the average. Slide to select a message and lift to keep it selected.'})
 const select=(slot,value)=>{
   const box=html('label','pcaAxis '+slot),input=html('select')
   box.append(html('span','',slot==='row'?'→':'↑'))
   input.setAttribute('aria-label',slot==='row'?'Horizontal component':'Vertical component')
   axes.forEach((axis,i)=>input.append(new Option('PC '+(i+1)+' · '+percent(axis.share),String(i))))
   input.value=value
   input.onchange=()=>{
     const next=Number(input.value)
     if(slot==='row'){if(next===y)y=x;x=next}
     else{if(next===x)x=y;y=next}
     state.x=x;state.y=y;draw()
     keys.querySelector('.'+slot+' select')?.focus({preventScroll:true})
   }
   box.append(input);return box
 }
 panel.append(dots)
 const back=button('pcaMove','‹',()=>pick((ix+rows.length-1)%rows.length))
 const next=button('pcaMove','›',()=>pick((ix+1)%rows.length))
 back.setAttribute('aria-label','Previous scored message')
 next.setAttribute('aria-label','Next scored message')
 const show=button('pcaOpen','',()=>open(rows[ix],trait<0?axes[x].dominant:trait))
 inspect.append(back,show,next)
 const guide=html('details','pcaGuide')
 guide.append(html('summary','','How to read PCA'),
   html('p','','Each point represents a message. The cross marks the average of this group. Nearby points have similar scores along the displayed directions. Messages can still differ on hidden axes. Slide a finger to select the nearest point. Lift to keep it selected. Tap again to cycle through messages stacked together.'),
   html('p','','Arrows point in the direction of higher scores for each trait. A dot means almost no weight on the displayed axes. Each principal component (PC) combines all eight scores. PC 1 captures the most variation. Each following axis picks up a different pattern. The percentages show how much variation each axis explains.'),
   html('p','','We subtract the group average from each 0–100 trait score, then multiply by the signed weights below and add. Positive weights pull right or up. Negative weights pull left or down. Confidence is excluded. Axes are recalculated separately for Agents and Me as messages load.'))
 wrap.append(header,keys,panel,inspect,legend,quick,weights,guide)
 function pick(index){
   ix=index;state.id=rows[index].m.id;highlight()
 }
 let coords=[],ring
 function highlight(){
   const row=rows[ix].m,[cx,cy]=coords[ix]
   ring.setAttribute('cx',cx);ring.setAttribute('cy',cy)
   const same=coords.filter(([a,b])=>Math.abs(cx-a)<.01&&Math.abs(cy-b)<.01).length
   const who=row.author==='you'?'You':row.agentLabel||row.author
   const heading=html('span','pcaWho',String(who)[0].toUpperCase()+String(who).slice(1)+' · '+(ix+1)+' of '+rows.length+(same>1?' · '+same+' here':''))
   show.replaceChildren(heading,html('span','pcaSnippet',excerpt(row.body||'').replace(/\s+/g,' ')||'View message'),html('span','pcaRead','Open full message ›'))
   show.setAttribute('aria-label','Open message '+(ix+1)+' of '+rows.length)
   legend.replaceChildren()
   if(trait>=0){
     legend.append(html('b','',names[trait]+' '+values[ix][trait]+'%'),html('span','pcaTint','0 → 100%'))
   }else legend.append(html('b','','All eight traits'),html('span','','Tap to see its direction'))
 }
 function draw(){
   const ax=axes[x],ay=axes[y]
   header.replaceChildren(html('b','',percent(ax.share+(ay?.share||0))),html('span','',ay?'of variation in these two axes':'of variation on one axis'))
   keys.replaceChildren(select('row',x))
   if(ay)keys.append(select('col',y))
   else keys.append(html('span','pcaSingle','One pattern varies'))
   const u=points.map(p=>p[x]),v=points.map(p=>p[y]||0)
   const left=Math.min(0,...u),right=Math.max(0,...u),top=Math.max(0,...v),bottom=Math.min(0,...v)
   const scale=Math.min(300/(right-left),154/(top-bottom))
   const cx=168-(left+right)*scale/2,cy=93+(top+bottom)*scale/2
   coords=points.map((_,i)=>[cx+scale*u[i],cy-scale*v[i]])
   dots.replaceChildren()
   for(let i=1;i<8;i++)dots.append(svg('line',{x1:i*42,x2:i*42,y1:5,y2:181,stroke:'#e6ebef'}))
   for(let i=1;i<5;i++)dots.append(svg('line',{x1:6,x2:330,y1:i*37,y2:i*37,stroke:'#e6ebef'}))
   dots.append(svg('path',{d:'M5 '+cy+'H331 M'+cx+' 5V181',stroke:'#677788','stroke-dasharray':'3 3',fill:'none'}))
   const stacks=new Map()
   coords.forEach(([a,b],i)=>{
     const id=a.toFixed(3)+','+b.toFixed(3),list=stacks.get(id)||[]
     list.push(i);stacks.set(id,list)
   })
   for(const group of stacks.values()){
     const [a,b]=coords[group[0]],t=trait<0?0:group.reduce((s,i)=>s+values[i][trait],0)/group.length/100
     const color=trait<0?'#233751':'rgb('+[Math.round(41+190*t),Math.round(101-27*t),Math.round(195-142*t)].join(',')+')'
     dots.append(svg('circle',{cx:a,cy:b,r:Math.min(9,(rows.length>120?3:4.5)+Math.log2(group.length)),fill:color,opacity:'.84',stroke:'#fff','stroke-width':'.75',class:'pcaPoint','data-count':group.length}))
   }
   if(trait>=0){
     const a=ax.weight[trait],b=ay?.weight[trait]||0
     const len=Math.hypot(a,b),factor=Math.min(89,len?140/len:0,(a>=0?323-cx:cx-13)/Math.abs(a||1e-12),(b>=0?cy-12:174-cy)/Math.abs(b||1e-12))
     if(len*factor>4){
       const px=cx+a*factor,py=cy-b*factor,angle=Math.atan2(-b,a)
       dots.append(svg('line',{x1:cx,y1:cy,x2:px,y2:py,stroke:'#c43b17','stroke-width':2.4}))
       dots.append(svg('path',{d:'M0 0L-9 -4L-9 4Z',fill:'#c43b17',transform:'translate('+px+' '+py+') rotate('+(angle*180/Math.PI)+')'}))
     }
   }
   ring=svg('circle',{r:11,fill:'none',stroke:'#13191f','stroke-width':'2.3',class:'pcaRing'})
   dots.append(ring)
   let finger=null,moved=false,initial
   function nearest(e,cycle=false){
     if(!dots.isConnected)return
     const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(dots.getScreenCTM().inverse())
     let dist=Infinity,ids=[]
     coords.forEach(([a,b],i)=>{
       const r=Math.hypot(p.x-a,p.y-b)
       if(r<dist-.001){dist=r;ids=[i]}else if(Math.abs(dist-r)<.001)ids.push(i)
     })
     if(!ids.length)return
     if(!cycle&&ids.includes(ix))return
     pick(ids[(ids.indexOf(ix)+1)%ids.length])
   }
   dots.onpointerdown=e=>{
     if(finger!==null||!e.isPrimary||e.button!==0)return
     finger=e.pointerId;initial=[e.clientX,e.clientY];moved=false
     try{dots.setPointerCapture(e.pointerId)}catch{}
     nearest(e,true)
   }
   dots.onpointermove=e=>{
     if(e.pointerId!==finger)return
     if(!moved&&Math.hypot(e.clientX-initial[0],e.clientY-initial[1])<3)return
     moved=true;nearest(e)
   }
   dots.onpointerup=e=>{
     if(e.pointerId!==finger)return
     if(moved)nearest(e)
     finger=null
   }
   dots.onpointercancel=dots.onlostpointercapture=e=>{if(e.pointerId===finger)finger=null}
   dots.onclick=e=>{if(!e.detail&&e.clientX)nearest(e,true)}
   weights.replaceChildren();quick.replaceChildren()
   const head=html('div','pcaLabels')
   head.append(html('span','','Trait'),html('span','','PC '+(x+1)+' →'))
   if(ay)head.append(html('span','','PC '+(y+1)+' ↑'))
   else head.append(html('span','',''))
   weights.append(head)
   names.forEach((name,i)=>{
     const toggle=()=>{trait=trait===i?-1:i;state.trait=trait;draw()}
     const chip=button('pcaChip','',toggle)
     const dx=ax.weight[i],dy=ay?.weight[i]||0
     const angle=Math.atan2(-dy,dx)*180/Math.PI
     const icon=svg('svg',{viewBox:'0 0 18 18','aria-hidden':'true'})
     if(Math.hypot(dx,dy)<.05)icon.append(svg('circle',{cx:9,cy:9,r:2,fill:'#74828b'}))
     else icon.append(svg('path',{d:'M2 9H16M11 4L16 9L11 14',stroke:'#243f58','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none',transform:'rotate('+angle+' 9 9)'}))
     chip.setAttribute('aria-pressed',String(trait===i))
     chip.append(icon,html('span','',name));quick.append(chip)
     const row=button('pcaTrait','',toggle)
     row.setAttribute('aria-pressed',String(trait===i))
     row.append(html('b','',name))
     for(const axis of [ax,ay]){
       if(!axis){row.append(html('span','','—'));continue}
       const weight=axis.weight[i],line=html('span','pcaValue'),bar=html('i','pcaBar')
       const mark=html('i','')
       mark.style.width=(50*Math.abs(weight))+'%'
       mark.style[weight>=0?'left':'right']='50%'
       mark.style.background=weight<0?'#3764b7':'#c94c25'
       bar.append(mark);line.append(bar,html('span','',side(weight)));row.append(line)
     }
     weights.append(row)
   })
   highlight()
 }
 draw();return wrap
}
