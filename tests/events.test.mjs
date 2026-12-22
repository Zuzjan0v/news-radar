import test from 'node:test';import assert from 'node:assert/strict';
import {macroEvents,earningsEvents,newYorkTime,macroLabel} from '../events.mjs';
test('Macro releases are recognised and grouped by minute',()=>{
  const at=Date.parse('2026-12-10T13:30:00Z');
  const events=macroEvents({economics:{items:[{country:'USA',at,title:'CPI (MoM)'},{country:'USA',at,title:'Core CPI (YoY)'},{country:'USA',at,title:'Redbook Index'},{country:'EU',at,title:'CPI'}]}},at-86400000);
  assert.equal(events.length,1);assert.equal(events[0].title,'Инфляция CPI');assert.equal(events[0].details.length,2);
  assert.equal(macroLabel('Fed Interest Rate Decision'),'Решение ФРС по ставке');
});
test('Finnhub earnings: after close in New York time with DST, expected status, unknown hour kept as date only',()=>{
  assert.equal(new Date(newYorkTime('2027-02-23','16:05')).toISOString(),'2027-02-23T21:05:00.000Z'); // EST
  assert.equal(new Date(newYorkTime('2027-05-18','08:00')).toISOString(),'2027-05-18T12:00:00.000Z'); // EDT
  const [amc,unknown]=earningsEvents([{symbol:'NVDA',date:'2027-02-23',hour:'amc',quarter:4,year:2027,epsEstimate:2.9375},{symbol:'NVDA',date:'2027-05-18',hour:'',quarter:1,year:2028}],['NVDA']);
  assert.deepEqual([amc.timeKnown,amc.status,amc.when],[true,'expected','после закрытия биржи']);
  assert.equal(unknown.timeKnown,false);
  assert.equal(earningsEvents([{symbol:'AAPL',date:'2027-01-28',hour:'amc'}],['NVDA']).length,0);
});
