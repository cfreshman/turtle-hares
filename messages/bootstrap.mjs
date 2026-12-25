import {loadDesk,loadPushKeys} from './credentials.mjs';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
const desk=await loadDesk(join(process.env.LOCALAPPDATA,'OrbitLocal'),true);
const vapid=await loadPushKeys(join(process.env.LOCALAPPDATA,'OrbitLocal'),true);
writeFileSync(new URL('./desktop.json',import.meta.url),JSON.stringify({pk:desk.pk,hash:desk.hash,vapid:vapid.publicKey})+'\n');
console.log('Windows identity ready. Only the public key and token digest are included in desktop.json.');
