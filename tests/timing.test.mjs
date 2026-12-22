import test from 'node:test';
import assert from 'node:assert/strict';
import {formatDuration,publicationDelay,firstReceived} from '../public/timing.js';

test('Publication delay uses first arrival, not the time of a later update',()=>{
 const item={published:100000,published_known:1,first_received:112000,received:500000};
 assert.equal(publicationDelay(item),12000);assert.equal(firstReceived(item),112000);
 assert.equal(publicationDelay({...item,published_known:0}),null);
 assert.equal(publicationDelay({...item,first_received:90000}),null);
 assert.equal(publicationDelay({published:100000,published_known:1,received:113000}),13000);
});
test('Elapsed time stays precise across minute/hour/day boundaries and rejects clock reversal',()=>{
 assert.equal(formatDuration(0),'0 с');assert.equal(formatDuration(500),'менее 1 с');
 assert.equal(formatDuration(59000),'59 с');assert.equal(formatDuration(60000),'1 мин 0 с');
 assert.equal(formatDuration(3723000),'1 ч 2 мин 3 с');assert.equal(formatDuration(90061000),'1 д 1 ч 1 мин 1 с');
 for(const invalid of [-1,NaN,Infinity,null])assert.equal(formatDuration(invalid),'неизвестно');
});
