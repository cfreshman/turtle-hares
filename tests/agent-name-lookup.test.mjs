import test from 'node:test';
import assert from 'node:assert/strict';
import {searchAgentRoster} from '../control/agent-directory.mjs';
const rows=[
 {key:'pi/a',name:'Turtle',monikers:['Glimmer'],model:'glimmer',provider:'th-local-llama',role:'Local lead',status:'Ready',busy:false},
 {key:'pi/b',name:'Turtle Junior',monikers:['Glimmer'],model:'fixture',provider:'fixture',status:'Offline',offline:true,link:'never include this',requests:[{title:'private'}]},
 {key:'pi/c',name:'Another',monikers:['Turtle'],status:'Ready'},
 {key:'coordinator',name:'Luna Max',role:'Coordinator',status:'Ready'}
];
test('exact display names and aliases rank above partial matches without selection',()=>{
 assert.deepEqual(searchAgentRoster(rows,'TURTLE').map(r=>r.key),['pi/a','pi/c','pi/b']);
 assert.deepEqual(searchAgentRoster(rows,'gli').map(r=>r.key),['pi/a','pi/b']);
 assert.deepEqual(searchAgentRoster(rows,'PI/B').map(r=>r.key),['pi/b']);
 assert.equal(searchAgentRoster(rows,'Luna')[0].key,'coordinator');
 assert.deepEqual(searchAgentRoster(rows,'not-a-name'),[]);
 assert.throws(()=>searchAgentRoster(rows,' '),/Enter an agent name/);
});
test('lookup preserves genuine identities and availability, excludes raw connections and requests',()=>{
 const [first,second]=searchAgentRoster(rows,'Glimmer');
 assert.equal(first.model,'glimmer');assert.equal(first.provider,'th-local-llama');assert.equal(first.available,true);
 assert.equal(second.available,false);assert.equal(second.offline,true);
 assert(!('link' in second)&&!('requests' in second));
});
