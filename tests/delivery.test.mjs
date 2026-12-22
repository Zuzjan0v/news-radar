import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {priorityMatches,validateSettings,defaults} from '../core.mjs';import {migrateStream,storeStreamArticle} from '../stream-store.mjs';import {RestNews} from '../rest-news.mjs';
const keywords='Пауэлл, Powell, Тесла, ФРС';
test('Russian priority names match declensions without matching unrelated words',()=>{
  assert.deepEqual(priorityMatches({title:'Заявление Пауэлла о ставке',description:''},keywords),['пауэлл']);
  assert.deepEqual(priorityMatches({title:'Акции Теслы выросли',description:''},keywords),['тесла']);
  assert.ok(priorityMatches({title:'Отчёт Теслу не удивил',description:''},keywords).length>0);
  assert.equal(priorityMatches({title:'Whether ETH or not',description:''},'ETH, Пауэлл').length,1);
  assert.equal(priorityMatches({title:'whether',description:''},'ETH').length,0);
  assert.equal(priorityMatches({title:'Новые санкции и ставки',description:''},'санкц, ставк').length,2);
  assert.equal(priorityMatches({title:'Новость про Пауэр',description:''},'Пауэлл').length,0);
  assert.deepEqual(priorityMatches({title:"Powell's remarks",description:''},keywords),['powell']);
});
test('News API fallback is a separate, default-on setting that can be disabled',()=>{
  const base={...defaults};delete base.apiFallback;
  assert.equal(validateSettings(base).apiFallback,true);
  assert.equal(validateSettings({...defaults,apiFallback:false}).apiFallback,false);
});
function memoryDb(){const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE news(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,description TEXT NOT NULL,url TEXT UNIQUE NOT NULL,fingerprint TEXT UNIQUE NOT NULL,source TEXT NOT NULL,published INTEGER NOT NULL,received INTEGER NOT NULL,tags TEXT NOT NULL,starred INTEGER NOT NULL DEFAULT 0)");migrateStream(db);return db;}
const article=(over={})=>({action:'updated',providerId:'benzinga:7',title:'T',url:'https://www.benzinga.com/7',fingerprint:'f7',description:'',published:1000,publishedKnown:true,eventTime:2000,received:3000,...over});
test('API rows are labelled api, and an API update never relabels a WebSocket row',()=>{
  const db=memoryDb();
  storeStreamArticle(db,article(),[],'api');
  assert.equal(db.prepare('SELECT transport FROM news').get().transport,'api');
  const db2=memoryDb();
  storeStreamArticle(db2,article(),[],'stream');
  storeStreamArticle(db2,article({title:'T2',eventTime:2500,received:3500}),[],'api');
  const row=db2.prepare('SELECT transport,title,first_received FROM news').get();
  assert.deepEqual({...row},{transport:'stream',title:'T2',first_received:3000});
  assert.throws(()=>storeStreamArticle(db2,article(),[],'rss'));
});
test('News API: access denied backs off for an hour; switching off stops requests',async()=>{
  let now=Date.parse('2026-11-30T13:00Z'),calls=0,on=true;
  const feed=new RestNews({getToken:()=>'k',enabled:()=>on,now:()=>now,onState:()=>{},onArticle:()=>({changed:false}),fetchImpl:async()=>{calls++;return new Response('',{status:403});}});
  await feed.tick();assert.equal(feed.state.status,'denied');assert.match(feed.state.message,/HTTP 403/);
  now+=30*60000;await feed.tick();assert.equal(calls,1);
  now+=31*60000;await feed.tick();assert.equal(calls,2);
  on=false;now+=3*3600000;await feed.tick();assert.equal(calls,2);assert.equal(feed.state.status,'off');
});
test('An API poll repeating a WebSocket article does not change its receipt time or action',()=>{
  const db=memoryDb();
  storeStreamArticle(db,article({action:'created',eventTime:1500,received:2000}),[],'stream');
  assert.deepEqual(storeStreamArticle(db,article({action:'updated',eventTime:2000,received:40000}),[],'api'),{changed:false});
  assert.deepEqual({...db.prepare('SELECT transport,received,provider_action FROM news').get()},{transport:'stream',received:2000,provider_action:'created'});
});
test('News API pages through a burst and never pauses-reset on toggle',async()=>{
  let now=Date.parse('2026-11-30T13:00Z'),pages=[],on=true,status=200;
  const row=i=>({id:i,title:'N'+i,url:'https://www.benzinga.com/n'+i,created:new Date(now).toISOString(),updated:new Date(now).toISOString()});
  const feed=new RestNews({getToken:()=>'k',enabled:()=>on,now:()=>now,onState:()=>{},onArticle:()=>({changed:true}),fetchImpl:async url=>{const page=Number(new URL(url).searchParams.get('page'));pages.push(page);if(status!==200)return new Response('',{status});return new Response(JSON.stringify(Array.from({length:page<2?50:7},(_,i)=>row(page*50+i))));}});
  await feed.tick();assert.deepEqual(pages,[0,1,2]);assert.equal(feed.state.receivedCount,107);
  status=429;now+=30000;await feed.tick();assert.equal(feed.state.status,'error');
  on=false;await feed.tick();on=true;now+=60000;pages=[];await feed.tick();assert.deepEqual(pages,[]); // 10-minute pause kept
});
test('Delivery stats count only articles published while the app ran, per source',async()=>{
  const {deliveryStats}=await import('../delivery-stats.mjs');
  const runs=[{start:0,end:10_000_000}];
  const rows=[
    {source:'A',transport:'rss',published:100_000,published_known:1,received:130_000,first_received:130_000},
    {source:'A',transport:'rss',published:200_000,published_known:1,received:500_000,first_received:500_000},
    {source:'A',transport:'rss',published:30_000,published_known:1,received:90_000,first_received:90_000}, // inside start-up minute
    {source:'Benzinga',transport:'api',published:300_000,published_known:1,received:290_000,first_received:290_000}, // source clock ahead
    {source:'C',transport:'rss',published:400_000,published_known:0,received:400_000,first_received:400_000} // no real time
  ];
  const stats=deliveryStats(rows,runs,{from:0,to:10_000_000});
  const a=stats.find(x=>x.name==='A'),b=stats.find(x=>x.name==='Benzinga · News API');
  assert.equal(a.count,2);assert.equal(a.withinMinute,1);assert.equal(a.max,300_000);
  assert.deepEqual([b.count,b.median,b.clockAhead],[1,0,1]);
  assert.equal(stats.some(x=>x.name==='C'),false);
});
test('A newly added feed: its first batch is backlog, not late delivery',async()=>{
  const {deliveryStats}=await import('../delivery-stats.mjs');
  const runs=[{start:0,end:10_000_000}];
  const rows=[
    {source:'New',transport:'rss',published:1_000_000,published_known:1,received:5_000_000,first_received:5_000_000}, // published before we read the feed
    {source:'New',transport:'rss',published:6_000_000,published_known:1,received:6_020_000,first_received:6_020_000}
  ];
  const [s]=deliveryStats(rows,runs,{from:0,to:10_000_000,since:{New:5_000_000}});
  assert.deepEqual([s.count,s.max],[1,20_000]);
});
test('Benzinga ticker tags are stored and make a story priority for watched symbols',async()=>{
  const {parseBenzingaMessage}=await import('../stream.mjs');
  const item=parseBenzingaMessage(JSON.stringify({kind:'news',data:{action:'created',content:{id:9,title:'Strategy adds to holdings',url:'https://www.benzinga.com/9',created:new Date(1000).toISOString(),stocks:[{name:'$BTC'},{name:'MSTR'},{name:'BTC/USD'}]}}}),2000);
  assert.equal(item.symbols,'BTC,MSTR');
  const db=memoryDb();storeStreamArticle(db,item,[],'api');
  assert.equal(db.prepare('SELECT symbols FROM news').get().symbols,'BTC,MSTR');
  assert.deepEqual(priorityMatches({title:'Strategy adds to holdings',description:'',symbols:'BTC,MSTR'},'NVDA, BTC'),['btc']);
  assert.deepEqual(priorityMatches({title:'Nothing here',description:'',symbols:''},'BTC'),[]);
});
test('Short ticker priority words match only as capital tickers',()=>{
  const k='btc, sol, eth, Solana';
  assert.deepEqual(priorityMatches({title:'Sol-Gel cuts skin cancers; Ethan Allen beats',description:''},k),[]);
  assert.deepEqual(priorityMatches({title:'SOL and $ETH rally',description:''},k),['sol','eth']);
  assert.deepEqual(priorityMatches({title:'Solana upgrade ships',description:''},k),['solana']);
});
test('Foreign-language Benzinga editions are recognised; English and Russian are kept',async()=>{
  const {isForeignEdition}=await import('../core.mjs');
  assert.equal(isForeignEdition({title:'So viel wäre heute aus 100 Dollar geworden',url:'https://www.benzinga.com/content/63731732/so-viel',publishedKnown:false}),true);
  assert.equal(isForeignEdition({title:'5年前にみずほフィナンシャルグループに投資',url:'https://example.com/a',publishedKnown:true}),true);
  assert.equal(isForeignEdition({title:"Here's How Much $100 Invested In Mizuho",url:'https://www.benzinga.com/news/26/11/63731728/here',publishedKnown:true}),false);
  assert.equal(isForeignEdition({title:'Акции Нвидии выросли после отчёта',url:'https://example.ru/a',publishedKnown:true}),false);
});
test('Latin-script translations are recognised by language; English, Russian and short English titles stay',async()=>{
  const {isForeignEdition}=await import('../core.mjs');
  const k={url:'https://www.benzinga.com/content/1/x',publishedKnown:true};
  for(const title of ['$1000 invertidos en Palantir Technologies hace 5 años valdrían esto hoy','1000 $ investis dans Palantir Technologies il y a 5 ans vaudraient aujourd’hui','$1000 in Palantir Technologies vor 5 Jahren wäre heute so viel','Devrim İlaçları Hissesine Son 5 Yılda Yatırım Yapsaydınız Ne Kadar Kazanırdınız'])
    assert.equal(isForeignEdition({...k,title}),true,title);
  for(const title of ["Here's How Much $1000 Invested In Palantir 5 Years Ago Would Be Worth Today",'Finalized no. 33','Нвидиа представила новый чип'])
    assert.equal(isForeignEdition({...k,title}),false,title);
});
