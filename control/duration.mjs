const factors=Object.freeze({weeks:604800000n,days:86400000n,hours:3600000n,minutes:60000n,seconds:1000n,milliseconds:1n});
const max=BigInt(Number.MAX_SAFE_INTEGER);
// Convert the input's exact decimal representation into a common-scale
// integer. Avoid precision loss from summing floating-point products.
function decimal(value,factor=1n){
 if(typeof value!=='number'||!Number.isFinite(value))throw Error('Duration values must be finite numbers.');
 const [coefficient,exp='0']=value.toString().split('e');
 const places=(coefficient.split('.')[1]||'').length-Number(exp);
 const digits=BigInt(coefficient.replace('.',''));
 return places<0?{integer:digits*factor*10n**BigInt(-places),places:0}:{integer:digits*factor,places};
}
function sum(terms){
 const places=Math.max(0,...terms.map(t=>t.places));
 const numerator=terms.reduce((acc,t)=>acc+t.integer*10n**BigInt(places-t.places),0n);
 const scale=10n**BigInt(places);
 if(numerator%scale!==0n)throw Error('Duration must resolve to whole milliseconds.');
 const value=numerator/scale;
 if(value>max||value< -max)throw Error('Duration exceeds the exact integer millisecond range.');
 return value;
}
function unitFactor(unit){
 if(unit==='milliseconds')return 1n;
 if(unit==='seconds')return 1000n;
 throw Error('Unit must be milliseconds or seconds.');
}
export function duration(input={}){
 const {total,startTimestamp,endTimestamp,unit='milliseconds'}=input;
 const f=unitFactor(unit);
 const componentNames=Object.keys(factors).filter(key=>input[key]!==undefined);
 const hasTotal=total!==undefined,hasRange=startTimestamp!==undefined||endTimestamp!==undefined;
 if(Number(hasTotal)+Number(hasRange)+Number(componentNames.length>0)>1)throw Error('Use duration components, a total, or start/end timestamps; not a combination.');
 let milliseconds=0n;
 if(hasTotal)milliseconds=sum([decimal(total,f)]);
 else if(hasRange){
   if(startTimestamp===undefined||endTimestamp===undefined)throw Error('Provide both startTimestamp and endTimestamp.');
   milliseconds=sum([{integer:sum([decimal(endTimestamp,f)]),places:0},{integer:-sum([decimal(startTimestamp,f)]),places:0}]);
 }else milliseconds=sum(componentNames.map(key=>decimal(input[key],factors[key])));
 const sign=milliseconds<0n?-1:milliseconds>0n?1:0,absolute=milliseconds<0n?-milliseconds:milliseconds;
 let remaining=absolute;
 const breakdown={sign},labels=[];
 for(const [key,factor] of Object.entries(factors)){
   const n=remaining/factor;remaining%=factor;
   breakdown[key]=Number(n);
   if(n)labels.push(n+' '+(n===1n?key.slice(0,-1):key));
 }
 const totalSecondsExact=(sign<0?'-':'')+String(absolute/1000n)+(absolute%1000n?'.'+String(absolute%1000n).padStart(3,'0').replace(/0+$/,''):'');
 return {totalMilliseconds:Number(milliseconds),totalSeconds:Number(milliseconds)/1000,totalSecondsExact,breakdown,readable:(sign<0?'-':'')+(labels.join(' ')||'0 milliseconds')};
}
