import test from 'node:test';
import assert from 'node:assert/strict';
import {dateToTimestamp as to,timestampToDate as from} from '../control/timestamps.mjs';
const ny={timezone:'America/New_York'};
test('Unix epoch, explicit seconds, fractional seconds, current clock',()=>{
  assert.equal(to({year:1970,month:1,day:1,timezone:'UTC'}).timestamp,0);
  assert.equal(from({timestamp:0,unit:'seconds',timezone:'UTC'}).utcISO,'1970-01-01T00:00:00.000Z');
  assert.equal(from({timestamp:-0.001,unit:'seconds',timezone:'UTC'}).timestampMs,-1);
  assert.equal(from({timestamp:1.234,unit:'seconds',timezone:'UTC'}).timestampMs,1234);
  assert.throws(()=>from({timestamp:1.2345,unit:'seconds'}),/whole-millisecond/);
  assert.ok(Math.abs(Date.now()-from({}).timestampMs)<3000);
});
test('exact civil conversions and DST transitions',()=>{
  assert.equal(to({year:2026,month:12,day:25,hour:9,...ny}).utcISO,'2026-12-25T14:00:00.000Z');
  assert.equal(to({year:2026,month:7,day:20,hour:9,...ny}).utcISO,'2026-07-20T13:00:00.000Z');
  assert.throws(()=>to({year:2026,month:3,day:8,hour:2,minute:30,...ny}),/does not exist/);
  const fold={year:2026,month:11,day:1,hour:1,minute:30,...ny};
  assert.throws(()=>to(fold),/ambiguous/);
  const earlier=to({...fold,disambiguation:'earlier'}),later=to({...fold,disambiguation:'later'});
  assert.equal(later.timestamp-earlier.timestamp,3600000);
  assert.equal(earlier.utcOffset,'-04:00');
  assert.equal(later.utcOffset,'-05:00');
  assert.equal(from({timestamp:earlier.timestamp,...ny}).localISO,earlier.localISO);
});
test('non-hour offsets, skipped civil dates, invalid dates, extended years',()=>{
  assert.equal(to({year:2026,month:12,day:25,hour:9,timezone:'Asia/Kathmandu'}).utcOffset,'+05:45');
  assert.throws(()=>to({year:2011,month:12,day:30,timezone:'Pacific/Apia'}),/does not exist/);
  assert.throws(()=>to({year:2026,month:2,day:29,timezone:'UTC'}),/Invalid calendar/);
  assert.throws(()=>to({year:2026,month:1,day:1,timezone:'No/Such_Zone'}),/Unknown/);
  assert.equal(from({timestamp:-62167219200000,timezone:'UTC'}).year,0);
});
