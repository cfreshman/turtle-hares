// Incompressible flow on a staggered grid. See GPU Gems, ch. 38 (Harris).
// Project face velocities by relaxed pressure iteration, then carry two
// pigments with the corrected flow. All distances below are in grid cells.
export function fluid(w,h){
 const field=()=>new Float32Array(w*h)
 const u=field(),v=field(),a=field(),b=field(),pressure=field()
 const vx=field(),vy=field(),aa=field(),bb=field(),curl=field(),front=field(),next=field()
 const max=(w-1)*(h-1)
 function sample(f,x,y){
   x=Math.max(0,Math.min(w-1.001,x));y=Math.max(0,Math.min(h-1.001,y))
   const ix=x|0,iy=y|0,i=iy*w+ix
   x-=ix;y-=iy
   return (1-y)*((1-x)*f[i]+x*f[i+1])+y*((1-x)*f[i+w]+x*f[i+w+1])
 }
 function splat(cx,cy,r,dx,dy,tint,spin){
   for(let y=Math.max(1,Math.floor(cy-r*3));y<=Math.min(h-2,cy+r*3);y++)
     for(let x=Math.max(1,Math.floor(cx-r*3));x<=Math.min(w-2,cx+r*3);x++){
       const i=x+y*w,rx=(x-cx)/r,ry=(y-cy)/r
       const q=Math.exp(-.8*(rx*rx+ry*ry))
       u[i]+=q*(dx-spin*ry);v[i]+=q*(dy+spin*rx)
       a[i]+=q*(1-tint);b[i]+=q*tint
     }
 }
 function divergence(){
   let sum=0
   for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){
     const d=u[i+1]-u[i]+v[i+w]-v[i]
     sum+=d*d
   }
   return Math.sqrt(sum/max)
 }
 function project(){
   for(let y=1;y<h-1;y++)u[y*w+1]=u[y*w+w-1]=0
   for(let x=1;x<w-1;x++)v[w+x]=v[(h-1)*w+x]=0
   pressure.fill(0)
   // Each pressure increment is applied immediately to its four open faces.
   for(let pass=0;pass<14;pass++){
     for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){
       const l=+(x>1),r=+(x<w-2),t=+(y>1),d=+(y<h-2)
       const p=-1.78*(u[i+1]-u[i]+v[i+w]-v[i])/(l+r+t+d)
       pressure[i]+=p
       u[i]-=p*l;u[i+1]+=p*r;v[i]-=p*t;v[i+w]+=p*d
     }
   }
 }
 function advance(dt){
   // Semi-Lagrangian advection at the distinct u and v face centers.
   for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){
     const crossV=.25*(v[i-1]+v[i]+v[i+w-1]+v[i+w])
     const crossU=.25*(u[i-w]+u[i]+u[i-w+1]+u[i+1])
     vx[i]=sample(u,x-dt*u[i],y-dt*crossV)
     vy[i]=sample(v,x-dt*crossU,y-dt*v[i])
   }
   for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++)
     curl[i]=.5*(vy[i+1]-vy[i-1]-vx[i+w]+vx[i-w])
   // Vorticity confinement restores swirls lost to interpolation.
   for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){
     const dx=Math.abs(curl[i+1])-Math.abs(curl[i-1]),dy=Math.abs(curl[i+w])-Math.abs(curl[i-w])
     const k=.23*dt*curl[i]/Math.sqrt(dx*dx+dy*dy+.00001)
     u[i]=(vx[i]+k*dy)*.985;v[i]=(vy[i]-k*dx)*.985
   }
   project()
   for(let y=1;y<h-1;y++)for(let x=1,i=y*w+1;x<w-1;x++,i++){
     const sx=x-dt*(u[i]+u[i+1])*.5,sy=y-dt*(v[i]+v[i+w])*.5
     next[i]=sample(front,Math.max(1,Math.min(w-2,sx)),Math.max(1,Math.min(h-2,sy)))
     aa[i]=sample(a,sx,sy)*.991;bb[i]=sample(b,sx,sy)*.991
   }
   a.set(aa);b.set(bb);front.set(next)
 }
 return {u,v,a,b,front,splat,advance,project,divergence,pressure}
}

