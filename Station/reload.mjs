// Explicit Station-only reload; no receiver or model operation.
import {randomUUID} from 'node:crypto';
import {writeFile,rename,unlink,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
export async function stationReload(directory=fileURLToPath(new URL('../work/station-experimental/',import.meta.url))){
 if(!(await stat(directory)).isDirectory())throw Error('Station preview is not installed.');
 const generation=randomUUID(),path=join(directory,'reload-generation.json'),temp=path+'.'+generation+'.tmp';
 try{await writeFile(temp,JSON.stringify({generation})+'\n',{flag:'wx'});await rename(temp,path)}finally{await unlink(temp).catch(()=>{})}
 return generation;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log('Station reload requested: '+await stationReload());
