import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSummaryRequest,validateSummaryRange,parseLocalInput,localInputValue} from '../public/summary-period.js';
const stamp=(day,hour,minute=0)=>new Date(2026,10,day,hour,minute).getTime();
test('Overnight request resolves the most recent completed interval and discloses date inference',()=>{
 const range=parseSummaryRequest('Кратко расскажи, пока я спал, с 23:00 до 08:00',stamp(26,9));
 assert.equal(range.from,stamp(25,23));assert.equal(range.to,stamp(26,8));assert.ok(range.note);
 const early=parseSummaryRequest('с 23:00 до 08:00',stamp(26,3));assert.equal(early.to,stamp(25,8));assert.equal(early.from,stamp(24,23));
});
test('Explicit dates and relative days retain exact dates and minute precision',()=>{
 for(const query of ['с вчера 23:15 до сегодня 08:05','со вчера 23:15 до сегодня 08:05','с 23:15 вчера до 08:05 сегодня','с 25.11.2026 23:15 до 26.11.2026 08:05','с 2026-11-25 23:15 до 2026-11-26 08:05']){
  const range=parseSummaryRequest(query,stamp(26,9));assert.equal(range.from,stamp(25,23,15),query);assert.equal(range.to,stamp(26,8,5),query);
 }
 const day=parseSummaryRequest('с 10 до 12',stamp(26,13));assert.equal(day.from,stamp(26,10));assert.equal(day.to,stamp(26,12));
});
test('Invalid dates, missing periods, reversed ranges and future endpoints are rejected',()=>{
 for(const query of ['пока я спал','с 25:00 до 08:00','с 23:60 до 08:00','с 31.11.2026 20:00 до 01.12.2026 08:00','с сегодня 12:00 до сегодня 08:00','с 08:00 до 08:00','с сегодня 23:00 до сегодня 23:30'])assert.throws(()=>parseSummaryRequest(query,stamp(26,9)),query);
 for(const args of [[1,1],[2,1],[NaN,4],['1',4],[stamp(26,8),stamp(26,10)],[stamp(26,9)+1000,stamp(26,9)+2000],[0,367*86400000]])assert.throws(()=>validateSummaryRange(...args,stamp(26,9)));
});
test('Local datetime values round-trip without implicit UTC conversion',()=>{
 const time=stamp(25,23,15);assert.equal(localInputValue(time),'2026-11-25T23:15');assert.equal(parseLocalInput(localInputValue(time)),time);
 assert.throws(()=>parseLocalInput('2026-02-30T10:00'));assert.throws(()=>parseLocalInput('2026-11-26T25:00'));
});
