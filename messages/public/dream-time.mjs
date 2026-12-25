// The lifetime starts when the finished idea is first sent by the PC.
export const dreamMinutes=Object.freeze({min:1,standard:60,max:120})
export function validLifetime(n){
 return Number.isInteger(n)&&n>=dreamMinutes.min&&n<=dreamMinutes.max
}
export function dreamExpiry(at,minutes=dreamMinutes.standard){
 if(!Number.isSafeInteger(at)||at<0||!validLifetime(minutes))throw Error('Invalid Dream lifetime.')
 return at+minutes*60000
}

// New deliveries may arrive from a PC on the previous release. Old archives
// without a trustworthy creation time are always history, even after a reload.
export function dreamTiming(item,now=Date.now(),stored=false){
 const stamp=item.observedAt??(!stored&&!item.receipt?item.at??now:undefined)
 if(!Number.isSafeInteger(stamp)||stamp<=0||stamp>now+60000)return {observedAt:0,expiresAt:0}
 const expiry=item.expiresAt===undefined&&!stored?dreamExpiry(stamp):item.expiresAt
 if(!Number.isSafeInteger(expiry)||expiry<=stamp||expiry>dreamExpiry(stamp,dreamMinutes.max))
   return {observedAt:stamp,expiresAt:0}
 return {observedAt:stamp,expiresAt:expiry}
}
