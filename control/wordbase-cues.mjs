import {machine as thMachineConfig} from "../config/machines.mjs"
import {execFileSync} from 'node:child_process'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const dir=(thMachineConfig.windowsDevDirectorySlash+"/101GB-operations/1gb/wordbase/")
const archive=dir+'wn3.1.dict.tar.gz'
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),'3f7d8be8ef6ecc7167d39b10d66954ec734280b5bdcd57f7d9eafe429d11c22a')
const read=f=>execFileSync('tar.exe',['-xOf',archive,'dict/'+f],{encoding:'utf8',windowsHide:true,maxBuffer:55000000}).split(/\r?\n/)
const words=new Set(JSON.parse(readFileSync(dir+'inventory.json')).batches.flat()),cues=Object.create(null)
for(const pos of ['noun','verb','adj','adv']){
 const gloss=new Map()
 for(const line of read('data.'+pos)){
   if(!/^\d{8} /.test(line))continue
   const [meta,value]=line.split(' | ')
   if(!value)continue
   const fields=meta.split(' '),terms=[]
   for(let i=0;i<parseInt(fields[3],16);i++)terms.push(fields[4+2*i].replace(/\(.+\)$/,''))
   gloss.set(fields[0],{terms,value:value.split('; "')[0].trim().slice(0,150)})
 }
 for(const line of read('index.'+pos)){
   if(!line||line.startsWith(' '))continue
   const f=line.trim().split(/\s+/),w=f[0];if(!words.has(w))continue
   for(const offset of f.slice(-Number(f[2]))){
     const e=gloss.get(offset)
     if(!e||!e.terms.includes(w))continue
     ;(cues[w]??=[]).push(pos+': '+e.value)
   }
 }
}
console.log('Ordered',Object.keys(cues).length,cues.queen.slice(0,3))
writeFileSync(dir+'wordnet-ordered-v1.json',JSON.stringify(cues))