// The simulation also runs without a GPU. WebGL shades the pigment gradients
// at display resolution while a 2D fallback displays the same moving fields.
function renderer(canvas,w,h){
 const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:false,antialias:false,depth:false})
 if(!gl){
   canvas.width=w;canvas.height=h
   const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(w,h)
   return {draw(data){
     pixels.data.set(data)
     ctx.putImageData(pixels,0,0)
   },dispose(){ctx.clearRect(0,0,w,h)}}
 }
 const program=gl.createProgram()
 function shader(kind,body){
   const s=gl.createShader(kind)
   gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+body)
   gl.compileShader(s)
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
   gl.attachShader(program,s);gl.deleteShader(s)
 }
 shader(gl.VERTEX_SHADER,`out vec2 uv;
 void main(){
   vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
   uv=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);
 }`)
 shader(gl.FRAGMENT_SHADER,`uniform sampler2D ink;

 in vec2 uv;
 out vec4 result;
 void main(){
   // Overlapping bilinear samples approximate a smooth reconstruction filter.
   vec2 stepUV=1.0/vec2(textureSize(ink,0));
   vec2 p=clamp(uv,2.5*stepUV,1.0-2.5*stepUV);
   vec3 s=texture(ink,p).rgb*4.;
   s+=texture(ink,p+stepUV*vec2(.75,.75)).rgb;
   s+=texture(ink,p+stepUV*vec2(-.75,.75)).rgb;
   s+=texture(ink,p+stepUV*vec2(.75,-.75)).rgb;
   s+=texture(ink,p-stepUV*.75).rgb;
   s*=.125;
   result=vec4(s,1.);
 }`)
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 const tex=gl.createTexture()
 gl.bindTexture(gl.TEXTURE_2D,tex)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,dir,gl.CLAMP_TO_EDGE)
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)

 gl.viewport(0,0,canvas.width,canvas.height)
 return {draw(data){
   gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data)

   gl.drawArrays(gl.TRIANGLES,0,3)
 },dispose(){
   gl.clear(gl.COLOR_BUFFER_BIT);gl.deleteTexture(tex);gl.useProgram(null);gl.deleteProgram(program)
 }}
}

export function ripple(canvas,origin,settled){
 const box=canvas.getBoundingClientRect()
 if(!box.width||!box.height)return
 const scale=194/Math.max(box.width,box.height)
 const w=Math.ceil(box.width*scale),h=Math.ceil(box.height*scale)
 const resolution=Math.min(window.devicePixelRatio||1,3)
 canvas.width=Math.ceil(box.width*resolution);canvas.height=Math.ceil(box.height*resolution)
 const flow=fluid(w,h),pixels=new Uint8ClampedArray(4*w*h)
 const render=renderer(canvas,w,h),distance=new Float32Array(w*h)
 const bytes=new Uint8Array(pixels.buffer)
 const cx=(origin.left+origin.width*.5-box.left)*scale
 const cy=(origin.top+origin.height*.5-box.top)*scale
 const phase=Math.random()*6.28,side=Math.random()<.5?1:-1
 // Advect the ink front from the tapped control with the projected flow.
 const reach=Math.hypot(Math.max(cx,w-cx),Math.max(cy,h-cy))
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=x+y*w,X=x/w,Y=y/h
   const field=Math.sin(X*5.1+Y*4.6+phase)+.65*Math.cos(X*7.5-Y*7.1-phase)
   distance[i]=Math.hypot(x-cx,y-cy)/reach
   flow.front[i]=distance[i]
   flow.a[i]=.08*field
   flow.b[i]=0
   flow.u[i]=side*2.8*Math.sin(Y*10+phase)
   flow.v[i]=2.1*Math.cos(X*7+phase)
 }
 let frame,steps=0,done=false
 function stop(){
   if(done)return
   done=true;cancelAnimationFrame(frame);render.dispose();canvas.hidden=true
 }
 function step(){
   if(steps<13){
     const t=steps/13
     for(const sign of [-1,1]){
       const r=w*(.085+.09*t)
       const x=cx+((.46+.27*sign)*w-cx)*t+side*Math.sin(6*t)*w*.09
       flow.splat(x,cy-h*.74*t,r,sign*4-2,-7+Math.sin(phase+t*7),sign>0 ? .8 : .14,sign*5.8)
     }
   }
   flow.advance(.31+.76*Math.exp(-steps*.041))
   steps++
 }
 const start=performance.now()
 function draw(now){
   if(done)return
   const t=Math.max(0,(now-start)/1000)
   const progress=Math.min(1,t/.60)
   const goal=Math.floor(24*(1-Math.exp(-4.2*t))+13*t)
   for(let n=0;steps<goal&&n<2;n++)step()
   const front=1.24*(1-Math.pow(1-progress,1.34))
   const turbulence=Math.min(1,t*14)
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
     const i=y*w+x
     const j=Math.max(1,Math.min(h-2,y))*w+Math.max(1,Math.min(w-2,x))
     const jet=Math.tanh(flow.a[j]-.75*flow.b[j])
     const arrival=distance[i]+Math.min(1,distance[i]*6)*turbulence*(.79*(flow.front[j]-distance[i])-.135*jet)
     const coverage=Math.max(0,Math.min(1,(front-arrival+.048)/.102))
     const gold=1-coverage*coverage*(3-2*coverage)
     pixels[i*4]=255*gold;pixels[i*4+1]=194*gold;pixels[i*4+2]=28*gold;pixels[i*4+3]=255
   }
   render.draw(bytes)
   canvas.dataset.step=String(steps)
   if(progress===1){canvas.dataset.settled='true';settled?.();return}
   frame=requestAnimationFrame(draw)
 }
 delete canvas.dataset.settled
 draw(start)
 return stop
}
