const {Resvg}=require('../work/pwa-build/node_modules/@resvg/resvg-js');
const {readFileSync,writeFileSync,copyFileSync,readdirSync}=require('node:fs');
const icon=readFileSync('../public/icon.svg','utf8');
for(const size of [40,180,192,512]){
 const k=Math.max(1,Math.round(size/42));
 const doc=icon.replace('<svg ','<svg x="'+(size/2-16*k)+'" y="'+(size/2-13*k)+'" width="'+32*k+'" height="'+26*k+'" ');
 const wrapped='<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'"><rect width="100%" height="100%" fill="white"/>'+doc+'</svg>';
 const img=new Resvg(wrapped).render(),pixels=img.pixels,values=new Set();
 for(let i=0;i<pixels.length;i+=4){
   if(pixels[i]!==pixels[i+1]||pixels[i]!==pixels[i+2]||pixels[i+3]!==255)throw Error('Unexpected color.');
   values.add(pixels[i]);
 }
 if(values.size!==2||!values.has(0)||!values.has(255))throw Error('Unexpected intermediate pixels.');
 console.log(size+'px · only black and white');
 writeFileSync('site/public/icon-'+size+'.png',img.asPng());
}
const names=['bell','bell-slash','gear','arrow-bend-up-left','arrow-up','paper-plane-tilt','x','copy','share','plus-square','check','checks','lock-simple','caret-down','dots-three','wifi-slash','chat-circle-text','device-mobile'];
names.push('image-square','microphone','stop','qr-code','record','arrow-down','magnifying-glass','caret-up','push-pin','bookmark-simple');
names.push('arrows-clockwise','plus','arrow-right','pencil-simple','desktop','user-circle','link','tree-structure','funnel','arrow-left','hand','hourglass')
names.push('cube','files','file-html','download-simple','chart-polar','play','pause','users-three','caret-left','caret-right','sun','planet','lightning','butterfly','waveform','shooting-star','sparkle','subtitles','arrows-out','table','swap','arrow-up-right','circle-dashed','check-circle','stack','pulse','flask','target')
const icons=names.map(n=>readFileSync('../work/pwa-build/node_modules/@phosphor-icons/core/assets/regular/'+n+'.svg','utf8').replace(/<svg /,'<symbol id="'+n+'" ').replace('</svg>','</symbol>')).join('\n');
writeFileSync('site/public/icons.svg','<svg xmlns="http://www.w3.org/2000/svg">'+icons+'</svg>');
for(const name of readdirSync('public'))copyFileSync('public/'+name,'site/public/'+name);
copyFileSync('desktop.json','site/worker/desktop.json');

for(const file of ['format','paint'])copyFileSync('../voice-notes/'+file+'.mjs','site/public/voice-'+file+'.mjs');
