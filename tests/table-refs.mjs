import assert from 'node:assert/strict'
import {tableRefList,tableRefBody,tableRefCaption,tableImageSource} from '../messages/site/public/table-refs.mjs'
const item={kind:'table-item',table:'table',item:'abc',revision:2}
const box={kind:'table-region',table:'table',bounds:{x1:3,y1:4,x2:1,y2:2}}
assert.deepEqual(tableRefList([item,item,{...item,table:'wrong'},box]),[item,{...box,bounds:{x1:1,y1:2,x2:3,y2:4}}])
assert.deepEqual(tableRefList([{...item,revision:-1},{...item,item:'abc\nxyz'}]),[])
assert.equal(tableRefBody('draft',[]),'draft')
const body=tableRefBody('draft',[item])
assert.equal(tableRefCaption({body,tableRefs:[item],tableCaption:'draft'}),'draft')
assert.equal(tableRefCaption({body,tableRefs:[item],tableCaption:'wrong'}),body)
assert.ok(tableRefBody('',[box]).includes('"bounds"'))
const moved={...item,table:'67f50b68-1111-4444-8888-111111111111'}
assert.deepEqual(tableRefList([item,moved]),[item,moved])
console.log('table refs OK')

const photo={id:'msg1',photo:{count:2}}
const mac={id:'render1',localPicture:true,status:'answered',opened:{result:{}}}
const rows=[photo,mac]
assert.deepEqual(tableImageSource({kind:'image',asset:'msg1:photo:1',source:{kind:'chat',id:'msg1'}},rows),{message:photo,index:1,kind:'photo'})
assert.deepEqual(tableImageSource({kind:'image',asset:'render1:mac:0'},rows),{message:mac,index:0,kind:'mac'})
assert.equal(tableImageSource({kind:'image',asset:'msg1:photo:2'},rows),null)
assert.equal(tableImageSource({kind:'image',asset:'msg1:photo:0',source:{kind:'chat',id:'other'}},rows),null)
assert.equal(tableImageSource({kind:'image',asset:'https://example.com/a.png'},rows),null)
assert.equal(tableImageSource({kind:'image',asset:'not-in-history'},rows),null)
console.log('table image references OK')
