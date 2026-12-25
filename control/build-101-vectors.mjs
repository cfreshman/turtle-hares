import {machine as thMachineConfig} from "../config/machines.mjs"
// One-time offline conversion of the public GloVe wiki + Gigaword 100d archive.
import {readFileSync,writeFileSync,createReadStream} from 'node:fs'
import {createHash} from 'node:crypto'
import {createInterface} from 'node:readline'
import {createGunzip} from 'node:zlib'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const folder=join((process.env.TURTLE_LIBRARY_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB"))+'-operations','semantics')
const archive=join(folder,'glove-wiki-gigaword-100.gz')
const hash=b=>createHash('sha256').update(b).digest('hex')
assert.equal(hash(readFileSync(archive)),'4934d4708bf3d65f28fc984dbbfa18af9cbd2505d166a7258a1a957808559b43')
const input=createInterface({input:createReadStream(archive).pipe(createGunzip()),crlfDelay:Infinity})
const terms=[],values=new Float32Array(400000*100)
let count=0
for await(const line of input){
 if(!count++){assert.equal(line.trim(),'400000 100');continue}
 const [word,...numbers]=line.trim().split(' ')
 assert(numbers.length===100)
 const base=terms.length*100
 let norm=0
 for(let i=0;i<100;i++){const n=Number(numbers[i]);values[base+i]=n;norm+=n*n}
 norm=Math.sqrt(norm);assert(norm>0&&Number.isFinite(norm))
 for(let i=0;i<100;i++)values[base+i]/=norm
 terms.push(word)
}
assert.equal(terms.length,400000)
const vectors=Buffer.from(values.buffer),words=JSON.stringify(terms)
writeFileSync(join(folder,'glove.100.f32'),vectors)
writeFileSync(join(folder,'words.json'),words)
writeFileSync(join(folder,'source.json'),JSON.stringify({name:'GloVe 6B Wikipedia 2014 and Gigaword 5, 100 dimensions',authors:'Pennington, Socher and Manning',source:'https://github.com/RaRe-Technologies/gensim-data/releases/download/glove-wiki-gigaword-100/glove-wiki-gigaword-100.gz',license:'https://opendatacommons.org/licenses/pddl/',downloadSHA256:hash(readFileSync(archive)),words:hash(words),vectors:hash(vectors)},null,2))
console.log(terms.length,values.byteLength,hash(vectors))
