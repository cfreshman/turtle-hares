import assert from 'node:assert/strict'
import {proposedCoverage} from '../control/coverage101.mjs'
import {flow,fullEdition,requireWriting} from '../control/library-plan.mjs'
import {localRevision} from '../control/library-author.mjs'
import {boardQuery} from '../messages/public/board-data.mjs'
const candidate=percent=>proposedCoverage({percent,uncertainty:'a',check:'b'})
assert.equal(candidate([8,12,7,14,9,6,5,5,6,5,10,11]).percent[12],2)
assert.equal(candidate([8,10,6,9,7,6,8,7,7,7,7,8,13]).basisPoints.reduce((a,b)=>a+b),10000)
assert.throws(()=>candidate(Array(12).fill(9)))
assert.throws(()=>candidate([12,3,2]))
assert.throws(()=>candidate(Array(13).fill(0)))
const ids=new Set()
for(const size of [1,100]){
 const cards=flow(size),local=new Set()
 for(const c of cards){
   assert(!ids.has(c.id))
   for(const dependency of c.waiting)assert(local.has(dependency)||size===100&&c===cards[7]&&dependency===fullEdition)
   ids.add(c.id);local.add(c.id)
 }
 assert.equal(cards.length,size===1?11:10)
 assert.equal(cards[7].waiting[0],cards[6].id)
 assert.equal(cards[9].waiting[0],cards[8].id)
}
const small=flow(1),big=flow(100),board={cards:[...small,...big]},lookup=id=>boardQuery(board,{op:'get',id})
assert.equal(fullEdition,small.at(-1).id)
for(const c of big.slice(0,7))assert(!c.waiting.includes(fullEdition))
for(const c of [...small.slice(1,10),...big.slice(1,7)])c.state='done'
assert(lookup(fullEdition).claimable)
assert.deepEqual(lookup(big[7].id).blockedBy,[fullEdition])
await requireWriting('1gb',()=>assert.fail('Independent edition'))
await assert.rejects(requireWriting('100gb',lookup),/complete verified/)
const calls=[]
await assert.rejects(localRevision(async(op,{command})=>{calls.push(op);return lookup(command.id)},{edition:'100gb',path:'first.md',objective:'Draft an answer.'},{}),/complete verified/)
assert.deepEqual(calls,['workspace_board'])
small.at(-1).state='review'
await assert.rejects(requireWriting('100gb',lookup),/complete verified/)
small.at(-1).state='done'
await requireWriting('100gb',lookup)
assert(lookup(big[7].id).claimable)
small.at(-1).state='todo'
await assert.rejects(requireWriting('100gb',lookup),/complete verified/)
console.log('PASS concurrent planning, pilot and review stay blocked, entire 1 GB edition unlocks 100 GB writing, reopen blocks again')
console.log('PASS edition isolation, ordered prerequisites, exact provisional byte totals, missing reserve and invalid allocation handling')
