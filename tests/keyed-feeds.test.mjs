import test from 'node:test';import assert from 'node:assert/strict';
import {KeyedFeed,services,watchFromKeywords} from '../keyed-feeds.mjs';
test('Watched assets come from the priority words',()=>{
  assert.deepEqual(watchFromKeywords('Трамп, Trump, btc, ETH, sol, NVIDIA, NVDA, CEO NVIDIA'),{crypto:['BTC','ETH','SOL'],stocks:['NVDA']});
});
test('CryptoPanic and Finnhub responses become exact, provider-tagged items',()=>{
  const received=Date.parse('2026-12-01T10:00:30Z');
  const [cp]=services.cryptopanic.parse({results:[{id:77,slug:'sol-etf',title:'SOL ETF &amp; flows',published_at:'2026-12-01T10:00:00Z',source:{title:'The Block'},currencies:[{code:'SOL'},{code:'ETH'}],original_url:'https://www.theblock.co/post/1'}]},received);
  assert.deepEqual([cp.providerId,cp.title,cp.symbols,cp.source,cp.url,cp.published],['cryptopanic:77','SOL ETF & flows','SOL,ETH','The Block · CryptoPanic','https://www.theblock.co/post/1',Date.parse('2026-12-01T10:00:00Z')]);
  const [fh]=services.finnhub.parse([{id:5,headline:'Nvidia supplier update',datetime:1796032800,related:'NVDA,TSM',source:'Reuters',summary:'Short text',url:'https://www.reuters.com/x'}],received,{symbol:'NVDA'});
  assert.deepEqual([fh.providerId,fh.symbols,fh.source,fh.published],['finnhub:5','NVDA,TSM','Reuters · Finnhub',1796032800000]);
  assert.equal(services.finnhub.parse([{id:6,headline:'bad link',datetime:1,url:'javascript:alert(1)'}],received,{}).length,0);
});
test('A keyed feed retries the old CryptoPanic path on 404, backs off on a rejected key, never leaks it',async()=>{
  let now=Date.parse('2026-12-01T10:00Z'),urls=[],status=404;const stored=[];
  const feed=new KeyedFeed({id:'cryptopanic',getToken:()=>'secret-key-123',getWatch:()=>({crypto:['BTC'],stocks:[]}),onState:()=>{},now:()=>now,onArticle:item=>{stored.push(item);return{changed:true};},
    fetchImpl:async url=>{urls.push(String(url).includes('/v1/')?'v1':'v2');if(status===404&&String(url).includes('/v2/'))return new Response('',{status:404});if(status===403)return new Response('',{status:403});return new Response(JSON.stringify({results:[{id:1,title:'BTC news',published_at:'2026-12-01T09:59:50Z',url:'https://x.example/a'}]}));}});
  await feed.tick();assert.deepEqual(urls,['v2','v1']);assert.equal(stored.length,1);assert.equal(feed.state.status,'ok');
  status=403;now+=20000;await feed.tick();assert.equal(feed.state.status,'denied');
  now+=30*60000;urls=[];await feed.tick();assert.deepEqual(urls,[]);
  assert.ok(!JSON.stringify(feed.state).includes('secret-key-123'));
});
