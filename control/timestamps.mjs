const DATE_LIMIT=8.64e15;
const fields=['year','month','day','hour','minute','second','millisecond'];
const unitDefault='milliseconds';
function formatter(timezone){
  const tz=timezone??Intl.DateTimeFormat().resolvedOptions().timeZone;
  if(typeof tz!=='string'||!tz.trim())throw Error('Provide an IANA timezone such as America/New_York, or a supported UTC offset.');
  try{return new Intl.DateTimeFormat('en-US',{calendar:'gregory',numberingSystem:'latn',timeZone:tz,era:'short',weekday:'long',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3,hourCycle:'h23',timeZoneName:'longOffset'})}
  catch{throw Error('Unknown or unsupported timezone: '+tz)}
}
function offsetSeconds(value){
  const match=/^GMT(?:([+-])(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if(!match)throw Error('Cannot determine timezone offset.');
  return match[1]?(match[1]==='-'?-1:1)*(Number(match[2])*3600+Number(match[3])*60+Number(match[4]||0)):0;
}
function parts(format,ms){
  const p=Object.fromEntries(format.formatToParts(new Date(ms)).map(({type,value})=>[type,value]));
  return {year:p.era==='BC'?1-Number(p.year):Number(p.year),month:Number(p.month),day:Number(p.day),hour:Number(p.hour),minute:Number(p.minute),second:Number(p.second),millisecond:Number(p.fractionalSecond),weekday:p.weekday,offsetSeconds:offsetSeconds(p.timeZoneName)};
}
function civilMs(civil){
  if(!fields.every(k=>Number.isSafeInteger(civil[k])))throw Error('Date and time components must be integers.');
  const d=new Date(0);
  d.setUTCFullYear(civil.year,civil.month-1,civil.day);
  d.setUTCHours(civil.hour,civil.minute,civil.second,civil.millisecond);
  const actual=[d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds(),d.getUTCMilliseconds()];
  if(!Number.isFinite(d.getTime())||fields.some((k,i)=>actual[i]!==civil[k]))throw Error('Invalid calendar date or time (leap seconds are not Unix timestamps).');
  return d.getTime();
}
function validMs(ms){if(!Number.isSafeInteger(ms)||Math.abs(ms)>DATE_LIMIT)throw Error('Timestamp is outside JavaScript Date range or not representable at millisecond precision.');return ms}
function validUnit(unit){if(unit!=='milliseconds'&&unit!=='seconds')throw Error('Unit must be milliseconds or seconds.');return unit}
function describe(ms,format,unit){
  validMs(ms);validUnit(unit);
  const p=parts(format,ms),offset=p.offsetSeconds;
  const sign=offset<0?'-':'+',abs=Math.abs(offset),pad=n=>String(n).padStart(2,'0');
  const utcOffset=sign+pad(Math.floor(abs/3600))+':'+pad(Math.floor(abs%3600/60))+(abs%60?':'+pad(abs%60):'');
  const localYear=p.year>=0&&p.year<=9999?String(p.year).padStart(4,'0'):(p.year<0?'-':'+')+String(Math.abs(p.year)).padStart(6,'0');
  const localISO=localYear+'-'+pad(p.month)+'-'+pad(p.day)+'T'+pad(p.hour)+':'+pad(p.minute)+':'+pad(p.second)+'.'+String(p.millisecond).padStart(3,'0')+utcOffset;
  return {timestamp:unit==='seconds'?ms/1000:ms,unit,timestampMs:ms,timestampSeconds:ms/1000,timezone:format.resolvedOptions().timeZone,...p,utcOffset,localISO,utcISO:new Date(ms).toISOString()};
}
export function timestampToDate({timestamp,unit=unitDefault,timezone}={}){
  validUnit(unit);
  let ms=Date.now();
  if(timestamp!==undefined){
    if(typeof timestamp!=='number'||!Number.isFinite(timestamp))throw Error('Timestamp must be a finite number.');
    const scaled=unit==='seconds'?timestamp*1000:timestamp;
    // Permit a fractional second only when it denotes a whole millisecond,
    // tolerating ordinary binary arithmetic roundoff for division by 1000.
    ms=Math.round(scaled);
    if(unit==='milliseconds'?ms!==scaled:ms/1000!==timestamp)throw Error('Timestamp must have whole-millisecond precision.');
  }
  return describe(validMs(ms),formatter(timezone),unit);
}
export function dateToTimestamp({year,month,day,hour=0,minute=0,second=0,millisecond=0,timezone,unit=unitDefault,disambiguation='reject'}){
  validUnit(unit);
  if(!['reject','earlier','later'].includes(disambiguation))throw Error('Disambiguation must be reject, earlier or later.');
  const civil={year,month,day,hour,minute,second,millisecond};
  const wall=civilMs(civil),format=formatter(timezone);
  // Probe offsets on both sides of adjacent timezone transitions, including
  // non-hour and historic second offsets. Then verify each instant by exact
  // round trip through the timezone; no Date local-time normalization.
  const offsets=new Set();
  for(let h=-48;h<=48;h++){
    const probe=wall+h*3600000;
    if(Math.abs(probe)<=DATE_LIMIT)offsets.add(parts(format,probe).offsetSeconds);
  }
  const matches=[...offsets].map(offset=>wall-offset*1000).filter(ms=>Math.abs(ms)<=DATE_LIMIT&&fields.every(k=>parts(format,ms)[k]===civil[k])).sort((a,b)=>a-b);
  if(!matches.length)throw Error('This local date/time does not exist in '+format.resolvedOptions().timeZone+' (timezone offset transition or timestamp range).');
  if(matches.length>1&&disambiguation==='reject')throw Error('This local date/time is ambiguous in '+format.resolvedOptions().timeZone+'; set disambiguation to earlier or later.');
  const ms=disambiguation==='later'?matches.at(-1):matches[0];
  return {...describe(ms,format,unit),ambiguous:matches.length>1};
}
