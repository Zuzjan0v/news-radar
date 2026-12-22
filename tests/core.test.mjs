import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFeed,classify,priorityMatches,defaults,validateSettings,publicAddress,safeLink,digest,canonical} from '../core.mjs';

test('RSS extracts text, canonical links, dates and stable duplicates',()=>{
  const xml=`<rss><channel><item><title>Bitcoin &amp; ETF</title><link>https://example.org/a?utm_source=rss</link><description><![CDATA[<p>Hello</p><script>alert(1)</script>]]></description><pubDate>Wed, 25 Nov 2026 18:00:00 GMT</pubDate></item></channel></rss>`;
  const [x]=parseFeed(xml,1795650000000);
  assert.equal(x.url,'https://example.org/a');assert.equal(x.description,'Hello');assert.equal(x.published,Date.parse('2026-11-25T18:00:00Z'));assert.equal(x.fingerprint,parseFeed(xml)[0].fingerprint);
});
test('Atom alternate links and future timestamps',()=>{
  const now=1795650000000;
  const [x]=parseFeed('<feed><entry><title>Fed</title><link rel="self" href="https://example.org/1.atom"/><link rel="alternate" href="https://example.org/1"/><published>2099-01-01</published><summary>Rates</summary></entry></feed>',now);
  assert.equal(x.url,'https://example.org/1');assert.equal(x.published,now);
});
test('Rejects DTD, malformed XML, HTML and unsafe links',()=>{
  for(const x of ['<!DOCTYPE a><rss/>','<rss><channel></rss>','<html><body>not a feed</body></html>'])assert.throws(()=>parseFeed(x));
  assert.deepEqual(parseFeed('<rss><channel><item><title>X</title><link>javascript:alert(1)</link></item></channel></rss>'),[]);
  assert.equal(safeLink('data:text/html,test'),'');assert.equal(safeLink('https://user:pw@example.org'),'');
});
test('Topic matching has token boundaries, multiple topics, subtopics and exclusions',()=>{
  assert.equal(classify({title:'Whether markets rise',description:''},defaults.topics).length,0);
  const tags=classify({title:'SEC approves Bitcoin ETF',description:''},defaults.topics);
  assert.ok(tags.some(t=>t.id==='crypto' && t.children.includes('Bitcoin и ETF')));assert.ok(tags.some(t=>t.id==='policy'));
  const topic={...defaults.topics[0],exclude:'sponsored'};
  assert.deepEqual(classify({title:'Sponsored Bitcoin story',description:''},[topic]),[]);
  const childOnly={...topic,exclude:'',keywords:'',children:[{name:'My subtopic',keywords:'solana'}]};
  assert.equal(classify({title:'Solana update',description:''},[childOnly])[0].children[0],'My subtopic');
});
test('Settings constrain symbols, sizes and IDs',()=>{
  assert.deepEqual(validateSettings(structuredClone(defaults)),defaults);
  for(const mutate of [c=>c.charts.pop(),c=>c.ticker=['<script>'],c=>c.topics.push(c.topics[0]),c=>c.topics[0].color='red;position:fixed',c=>c.interval=1]){const c=structuredClone(defaults);mutate(c);assert.throws(()=>validateSettings(c));}
});
test('Priority words match both languages, descriptions and exact short words',()=>{
  assert.deepEqual(priorityMatches({title:'Trump meets NVIDIA CEO',description:''},defaults.priorityKeywords),['trump','nvidia']);
  assert.deepEqual(priorityMatches({title:'Трамп выступил',description:'Нвидиа представила чип'},defaults.priorityKeywords),['трамп','нвидиа']);
  assert.deepEqual(priorityMatches({title:'Trumpets and music',description:''},'Trump'),[]);
  assert.deepEqual(priorityMatches({title:'Any news',description:''},''),[]);
});
test('Network validation excludes loopback, private, mapped and link-local addresses',()=>{
  for(const ip of ['127.0.0.1','10.0.0.1','172.16.3.4','192.168.1.2','169.254.169.254','100.64.0.1','::1','fe80::1','fc00::1','::ffff:127.0.0.1','2002:7f00:1::'])assert.equal(publicAddress(ip),false,ip);
  for(const ip of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111'])assert.equal(publicAddress(ip),true,ip);
});
test('Digest groups only actual news, limits excerpts, preserves source links',()=>{
  const items=Array.from({length:8},(_,i)=>({id:i,title:`Bitcoin ${i}`,description:'Actual fact. More text.',url:`https://example.org/${i}`,source:'Source',published:1,tags:[{id:'crypto',children:[]}]}));
  const [g]=digest(items,defaults.topics);assert.equal(g.count,8);assert.equal(g.items.length,5);assert.equal(g.items[0].url,'https://example.org/0');
  assert.deepEqual(digest([],defaults.topics),[]);
  assert.equal(canonical('https://example.org/a?utm_campaign=x&id=7#abc'),'https://example.org/a?id=7');
});
