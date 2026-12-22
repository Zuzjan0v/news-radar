import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {CalendarService,calendarDefaults,validateCalendarSettings,calendarEpoch,normalizeCalendar,dueSessionAlerts} from '../calendar.mjs';
import {markets,nextFirstOpening} from '../public/market-sessions.js';
const clock=Date.parse('2026-11-27T14:15:00Z');
function fixture({fetchImpl,now=()=>clock,getToken=()=>'private-calendar-fixture'}={}){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)');const events=[];const service=new CalendarService({db,now,getToken,fetchImpl,emit:(...args)=>events.push(args)});return {service,db,events};}
test('Calendar settings validate stock symbols, timezone and reminder options',()=>{
 const good=validateCalendarSettings({...calendarDefaults,watchlist:[' aapl ','AAPL','BRK.B']});assert.deepEqual(good.watchlist,['AAPL','BRK.B']);
 for(const patch of [{watchlist:[]},{watchlist:['NASDAQ:AAPL']},{country:'xxx'},{displayZone:'bad-zone'},{displayZone:undefined},{leadMinutes:0},{sessionAlerts:'yes'},{alertMarkets:['bad']}])assert.throws(()=>validateCalendarSettings({...calendarDefaults,...patch}));
});
test('Source calendar EST timestamps are explicit and invalid dates remain unknown',()=>{
 assert.equal(calendarEpoch('2027-04-29','16:00:00'),Date.parse('2027-04-29T21:00:00Z'));
 for(const [date,time] of [['2026-02-30','12:00'],['2026-99-01','12:00'],['2026-11-27','TBD'],['2026-11-27','24:00']])assert.equal(calendarEpoch(date,time),null);
 const rows=normalizeCalendar('earnings',[{id:1,date:'2027-01-28',time:'16:00',ticker:'AAPL',name:'<b>Apple</b>',date_confirmed:0},{id:1,date:'2027-01-28',ticker:'AAPL',name:'Apple'},{id:2,date:'2027-01-29',time:'TBD',ticker:'NVDA',name:'NVIDIA',date_confirmed:'1'},{date:'2026-99-01',name:'bad'}]);
 assert.equal(rows.length,2);assert.equal(rows[0].title,'Apple');assert.equal(rows[0].confirmed,false);assert.equal(rows[1].confirmed,true);assert.equal(rows[1].at,null);
});
test('Opening reminders respect holidays, first Tokyo opening, deadlines and disabled markets',()=>{
 const us={...calendarDefaults,alertMarkets:['us']};
 assert.equal(dueSessionAlerts(us,clock-1).length,0);assert.equal(dueSessionAlerts(us,clock).length,1);assert.equal(dueSessionAlerts(us,clock+15*60000).length,0);
 assert.equal(dueSessionAlerts(us,Date.parse('2026-11-26T14:15Z')).length,0);
 assert.equal(dueSessionAlerts({...us,sessionAlerts:false},clock).length,0);
 const jp={...us,alertMarkets:['jp']};assert.equal(dueSessionAlerts(jp,Date.parse('2026-11-26T23:45Z')).length,1);assert.equal(dueSessionAlerts(jp,Date.parse('2026-11-27T03:15Z')).length,0);
 assert.equal(dueSessionAlerts(us,Date.parse('2027-03-15T13:15Z'))[0].opening,Date.parse('2027-03-15T13:30Z'));
});
test('Persistent reminder outbox is claimed exactly once across windows and expires',()=>{
 let now=clock;const {service,db,events}=fixture({now:()=>now});service.settings={...calendarDefaults,alertMarkets:['us']};service.tick();service.tick();assert.equal(events.filter(e=>e[0]==='reminder').length,1);
 const pending=service.pending();assert.equal(pending.length,1);const firstLease=service.claim(pending[0].id);assert.ok(firstLease);assert.equal(service.claim(pending[0].id),null);assert.equal(service.pending().length,0);
 service.save({...service.settings,country:'GBR'});assert.equal(service.claim(pending[0].id),null);
 now+=16000;assert.equal(service.pending().length,1);const secondLease=service.claim(pending[0].id);assert.ok(secondLease);assert.notEqual(secondLease,firstLease);assert.equal(service.delivered(pending[0].id,firstLease),false);assert.equal(service.delivered(pending[0].id,secondLease),true);
 const restored=new CalendarService({db,now:()=>now,getToken:()=>'',emit:()=>{}});restored.tick();assert.equal(restored.pending().length,0);now+=20*60000;assert.equal(restored.claim(pending[0].id),null);db.close();
});
test('Next reminder opening skips Tokyo lunch resumption',()=>{assert.equal(nextFirstOpening(markets[1],Date.parse('2026-11-26T03:00Z')),Date.parse('2026-11-27T00:00Z'));});
test('Calendar caches independent datasets, scopes symbols and never leaks credential-bearing errors',async()=>{
 let calls=0,now=clock,fail=false;
 const fetchImpl=async()=>{calls++;if(fail)throw Error('fetch failed https://api.benzinga.com?token=private-calendar-fixture');return new Response(JSON.stringify({earnings:[{id:1,date:'2027-01-28',ticker:'AAPL',name:'Apple',time:'16:00',date_confirmed:0},{id:2,date:'2027-01-28',ticker:'WRONG',name:'Wrong'}],economics:[{id:'e',date:'2026-11-30',time:'08:30',event_name:'CPI',country:'USA',importance:3}]}));};
 const {service,db}=fixture({fetchImpl,now:()=>now});await service.refresh();assert.equal(calls,2);assert.equal(service.snapshot().cache.earnings.items.length,1);await service.refresh();assert.equal(calls,2);await service.refresh(true);assert.equal(calls,2);
 now+=61*1000;await service.refresh(true);assert.equal(calls,4);const previous=service.snapshot().cache.earnings.updated;fail=true;now+=6*3600000+1000;await service.refresh();const snap=service.snapshot();assert.equal(snap.cache.earnings.updated,previous);assert.equal(snap.cache.earnings.items.length,1);assert.ok(snap.cache.earnings.error);assert.equal(JSON.stringify(snap).includes('private-calendar-fixture'),false);db.close();
});
test('No key avoids network, HTTP permission errors stay readable, settings persist separately',async()=>{
 let calls=0;const {service,db}=fixture({getToken:()=>'',fetchImpl:async()=>{calls++;return new Response('{}');}});await service.refresh(true);assert.equal(calls,0);service.save({...calendarDefaults,watchlist:['MSFT'],sessionAlerts:false});const restored=new CalendarService({db,getToken:()=>'',emit:()=>{}});assert.deepEqual(restored.settings.watchlist,['MSFT']);assert.equal(restored.settings.sessionAlerts,false);db.close();
 const denied=fixture({fetchImpl:async()=>new Response('',{status:403})});await denied.service.refresh();assert.match(denied.service.snapshot().cache.earnings.error,/Ключ не даёт/);denied.db.close();
});
