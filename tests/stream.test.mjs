import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { BenzingaStream,parseBenzingaMessage } from '../stream.mjs';
import { migrateStream,storeStreamArticle } from '../stream-store.mjs';
import { defaults } from '../core.mjs';
import http from 'node:http';
import { createHash } from 'node:crypto';

const now=Date.parse('2026-11-26T12:00:00Z');
const packet=(content={},action='created')=>JSON.stringify({kind:'news',data:{action,content:{id:123,title:'NVIDIA news',created:'2026-11-26T11:59:58Z',updated:'2026-11-26T12:00:00Z',url:'https://www.benzinga.com/news/123?utm_source=test',body:'<p>Actual provider content.</p>',...content}}});
function database(){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE news(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,description TEXT NOT NULL,url TEXT UNIQUE NOT NULL,fingerprint TEXT UNIQUE NOT NULL,source TEXT NOT NULL,published INTEGER NOT NULL,received INTEGER NOT NULL,tags TEXT NOT NULL,starred INTEGER NOT NULL DEFAULT 0)');
 migrateStream(db);return db;
}
test('Benzinga format maps original publication, receipt, provider ID and sanitized content',()=>{
 const item=parseBenzingaMessage(packet(),now);
 assert.equal(item.providerId,'benzinga:123');assert.equal(item.eventTime,now-2000);assert.equal(item.received,now);
 assert.equal(item.url,'https://www.benzinga.com/news/123');assert.equal(item.description,'Actual provider content.');
 const update=parseBenzingaMessage(packet({},'updated'),now+500);assert.equal(update.published,now-2000);assert.equal(update.eventTime,now);
 const unknown=parseBenzingaMessage(packet({created:'not a date'}),now);assert.equal(unknown.eventTime,null);
 for(const raw of ['pong','bad JSON','[]','null','123',packet({url:'javascript:alert(1)'}),packet({title:{'#text':{}}}),JSON.stringify({data:{action:{toString:1},content:{id:1}}}),JSON.stringify({kind:'other',data:{}})])assert.equal(parseBenzingaMessage(raw,now),null);
 assert.equal(parseBenzingaMessage(JSON.stringify({data:{action:'deleted',id:123}}),now).action,'deleted');
});
test('Stream database migration, replay dedup, updates, out-of-order protection and deletion',()=>{
 const db=database();try{
  migrateStream(db);
  const first=parseBenzingaMessage(packet(),now),result=storeStreamArticle(db,first,defaults.topics);
  assert.equal(result.created,true);assert.equal(storeStreamArticle(db,first,defaults.topics).changed,false);
  db.prepare('UPDATE news SET starred=1 WHERE id=?').run(result.id);
  const update=parseBenzingaMessage(packet({title:'NVIDIA updated headline'},'updated'),now+500);
  assert.equal(storeStreamArticle(db,update,defaults.topics).id,result.id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM news').get().n,1);
  assert.equal(db.prepare('SELECT starred FROM news').get().starred,1);
  assert.equal(db.prepare('SELECT first_received FROM news').get().first_received,now);
  assert.equal(db.prepare('SELECT received FROM news').get().received,now+500);
  assert.equal(storeStreamArticle(db,first,defaults.topics).changed,false);
  assert.equal(storeStreamArticle(db,{action:'deleted',providerId:first.providerId},defaults.topics).removed,true);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM news').get().n,0);
 }finally{db.close();}
});
test('An RSS duplicate becomes a stream article and keeps bookmark state',()=>{
 const db=database();try{
  const item=parseBenzingaMessage(packet(),now);
  db.prepare('INSERT INTO news(title,description,url,fingerprint,source,published,received,tags,starred) VALUES(?,?,?,?,?,?,?,?,1)').run(item.title,'RSS text',item.url,item.fingerprint,'RSS',now-1000,now-500,'[]');
  storeStreamArticle(db,item,defaults.topics);
  const row=db.prepare('SELECT * FROM news').get();assert.equal(row.transport,'stream');assert.equal(row.starred,1);assert.equal(row.event_time,now-2000);
 }finally{db.close();}
});
class FakeSocket extends EventTarget {
 constructor(){super();this.sent=[];this.closed=false;}
 send(value){this.sent.push(value);}
 close(){this.closed=true;this.dispatchEvent(new Event('close'));}
 open(){this.dispatchEvent(new Event('open'));}
 message(value){this.dispatchEvent(new MessageEvent('message',{data:value}));}
 error(){this.dispatchEvent(new Event('error'));}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('WebSocket keeps one connection, delivers synchronously, measures delay and hides credentials',async()=>{
 const sockets=[],states=[];let delivered=0,clock=now;
 const client=new BenzingaStream({onArticle:()=>({changed:++delivered<=2}),onState:s=>states.push(s),socketFactory:()=>{const s=new FakeSocket();sockets.push(s);return s;},now:()=>clock,retryMs:10});
 try{
  client.start({token:'unit-test-token-123'});assert.equal(client.snapshot().phase,'connecting');
  sockets[0].open();assert.deepEqual(sockets[0].sent,['replay','ping']);
  sockets[0].message(packet());assert.equal(delivered,1);assert.equal(client.snapshot().lastDelayMs,2000);
  clock=now+90000;sockets[0].message(packet({id:124}));assert.equal(client.snapshot().overMinuteCount,1);
  sockets[0].message(packet({id:124}));assert.equal(client.snapshot().receivedCount,2);
  sockets[0].error();assert.equal(client.snapshot().phase,'reconnecting');await sleep(25);assert.equal(sockets.length,2);
  sockets[0].open();assert.equal(client.snapshot().phase,'reconnecting'); // Obsolete socket cannot revive itself.
  assert.equal(JSON.stringify(states).includes('unit-test-token'),false);
  client.start({token:''});assert.equal(client.snapshot().phase,'needs_key');await sleep(20);assert.equal(sockets.length,2);
 }finally{client.stop();}
});
test('Watchdog detects a connected but unresponsive stream and reconnects',async()=>{
 const sockets=[];let clock=now;
 const client=new BenzingaStream({onArticle:()=>({}),onState:()=>{},socketFactory:()=>{const s=new FakeSocket();sockets.push(s);return s;},now:()=>clock,pingMs:5,staleMs:10,retryMs:5});
 try{client.start({token:'watchdog-fixture'});sockets[0].open();clock=now+100;await sleep(12);assert.ok(client.snapshot().retries>0);assert.equal(sockets[0].closed,true);}
 finally{client.stop();}
});
test('Native WebSocket delivers a local frame directly without waiting for RSS or AI',async()=>{
 const sockets=new Set();const server=http.createServer();let client;
 server.on('upgrade',(request,socket)=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});
  const accept=createHash('sha1').update(request.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const payload=Buffer.from(packet()),header=Buffer.alloc(4);header[0]=0x81;header[1]=126;header.writeUInt16BE(payload.length,2);
  socket.write(Buffer.concat([header,payload]));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try {
  let resolveArticle;const received=new Promise(resolve=>resolveArticle=resolve);
  client=new BenzingaStream({onArticle:item=>{resolveArticle(item);return {changed:true};},onState:()=>{},socketFactory:()=>new WebSocket(`ws://127.0.0.1:${server.address().port}`)});
  const start=performance.now();client.start({token:'local-transport-fixture'});
  let timeout;const item=await Promise.race([received,new Promise((_,reject)=>timeout=setTimeout(()=>reject(new Error('No WebSocket frame delivered')),3000))]).finally(()=>clearTimeout(timeout));
  assert.equal(item.providerId,'benzinga:123');assert.ok(performance.now()-start<3000);
 }finally{client?.stop();for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));}
});
test('Stream packets labelled News/v1 are parsed as news',async()=>{
  const {parseBenzingaMessage}=await import('../stream.mjs');
  const item=parseBenzingaMessage(JSON.stringify({kind:'News/v1',data:{action:'Created',id:42,content:{id:42,title:'NVIDIA beats',url:'https://www.benzinga.com/42',created:'2026-12-01T00:00:00Z',stocks:[{name:'NVDA'}]}}}),Date.parse('2026-12-01T00:00:02Z'));
  assert.equal(item.providerId,'benzinga:42');assert.equal(item.symbols,'NVDA');
  assert.equal(parseBenzingaMessage(JSON.stringify({kind:'Status',data:{}}),0),null);
});
