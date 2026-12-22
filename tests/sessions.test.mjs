import test from 'node:test';
import assert from 'node:assert/strict';
import {markets,marketState,schedule,localEpoch} from '../public/market-sessions.js';
const [us,jp]=markets;
test('Thanksgiving is closed, following session has early close',()=>{
  const state=marketState(us,Date.parse('2026-11-26T15:00Z'));
  assert.equal(state.status,'Закрыта');assert.equal(state.reason,'Биржевой праздник');assert.equal(state.nextOpen,Date.parse('2026-11-27T14:30Z'));
  assert.equal(schedule(us,'2026-11-27').intervals[0][1],Date.parse('2026-11-27T18:00Z'));
});
test('US and Tallinn DST transitions are independent',()=>{
  const march=schedule(us,'2027-03-15').intervals[0][0];
  assert.equal(march,Date.parse('2027-03-15T13:30Z'));
  assert.equal(localEpoch('2027-03-15','15:30','Europe/Tallinn'),march);
  assert.equal(localEpoch('2027-04-05','16:30','Europe/Tallinn'),schedule(us,'2027-04-05').intervals[0][0]);
});
test('Tokyo lunch, close boundary, weekends and holidays',()=>{
  assert.equal(marketState(jp,Date.parse('2026-11-26T03:00Z')).status,'Перерыв');
  assert.equal(marketState(jp,Date.parse('2026-11-26T03:30Z')).status,'Открыта');
  assert.equal(marketState(jp,Date.parse('2026-11-26T06:30Z')).status,'Закрыта');
  assert.equal(schedule(jp,'2026-11-28').reason,'Выходной');
  assert.equal(schedule(jp,'2027-09-20').reason,'Биржевой праздник');
});
test('Unverified years do not claim open sessions',()=>{
  assert.equal(marketState(us,Date.parse('2028-05-01T16:00Z')).status,'Не проверено');
  assert.deepEqual(schedule(jp,'2028-05-01').intervals,[]);
});
