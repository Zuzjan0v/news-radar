import {dateKey,markets,schedule} from './public/market-sessions.js';
import {plain} from './core.mjs';
import {randomBytes} from 'node:crypto';

export const calendarDefaults={watchlist:['NVDA','AAPL','TSLA'],country:'USA',displayZone:'Europe/Tallinn',sessionAlerts:true,leadMinutes:15,alertMarkets:['us','jp']};
export const countries={USA:'США',GBR:'Великобритания',JPN:'Япония',CHN:'Китай',CAN:'Канада',DEU:'Германия',ALL:'Все страны'};
const DAY=86400000,TTL=6*3600000;
export function validateCalendarSettings(input) {
  if(!input||typeof input!=='object')throw Error('Проверьте настройки календаря.');
  const watchlist=[...new Set((Array.isArray(input.watchlist)?input.watchlist:[]).map(s=>String(s).trim().toUpperCase()))];
  if(!watchlist.length||watchlist.length>30||watchlist.some(s=>!/^[A-Z][A-Z0-9.-]{0,11}$/.test(s)))throw Error('Укажите от 1 до 30 тикеров акций, например AAPL, NVDA, TSLA.');
  if(!Object.hasOwn(countries,input.country))throw Error('Выберите страну календаря.');
  if(typeof input.displayZone!=='string'||!input.displayZone||input.displayZone.length>80)throw Error('Выберите часовой пояс.');
  try{new Intl.DateTimeFormat('ru',{timeZone:input.displayZone}).format();}catch{throw Error('Выберите часовой пояс.');}
  if(![5,10,15,30,60].includes(input.leadMinutes)||typeof input.sessionAlerts!=='boolean'||!Array.isArray(input.alertMarkets)||input.alertMarkets.some(id=>!markets.some(m=>m.id===id)))throw Error('Проверьте время и биржи для напоминаний.');
  if(input.sessionAlerts&&!input.alertMarkets.length)throw Error('Выберите хотя бы одну биржу для напоминаний.');
  return {watchlist,country:input.country,displayZone:input.displayZone,sessionAlerts:input.sessionAlerts,leadMinutes:input.leadMinutes,alertMarkets:[...new Set(input.alertMarkets)]};
}
function validDate(date) {if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;const stamp=Date.parse(date+'T12:00Z');return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===date;}
// Calendar product documentation specifies EST (UTC-5), independently of exchange DST.
export function calendarEpoch(date,time) {
  if(!validDate(date)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time))return null;
  return Date.parse(`${date}T${time.length===5?time+':00':time}-05:00`);
}
const text=value=>plain(typeof value==='string'||typeof value==='number'?String(value):'').slice(0,350);
export function normalizeCalendar(kind,rows) {
  if(!Array.isArray(rows))throw Error('Источник вернул неподдерживаемый формат календаря.');
  const seen=new Set();
  return rows.flatMap(row=>{
    if(!row||typeof row!=='object'||!validDate(row.date))return [];
    const title=text(kind==='earnings'?row.name:row.event_name),ticker=text(row.ticker).toUpperCase();
    if(!title||(kind==='earnings'&&!/^[A-Z][A-Z0-9.-]{0,11}$/.test(ticker)))return [];
    const id=`${kind}:${text(row.id)||[ticker||text(row.country),row.date,title,text(row.time)].join(':')}`;
    if(seen.has(id))return [];seen.add(id);
    return [{id,date:row.date,time:text(row.time),at:calendarEpoch(row.date,row.time),title,ticker,
      confirmed:kind==='earnings'?(row.date_confirmed===1||row.date_confirmed==='1'):null,
      country:text(row.country),importance:Math.max(0,Math.min(5,Number(row.importance)||0)),
      actual:text(row.actual),actualUnit:text(row.actual_t),forecast:text(row.consensus),forecastUnit:text(row.consensus_t),prior:text(row.prior),priorUnit:text(row.prior_t),
      period:[text(row.period),text(row.period_year)].filter(Boolean).join(' · '),source:'Benzinga',sourceZone:'EST (UTC−5)'}];
  }).sort((a,b)=>(a.at??Date.parse(a.date+'T12:00Z'))-(b.at??Date.parse(b.date+'T12:00Z'))||a.id.localeCompare(b.id));
}
export function dueSessionAlerts(settings,now=Date.now()) {
  if(!settings.sessionAlerts)return [];
  return markets.filter(m=>settings.alertMarkets.includes(m.id)).flatMap(m=>{
    const start=dateKey(now,m.zone),result=[];
    for(let day=0;day<3;day++) {
      const date=new Date(Date.parse(start+'T12:00Z')+day*DAY).toISOString().slice(0,10);
      const opening=schedule(m,date).intervals[0]?.[0];
      if(opening && now>=opening-settings.leadMinutes*60000 && now<opening) result.push({id:`opening:${m.id}:${opening}:${settings.leadMinutes}`,market:m.id,title:`Скоро откроется ${m.name}`,opening,expires:opening,minutes:Math.ceil((opening-now)/60000)});
    }
    return result;
  });
}
export class CalendarService {
  constructor({db,getToken,emit,fetchImpl=fetch,now=()=>Date.now()}) {
    Object.assign(this,{db,getToken,emit,fetchImpl,now});
    db.exec('CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY,payload TEXT NOT NULL,expires INTEGER NOT NULL,claimed INTEGER)');
    const columns=db.prepare('PRAGMA table_info(reminders)').all().map(row=>row.name);
    if(!columns.includes('delivered')){db.exec('ALTER TABLE reminders ADD COLUMN delivered INTEGER');db.exec('UPDATE reminders SET delivered=claimed WHERE claimed IS NOT NULL');}
    if(!columns.includes('lease'))db.exec('ALTER TABLE reminders ADD COLUMN lease TEXT');
    this.settings={...calendarDefaults,...this.read('calendar-settings',{})};this.cache=this.read('calendar-cache',{});this.activeUntil=0;this.busy=false;
  }
  read(key,fallback){try{return JSON.parse(this.db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value||'null')??fallback;}catch{return fallback;}}
  write(key,value){this.db.prepare('INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(value));}
  save(input){const next=validateCalendarSettings(input),was=this.settings;this.settings=next;this.write('calendar-settings',next);if(was.country!==next.country)delete this.cache.economics;if(was.watchlist.join(',')!==next.watchlist.join(','))delete this.cache.earnings;this.write('calendar-cache',this.cache);if(was.sessionAlerts!==next.sessionAlerts||was.leadMinutes!==next.leadMinutes||was.displayZone!==next.displayZone||was.alertMarkets.join(',')!==next.alertMarkets.join(','))this.db.prepare('DELETE FROM reminders WHERE delivered IS NULL').run();this.tick();this.emit('calendar');return this.snapshot();}
  key(kind){return kind==='earnings'?this.settings.watchlist.join(','):this.settings.country;}
  snapshot(){return {settings:this.settings,countries,hasKey:!!this.getToken(),busy:this.busy,sourceZone:'EST (UTC−5)',refreshHours:6,cache:Object.fromEntries(['economics','earnings'].map(kind=>[kind,this.cache[kind]?.key===this.key(kind)?this.cache[kind]:{items:[],updated:null,error:'',key:this.key(kind)}])),pending:this.pending()};}
  pending(){return this.db.prepare('SELECT payload FROM reminders WHERE delivered IS NULL AND (claimed IS NULL OR claimed<=?) AND expires>? ORDER BY expires LIMIT 10').all(this.now()-15000,this.now()).map(row=>JSON.parse(row.payload));}
  claim(id){const lease=randomBytes(16).toString('hex');return this.db.prepare('UPDATE reminders SET claimed=?,lease=? WHERE id=? AND delivered IS NULL AND (claimed IS NULL OR claimed<=?) AND expires>?').run(this.now(),lease,String(id),this.now()-15000,this.now()).changes?lease:null;}
  delivered(id,lease){return !!this.db.prepare('UPDATE reminders SET delivered=? WHERE id=? AND lease=? AND delivered IS NULL AND expires>?').run(this.now(),String(id),String(lease),this.now()).changes;}
  close(){this.closed=true;}
  activate(force=false){this.activeUntil=this.now()+120000;void this.refresh(force);return this.snapshot();}
  tick(){
    const now=this.now();this.db.prepare('DELETE FROM reminders WHERE expires<?').run(now-7*DAY);
    for(const sourceAlert of dueSessionAlerts(this.settings,now)){
      const alert={...sourceAlert,zone:this.settings.displayZone};
      const added=this.db.prepare('INSERT OR IGNORE INTO reminders(id,payload,expires) VALUES(?,?,?)').run(alert.id,JSON.stringify(alert),alert.expires).changes;
      if(added){this.sent||=new Map();this.sent.set(alert.id,now);this.emit('reminder',alert);}
    }
    this.sent||=new Map();for(const item of this.pending())if(now-(this.sent.get(item.id)||0)>=15000){this.sent.set(item.id,now);this.emit('reminder',item);}
    for(const [id,stamp] of this.sent)if(now-stamp>DAY)this.sent.delete(id);
    if(this.activeUntil>now)void this.refresh();
  }
  async refresh(force=false){
    if(this.closed||this.busy||!this.getToken())return;
    const due=['economics','earnings'].filter(kind=>{const c=this.cache[kind],age=this.now()-(c?.attempted||0),since=this.now()-(this.lastAttempt?.[kind]||0);return (!c||c.key!==this.key(kind)||age<0||age>=(c.error?600000:TTL)||force)&&(since<0||since>=60000);});
    if(!due.length)return;this.busy=true;
    try{await Promise.all(due.map(kind=>this.load(kind)));}finally{this.busy=false;if(!this.closed){this.write('calendar-cache',this.cache);this.emit('calendar');}}
  }
  async load(kind){
    const key=this.key(kind),now=this.now(),prior=this.cache[kind]?.key===key?this.cache[kind]:null;
    this.lastAttempt||={};this.lastAttempt[kind]=now;
    const from=dateKey(now-2*DAY,'Etc/GMT+5'),to=dateKey(now+(kind==='earnings'?180:31)*DAY,'Etc/GMT+5');
    try{
      const u=new URL(`https://api.benzinga.com/api/v2.1/calendar/${kind}`);
      u.search=new URLSearchParams({token:this.getToken(),pagesize:'1000',page:'0','parameters[date_from]':from,'parameters[date_to]':to,...(kind==='earnings'?{'parameters[tickers]':key,'parameters[date_sort]':'date:asc'}:this.settings.country==='ALL'?{}:{country:this.settings.country})});
      const response=await this.fetchImpl(u,{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error(response.status===401||response.status===403?'Ключ не даёт доступа к этому календарю.':response.status===429?'Источник ограничил частоту запросов. Повторим позже.':`Календарь временно недоступен (HTTP ${response.status}).`);
      const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>5*1024*1024)throw Error('Ответ календаря слишком большой.');chunks.push(Buffer.from(chunk));}const raw=Buffer.concat(chunks).toString('utf8');
      let data;try{data=JSON.parse(raw);}catch{throw Error('Источник вернул неподдерживаемый формат календаря.');}
      if(!Array.isArray(data?.[kind]))throw Error('В ответе нет данных календаря.');
      const items=normalizeCalendar(kind,data[kind]).filter(item=>item.date>=from&&item.date<=to&&(kind==='earnings'?this.settings.watchlist.includes(item.ticker):this.settings.country==='ALL'||item.country===this.settings.country));
      if(this.closed||key!==this.key(kind))return;
      this.cache[kind]={key,items,updated:now,attempted:now,error:'',truncated:data[kind].length>=1000,from,to};
    }catch(error){
      if(this.closed||key!==this.key(kind))return;
      const safe=error instanceof Error&&/^(Ключ не|Источник |Календарь |Ответ календаря|В ответе)/.test(error.message)?error.message:'Не удалось обновить календарь. Проверьте интернет; сохранённые даты остаются доступны.';
      this.cache[kind]={...(prior||{key,items:[],updated:null}),attempted:now,error:safe};
    }
  }
}
