// Only the isolated rendering worker interprets the artwork program.
// It has no DOM; its HTTP response prohibits external connections.
self.onmessage=async e=>{
 try{
  const {source,seed}=e.data;if(typeof source!=='string'||!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw Error('Invalid artwork');
  const W=1600,H=900,canvas=new OffscreenCanvas(W,H),ctx=canvas.getContext('2d');
  ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);
  let state=seed>>>0;
  const random=()=>{state=(state+0x6D2B79F5)>>>0;let z=state;z=Math.imul(z^(z>>>15),z|1);z^=z+Math.imul(z^(z>>>7),z|61);return ((z^(z>>>14))>>>0)/4294967296};
  const run=new Function('ctx','W','H','random',source+'\n;if(typeof draw!=="function")throw Error("draw missing");draw(ctx,W,H,random);');
  run(ctx,W,H,random);
  const blob=await canvas.convertToBlob({type:'image/png'});
  self.postMessage({ok:true,blob,seed});
 }catch{self.postMessage({ok:false})}
};
