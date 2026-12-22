import test from 'node:test';import assert from 'node:assert/strict';
import {assetsOf,sameStory,clusterStories,PriceBook,moveAfter} from '../assets.mjs';
const watch={crypto:['BTC','ETH','SOL'],stocks:['NVDA']};
test('A story belongs to watched assets by provider tags, tickers or names',()=>{
  assert.deepEqual(assetsOf({title:'Nvidia supplier beats',description:'',symbols:''},watch),['NVDA']);
  assert.deepEqual(assetsOf({title:'Strategy adds to holdings',description:'',symbols:'BTC,MSTR'},watch),['BTC']);
  assert.deepEqual(assetsOf({title:'SOL and Ethereum rally',description:'',symbols:''},watch),['ETH','SOL']);
  assert.deepEqual(assetsOf({title:'Apple earnings',description:'',symbols:'AAPL'},watch),[]);
});
test('The same story from different sources is one cluster; different stories stay apart',()=>{
  assert.equal(sameStory('Nvidia to report directly on export curbs, Reuters says','Nvidia to report directly on export curbs'),true);
  assert.equal(sameStory('Nvidia beats earnings estimates','Bitcoin falls below $58,000'),false);
  const clusters=clusterStories([{id:1,title:'Bitcoin falls below $58,000 as ETF outflows grow',fingerprint:'a'},{id:2,title:'Bitcoin falls below $58,000 amid ETF outflows',fingerprint:'b'},{id:3,title:'Solana network upgrade goes live',fingerprint:'c'},{id:4,title:'Ethereum gas fees hit yearly low',fingerprint:'d'}]);
  assert.equal(clusters.length,3);assert.equal(clusters[0].rows.length,2);
});
test('Price move after a story uses minute closes and stops at now',async()=>{
  const minute=60000,start=Date.parse('2026-12-01T10:00:00Z');
  const book=new PriceBook({isCrypto:()=>true,fetchImpl:async()=>{throw new Error('no network in tests');},now:()=>start+20*minute});
  book.ensure=async()=>{};
  for(const [m,p] of [[0,100],[5,101],[15,99],[20,102]])book.store('BTC',Math.floor((start+m*minute)/minute),p);
  const move=await moveAfter(book,'BTC',start,start+20*minute);
  assert.equal(move.base,100);
  assert.deepEqual(move.points.map(p=>[p.label,Math.round(p.pct*100)/100,!!p.live]),[['5 мин',1,false],['15 мин',-1,false],['сейчас (20 мин)',2,true]]);
});
