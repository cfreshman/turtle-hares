import {DatabaseSync} from 'node:sqlite'
import {setTimeout as delay} from 'node:timers/promises'

function processIsAlive(pid){
  try{
    process.kill(pid,0)
    return true
  }catch(error){
    if(error.code==='ESRCH')return false
    if(error.code==='EPERM')return true
    throw error
  }
}

export async function withVoiceLayerTurn({path,active,signal},run){
  signal?.throwIfAborted()
  const db=new DatabaseSync(path)
  let ticket
  try{
    db.exec(`PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS voice_turns (
        ticket INTEGER PRIMARY KEY AUTOINCREMENT,
        pid INTEGER NOT NULL
      )`)
    ticket=db.prepare('INSERT INTO voice_turns(pid) VALUES(?)').run(process.pid).lastInsertRowid
    const first=db.prepare('SELECT ticket,pid FROM voice_turns ORDER BY ticket LIMIT 1')
    const remove=db.prepare('DELETE FROM voice_turns WHERE ticket=?')
    for(;;){
      signal?.throwIfAborted()
      if(!await active())throw Error('The paired request closed while waiting for voice layering.')
      signal?.throwIfAborted()
      const head=first.get()
      if(head.ticket===ticket)return await run()
      if(!processIsAlive(head.pid))remove.run(head.ticket)
      else await delay(2000,undefined,{signal})
    }
  }finally{
    try{
      if(ticket!==undefined)db.prepare('DELETE FROM voice_turns WHERE ticket=?').run(ticket)
    }finally{db.close()}
  }
}
