import test from 'node:test';import assert from 'node:assert/strict';
import {extractTickers,followedSymbols} from '../public/tickers.js';
test('Tickers come only from unambiguous forms',()=>{
  const followed=followedSymbols(['NASDAQ:NVDA','BINANCE:BTCUSDT','AMEX:SPY']);
  assert.deepEqual(followed,['NVDA','BTCUSDT','BTC','SPY']);
  assert.deepEqual(extractTickers('Karat Packaging (NASDAQ: KRT) raises buyback; $TSLA also up',followed),['KRT','TSLA']);
  assert.deepEqual(extractTickers('NVIDIA (NASDAQ:NVDA) and BTC rally while CEO speaks',followed),['NVDA','BTC']);
  assert.deepEqual(extractTickers('The CEO said AI and USA demand is strong',followed),[]);
  assert.deepEqual(extractTickers('nvda lowercase and NVDAX fund',followed),[]);
  assert.equal(extractTickers('$A $B $C $D $E $F',[]).length,5);
});
test('HTML entities are decoded once or twice, never into control characters',async()=>{
  const {decodeEntities}=await import('../public/entities.js');
  assert.equal(decodeEntities('&amp;ldquo;Big Short&amp;rdquo; &bull; S&amp;P'),'“Big Short” • S&P');
  assert.equal(decodeEntities('&#8217; &#x2014; &unknown; &#0;'),'’ — &unknown; &#0;');
});
test('Well-known companies and coins are recognised by name, including Russian forms',()=>{
  assert.deepEqual(extractTickers('Акции Нвидии и Теслы выросли',[]),['NVDA','TSLA']);
  assert.deepEqual(extractTickers('Goldman Sachs upgrades Broadcom; Bitcoin slips',[]).sort(),['AVGO','BTC','GS']);
  assert.deepEqual(extractTickers('An apple a day; meta-analysis of tesla coils',[]),[]);
});
