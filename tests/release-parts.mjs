import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {phoneChanged,receiverVersion,releaseGit,needsPhoneRelease} from '../messages/release-parts.mjs'
const receiver=['public/turtle-hares-worker.mjs','public/receiver.json','public/connector.sha256']
assert(!phoneChanged(receiver))
assert(!phoneChanged(['worker/stations.js','db/schema.ts']))
assert(!phoneChanged([]))
for(const file of ['shell.html','public/finish.css','public/new-client.mjs','worker/push-entry.js','deployment.mjs']){
 assert(phoneChanged([file]));assert(phoneChanged([...receiver,file]))
}
const old='2026.12.20.124'
assert.equal(receiverVersion(old,old,false),'2026.12.20.125')
assert.equal(receiverVersion(old,'2026.12.20.125',true),old)
assert.equal(receiverVersion('2026.12.20.130',old,false),'2026.12.20.131')
const temp=mkdtempSync(join(tmpdir(),'th-release-git-fixture-'))
try{
 const site=join(temp,'messages/site')
 mkdirSync(join(site,'public'),{recursive:true})
 writeFileSync(join(site,'public/release.json'),'{"version":"2026.12.24.189"}')
 writeFileSync(join(site,'public/app.mjs'),'fixture')
 writeFileSync(join(site,'shell.html'),'fixture')
 writeFileSync(join(site,'.gitignore'),'/public/receiver.json\n')
 writeFileSync(join(temp,'root.mjs'),'fixture')
 const git=(...args)=>execFileSync('git',args,{cwd:temp,windowsHide:true,stdio:'pipe',encoding:'utf8'})
 git('init','-q');git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture')
 assert.equal(releaseGit(site).prefix,'messages/site/')
 assert.equal(JSON.parse(releaseGit(site).show('public/release.json')).version,'2026.12.24.189')
 writeFileSync(join(temp,'root.mjs'),'unrelated')
 writeFileSync(join(site,'public/receiver.json'),'ignored')
 assert.equal(needsPhoneRelease(site),false)
 writeFileSync(join(site,'public/new.mjs'),'new')
 assert.equal(needsPhoneRelease(site),true)
 assert.deepEqual(releaseGit(site).changes('public'),['public/new.mjs'])
}finally{rmSync(temp,{recursive:true,force:true})}
console.log('PASS independent phone cache and signed receiver releases; root Git HEAD and scoped source diffs, unrelated root and private generated artifacts ignored')
