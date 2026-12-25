import {machine as thMachineConfig} from '../../config/machines.mjs'
import {loadDesk} from '../../messages/credentials.mjs'
import {link} from '../../messages/link.mjs'
import {boardKey} from '../../messages/public/board-data.mjs'
import {readTable} from '../../messages/site/public/table-wire.mjs'

// Existing authenticated desktop read of the encrypted Table. The browser
// receives just the active Main snapshot, never the board secret or other tables.
export async function readStationMain(local,{deskRead=loadDesk,connect=link,keyFor=boardKey,tableRead=readTable}={}){
 const desk=await deskRead(local)
 if(!desk)throw Error('Main table unavailable')
 const post=connect(thMachineConfig.hubOrigin)
 const main=await tableRead(await keyFor(desk.token),(name,args)=>{
  if(name!=='board-table-read')throw Error('Unexpected Table operation')
  return post(name,args,desk.token,AbortSignal.timeout(8000))
 },'table')
 if(main.id!=='table')throw Error('Unexpected Table')
 return {id:'table',metadata:main.metadata,items:main.items.filter(n=>n.table==='table'&&!n.archived),tables:[]}
}
