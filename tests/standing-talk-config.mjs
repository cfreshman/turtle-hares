import assert from 'node:assert/strict'
import {loadStandingTalkAtStartup as load} from '../control/standing-talk-config.mjs'
const initial={}
assert.equal(load({platform:'win32',env:initial,query:()=> 'HKEY_CURRENT_USER\\Environment\r\n    TH_STANDING_TALK    REG_SZ    1\r\n'}),true)
assert.equal(initial.TH_STANDING_TALK,'1')
for(const query of [()=> 'TH_STANDING_TALK REG_SZ 0',()=> '',()=>{throw Error('not found')},()=> 'TH_STANDING_TALK REG_EXPAND_SZ %something%',()=> 'OTHER REG_SZ 1']){
 const env={TH_STANDING_TALK:'1'}
 assert.equal(load({platform:'win32',env,query}),false)
 assert.equal(env.TH_STANDING_TALK,undefined)
}
const nonwin={TH_STANDING_TALK:'1'};assert.equal(load({platform:'linux',env:nonwin,query:()=>{throw Error('must not query')} }),true)
assert.equal(nonwin.TH_STANDING_TALK,'1')
console.log('PASS exact persisted current-user opt-in at startup, stale inherited true cleared by false/absence/error; non-Windows unchanged.')
