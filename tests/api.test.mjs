import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { defaults } from '../core.mjs';
import http from 'node:http';

const data=fileURLToPath(new URL('../data/test-run/',import.meta.url));
const serverFile=fileURLToPath(new URL('../server.mjs',import.meta.url));
const base='http://127.0.0.1:47845';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let processHandle;
async function start() {
 processHandle=spawn(process.execPath,[serverFile],{env:{...process.env,NR_PORT:'47845',NR_DATA_DIR:data,NR_NO_POLL:'1',NR_NO_SUMMARIES:'1',NR_BENZINGA_TOKEN:''},stdio:['ignore','pipe','pipe']});
 let output='';processHandle.stderr.on('data',c=>output+=c);
 for(let i=0;i<60;i++){try{const r=await fetch(base+'/api/health');if(r.ok)return;}catch{}if(processHandle.exitCode!==null)throw new Error(output);await sleep(100);}
 throw new Error('Server did not start: '+output);
}
async function stop(){if(processHandle && processHandle.exitCode===null){processHandle.kill();await new Promise(r=>processHandle.once('exit',r));}}
test('Local API: security, filters, persistence, settings and summary boundaries',async()=>{
 await mkdir(data,{recursive:true});
 try {
  await start();
  let html=await(await fetch(base)).text();let token=html.match(/name="radar-token" content="([a-f0-9]+)"/)[1];
  const post=(path,obj,customToken=token)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','X-Radar-Token':customToken},body:JSON.stringify(obj)});
  assert.equal((await post('/api/star',{id:1,starred:true},'bad')).status,403);
  const calendar=await(await fetch(base+'/api/calendar')).json();assert.equal(calendar.hasKey,false);assert.equal(calendar.settings.country,'USA');
  assert.equal((await post('/api/calendar/settings',calendar.settings,'bad')).status,403);
  assert.equal((await post('/api/calendar/claim',{id:'missing'},'bad')).status,403);
  assert.equal((await post('/api/calendar/delivered',{id:'missing',lease:'bad'},'bad')).status,403);
  assert.equal((await post('/api/calendar/settings',{...calendar.settings,watchlist:['<script>']})).status,400);
  const calendarSaved=await(await post('/api/calendar/settings',{...calendar.settings,watchlist:['AAPL','MSFT'],sessionAlerts:false,leadMinutes:30})).json();assert.deepEqual(calendarSaved.settings.watchlist,['AAPL','MSFT']);assert.equal(calendarSaved.settings.leadMinutes,30);
  assert.equal((await(await post('/api/calendar/claim',{id:'missing'})).json()).claimed,false);
  assert.equal((await(await post('/api/calendar/delivered',{id:'missing',lease:'bad'})).json()).delivered,false);
  assert.ok((await(await fetch(base+'/api/calendar/reminders')).json()).sessionToken===token);
  assert.equal((await post('/api/stream/key',{token:'fixture-token'},'bad')).status,403);
  assert.equal((await post('/api/stream/key',{token:'not valid key!'})).status,400);
  assert.equal((await post('/api/stream/control',{enabled:false})).status,200);
  assert.equal((await(await fetch(base+'/api/state')).json()).stream.phase,'disabled');
  assert.equal((await post('/api/stream/control',{enabled:true})).status,200);
  assert.equal((await(await fetch(base+'/api/state')).json()).stream.phase,'needs_key');
  assert.equal((await fetch(base+'/api/state',{headers:{Origin:'https://evil.example'}})).status,403);
  const wrongHost=await new Promise((resolve,reject)=>{const request=http.get(base+'/api/state',{headers:{Host:'evil.example'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject);});
  assert.equal(wrongHost,403);
  const db=new DatabaseSync(data+'news.sqlite');
  const now=Date.now(),insert=db.prepare('INSERT INTO news(title,description,url,fingerprint,source,published,received,tags,published_known) VALUES(?,?,?,?,?,?,?,?,1)');
  insert.run('Bitcoin ETF approved','Fact from an RSS source.','https://example.org/a','a','Test',now-1800000,now,JSON.stringify([{id:'crypto',children:['Bitcoin и ETF']}]));
  insert.run('NVIDIA earnings','Quarterly report.','https://example.org/b','b','Test',now-7200000,now,JSON.stringify([{id:'stocks',children:[]}]));db.close();
  const items=await(await fetch(base+'/api/news?topic=crypto&sub=Bitcoin+%D0%B8+ETF')).json();assert.equal(items.total,1);
  assert.equal((await(await fetch(base+'/api/news?q=NVIDIA')).json()).total,1);
  assert.equal((await post('/api/star',{id:1,starred:true})).status,200);
  assert.equal((await(await fetch(base+'/api/news?starred=1')).json()).total,1);
  assert.equal((await(await post('/api/summary',{hours:1})).json()).count,1);
  assert.equal((await(await post('/api/summary',{hours:5})).json()).count,2);
  assert.equal((await(await post('/api/summary',{from:now-3600000,to:now-1000,basis:'published',compact:true,request:'Кратко, пока я спал'})).json()).count,1);
  assert.equal((await(await post('/api/summary',{from:now-1000,to:now+1,basis:'received'})).json()).count,2);
  assert.equal((await post('/api/summary',{from:now,to:now-1000})).status,400);
  assert.equal((await post('/api/summary',{from:now-1000,to:now+60000})).status,400);
  assert.equal((await post('/api/summary',{hours:1,basis:'invalid'})).status,400);
  assert.equal((await post('/api/summary',{hours:2})).status,400);
  const settings=structuredClone(defaults);settings.sources=[];settings.topics[0].name='My own topic';
  assert.equal((await post('/api/settings',settings)).status,200);
  await stop();await start();
  html=await(await fetch(base)).text();token=html.match(/name="radar-token" content="([a-f0-9]+)"/)[1];
  const state=await(await fetch(base+'/api/state')).json();assert.equal(state.config.topics[0].name,'My own topic');assert.equal(state.total,2);
  assert.equal((await(await fetch(base+'/api/news?starred=1')).json()).total,1);
  const invalid=structuredClone(defaults);invalid.sources[0].url='https://127.0.0.1/';
  const rejected=await post('/api/settings',invalid);assert.equal(rejected.status,400);
  assert.match((await rejected.json()).error,/адрес/);
  assert.equal((await(await fetch(base+'/api/state')).json()).config.sources.length,0);
  const pagingDb=new DatabaseSync(data+'news.sqlite');
  const pagingInsert=pagingDb.prepare('INSERT INTO news(title,description,url,fingerprint,source,published,received,tags,published_known) VALUES(?,?,?,?,?,?,?,?,1)');
  for(let i=0;i<25;i++)pagingInsert.run(`Paging ${i}`,'History',`https://example.org/page${i}`,`page${i}`,'Test',now-i*1000,now-i*1000,'[]');
  const firstPage=await(await fetch(base+'/api/news')).json();assert.equal(firstPage.items.length,20);assert.equal(firstPage.hasMore,true);
  pagingInsert.run('New arrival','Live insertion','https://example.org/new','new','Test',Date.now(),Date.now(),'[]');pagingDb.close();
  const nextPage=await(await fetch(base+'/api/news?cursor='+encodeURIComponent(firstPage.nextCursor))).json();
  assert.equal(nextPage.items.some(item=>firstPage.items.some(old=>old.id===item.id)),false);
  assert.equal(nextPage.items.length,7);assert.equal(nextPage.hasMore,false);
 }finally{await stop();await rm(data,{recursive:true,force:true});}
});
