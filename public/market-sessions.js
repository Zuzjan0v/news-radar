// Regular cash equity sessions. Calendars verified against NYSE and JPX, 2026-11-26.
const holidays = {
  us: {2026:'01-01 01-19 02-16 04-03 05-25 06-19 07-03 09-07 11-26 12-25',2027:'01-01 01-18 02-15 03-26 05-31 06-18 07-05 09-06 11-25 12-24'},
  jp: {2026:'01-01 01-02 01-03 01-12 02-11 02-23 03-20 04-29 05-03 05-04 05-05 05-06 07-20 08-11 09-21 09-22 09-23 10-12 11-03 11-23 12-31',2027:'01-01 01-02 01-03 01-11 02-11 02-23 03-21 03-22 04-29 05-03 05-04 05-05 07-19 08-11 09-20 09-23 10-11 11-03 11-23 12-31'}
};
export const markets = [
  {id:'us',name:'NYSE / Nasdaq',region:'Америка · Нью-Йорк',zone:'America/New_York',hours:[['09:30','16:00']],source:'https://www.nyse.com/trade/hours-calendars',note:'Основная сессия акций. Без премаркета и постмаркета.'},
  {id:'jp',name:'Токийская биржа',region:'Азия · Токио',zone:'Asia/Tokyo',hours:[['09:00','11:30'],['12:30','15:30']],source:'https://www.jpx.co.jp/english/equities/trading/domestic/01.html',note:'Основная сессия акций. Обеденный перерыв между двумя интервалами.'}
];
const formatters = new Map();
function parts(epoch,zone) {
  if(!formatters.has(zone)) formatters.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
  return Object.fromEntries(formatters.get(zone).formatToParts(epoch).map(p=>[p.type,p.value]));
}
export function dateKey(epoch,zone) {const p=parts(epoch,zone); return `${p.year}-${p.month}-${p.day}`;}
export function localEpoch(date,time,zone) {
  const target=Date.parse(`${date}T${time}:00Z`); let guess=target;
  for(let i=0;i<4;i++) {const p=parts(guess,zone);const shown=Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);const next=guess+target-shown;if(next===guess)break;guess=next;}
  return guess;
}
function shiftDate(date,days) {return new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);}
export function schedule(market,date) {
  const year=Number(date.slice(0,4)),week=new Date(date+'T12:00:00Z').getUTCDay();
  if(!holidays[market.id][year]) return {reason:'Календарь на этот год не проверен',unknown:true,intervals:[]};
  if(week===0||week===6)return {reason:'Выходной',intervals:[]};
  if(holidays[market.id][year].split(' ').includes(date.slice(5)))return {reason:'Биржевой праздник',intervals:[]};
  const early=market.id==='us'&&['2026-11-27','2026-12-24','2027-11-26'].includes(date);
  const hours=early?[['09:30','13:00']]:market.hours;
  return {reason:early?'Сокращённая сессия':'Торговый день',early,intervals:hours.map(([from,to])=>[localEpoch(date,from,market.zone),localEpoch(date,to,market.zone)])};
}
export function marketState(market,now=Date.now()) {
  const date=dateKey(now,market.zone),today=schedule(market,date);
  const active=today.intervals.find(([from,to])=>now>=from&&now<to);
  let nextOpen=today.intervals.find(([from])=>from>now)?.[0];
  for(let day=1;!nextOpen&&day<=20;day++) {const next=schedule(market,shiftDate(date,day));if(next.unknown)break;nextOpen=next.intervals[0]?.[0];}
  const lunch=!active&&today.intervals.length>1&&now>=today.intervals[0][1]&&now<today.intervals[1][0];
  return {...today,date,nextOpen,boundary:active?active[1]:nextOpen,status:today.unknown?'Не проверено':active?'Открыта':lunch?'Перерыв':'Закрыта',open:!!active};
}
export function nextFirstOpening(market,now=Date.now()) {
  const today=dateKey(now,market.zone);
  for(let day=0;day<=20;day++){const next=schedule(market,shiftDate(today,day));if(next.unknown)return null;const first=next.intervals[0]?.[0];if(first>now)return first;}
  return null;
}
