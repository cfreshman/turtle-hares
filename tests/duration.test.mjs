import test from 'node:test';
import assert from 'node:assert/strict';
import {duration as d} from '../control/duration.mjs';
test('fixed components, exact fractional arithmetic, inverse, and signed range',()=>{
 assert.deepEqual(d({weeks:1,days:2,hours:3,minutes:4,seconds:5,milliseconds:6}).breakdown,{sign:1,weeks:1,days:2,hours:3,minutes:4,seconds:5,milliseconds:6});
 assert.equal(d({seconds:0.1,milliseconds:0.5,minutes:0.000025}).totalMilliseconds,102);
 assert.deepEqual(d({total:-604800001}).breakdown,{sign:-1,weeks:1,days:0,hours:0,minutes:0,seconds:0,milliseconds:1});
 assert.equal(d({total:1.234,unit:'seconds'}).totalMilliseconds,1234);
 assert.equal(d({startTimestamp:1798208130000,endTimestamp:1798208132345}).totalMilliseconds,2345);
 assert.equal(d({startTimestamp:5,endTimestamp:2.5,unit:'seconds'}).totalSecondsExact,'-2.5');
 assert.equal(d({total:Number.MAX_SAFE_INTEGER}).totalSecondsExact,'9007199254740.991');
 assert.equal(d().readable,'0 milliseconds');
});
test('invalid combinations, precision and incomplete time ranges reject',()=>{
 assert.throws(()=>d({seconds:0.0001}),/whole milliseconds/);
 assert.throws(()=>d({total:1,seconds:1}),/not a combination/);
 assert.throws(()=>d({startTimestamp:1}),/both/);
 assert.throws(()=>d({weeks:Number.MAX_SAFE_INTEGER}),/exact integer/);
});
