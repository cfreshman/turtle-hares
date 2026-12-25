import assert from 'node:assert/strict'
import {parse,singlePrompt} from '../control/wordbase-dictionary.mjs'

const read=row=>parse(row,['test']).entries[0]
const items=['an examination intended to establish how well someone knows a subject',
 'a procedure used to find out whether an idea or prediction holds up',
 'an event that challenges the strength of someone or something',
 'to use a procedure to check the performance of a device']
const field=items.join('; ')
assert(field.length>215)
assert.deepEqual(read('test|'+field).senses,items)
assert.deepEqual(read('test|'+items.join('|')).senses,items)
const short='an examination; a trial'
assert.deepEqual(read('test|'+short).senses,[short])
assert.deepEqual(read('test|'+short+'|to examine').senses,[short,'to examine'])
assert.equal(read('test|'+field+'; ?').status,'unresolved')
assert.equal(read('test|'+field+'; '+items[0]).status,'unresolved')
assert.equal(read('test|'+field.replaceAll(';',',')).status,'unresolved')
assert.equal(read('wrong|'+field).status,'unresolved')
assert.throws(()=>singlePrompt(['test','other'],{}))
assert.match(singlePrompt(['test'],{}),/No semicolons/)
console.log('PASS one spelling, separate meanings, long-field recovery and malformed input')
