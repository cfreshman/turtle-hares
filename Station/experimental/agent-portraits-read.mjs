import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {loadDesk} from '../../messages/credentials.mjs';
import {channel} from '../../messages/public/keys.mjs';
const local=join(process.env.LOCALAPPDATA||'','OrbitLocal');
let channelCache=null,portraits=new Map();
const hash=b=>createHash('sha256').update(b).digest('hex');
/** Read existing, current paired agent portrait rows only; never invoke
    profile.snapshot/edit or return identity/alias/pending job data. */
export async function activePortraits(actors){
 const output=new Map();if(!actors.length)return output;
 let db;
 try{
  db=new DatabaseSync(join(local,'phone-messages.sqlite'),{readOnly:true});
  const p=db.prepare('SELECT code,pk FROM pairing WHERE id=1').get();
  if(typeof p?.code!=='string'||typeof p?.pk!=='string')return output;
  if(channelCache?.code!==p.code||channelCache?.pk!==p.pk){const desk=await loadDesk(local);if(!desk)return output;channelCache={code:p.code,pk:p.pk,reader:await channel(desk,p.pk,'pc',p.code)};portraits.clear()}
  const lookup=db.prepare('SELECT data FROM agent_styles WHERE device=? AND actor=?');
  for(const actor of actors){
   if(typeof actor!=='string'||actor.length>180)continue;
   try{
    const row=lookup.get(p.code,actor);if(!row||typeof row.data!=='string')continue;
    const h=hash(row.data),cached=portraits.get(actor);if(cached?.recordHash===h){if(cached.image)output.set(actor,cached.image);continue}
    const packet=JSON.parse(row.data);if(packet.device!==p.code||packet.from!=='pc')continue;
    const decoded=await channelCache.reader.open(packet);if(decoded.kind!=='profile'||decoded.actor!==actor)continue;
    const style=decoded.style??{};let image=null;
    if(typeof style.image==='string'&&style.image.length<17000&&/^[a-f0-9]{64}$/.test(style.hash??'')){
      const bytes=Buffer.from(style.image,'base64');
      if(bytes.length<=11900&&bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217&&hash(bytes)===style.hash)image='data:image/jpeg;base64,'+style.image;
    }
    portraits.set(actor,{recordHash:h,image});if(image)output.set(actor,image);
   }catch{}
  }
 }catch{}finally{db?.close()}
 return output;
}
