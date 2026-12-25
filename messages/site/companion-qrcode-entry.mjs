import QRCode from 'qrcode'

// Generated locally. The companion private key never leaves this browser.
export function companionQR(canvas,value){
 return QRCode.toCanvas(canvas,value,{errorCorrectionLevel:'M',margin:2,width:360,color:{dark:'#000000',light:'#ffffff'}})
}
