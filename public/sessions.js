import './i18n.js';
import {markets,marketState,schedule,dateKey} from './market-sessions.js';
const zoneSelect=document.querySelector('#session-zone');
const deviceZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
if(deviceZone&&!Array.from(zoneSelect.options).some(o=>o.value===deviceZone))zoneSelect.add(new Option(`Системный · ${deviceZone}`,deviceZone));
let saved;try {saved=localStorage.getItem('radar-session-zone');}catch {}
zoneSelect.value=Array.from(zoneSelect.options).some(o=>o.value===saved)?saved:'Europe/Tallinn';
const root=document.querySelector('#session-markets');
root.innerHTML=markets.map(m=>`<section class="market-session" aria-label="${m.name}"><div class="market-heading"><div><h2>${m.name}</h2><p>${m.region}</p></div><span id="${m.id}-status" class="session-status"></span></div><div class="session-next"><span id="${m.id}-countdown" class="session-countdown"></span><span id="${m.id}-next" class="session-next-label"></span></div><p id="${m.id}-date" class="session-date"></p><div id="${m.id}-hours" class="session-hours"></div><p id="${m.id}-exchange" class="session-exchange-hours"></p><p class="session-note">${m.note} <a href="${m.source}" target="_blank" rel="noopener noreferrer">Расписание биржи</a></p></section>`).join('');
const el=id=>document.getElementById(id);
let previousMinute='';
function render() {
  const now=Date.now(),zone=zoneSelect.value;
  const clock=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  el('session-clock').textContent=clock.format(now);
  const offset=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,timeZoneName:'shortOffset'}).formatToParts(now).find(p=>p.type==='timeZoneName')?.value;
  el('zone-offset').textContent=`Все интервалы ниже: ${zone} · ${offset}`;
  const minute=`${Math.floor(now/60000)}:${zone}`;
  for(const m of markets) {
    const state=marketState(m,now),status=el(`${m.id}-status`);
    status.textContent=state.status;status.classList.toggle('is-open',state.open);
    const remaining=state.boundary?Math.max(0,Math.ceil((state.boundary-now)/1000)):null;
    const days=remaining===null?0:Math.floor(remaining/86400),h=remaining===null?0:Math.floor(remaining%86400/3600),min=remaining===null?0:Math.floor(remaining%3600/60),s=remaining===null?0:remaining%60;
    el(`${m.id}-countdown`).textContent=remaining===null?'—':`${days?days+' д ':''}${[h,min,s].map(n=>String(n).padStart(2,'0')).join(':')}`;
    const boundaryLabel=state.open?'до закрытия':state.status==='Перерыв'?'до возобновления':'до открытия';
    const boundaryDate=state.boundary?new Intl.DateTimeFormat('ru-RU',{timeZone:zone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(state.boundary):'';
    el(`${m.id}-next`).textContent=boundaryDate?`${boundaryLabel} · ${boundaryDate}`:'Нет проверенного расписания';
    if(minute!==previousMinute) {
      // Show today's hours until today's session has ended; after the close, show the day the countdown points to.
      const todayOver=state.intervals.length>0 && state.intervals.at(-1)[1]<=now;
      const nextDate=state.intervals.length && !todayOver?state.date:state.nextOpen?dateKey(state.nextOpen,m.zone):state.date;
      const shown=schedule(m,nextDate);
      const dateLabel=new Intl.DateTimeFormat('ru-RU',{timeZone:m.zone,day:'numeric',month:'long',weekday:'short'}).format(new Date(nextDate+'T12:00:00Z'));
      el(`${m.id}-date`).textContent=`${shown.reason}${nextDate!==state.date?' · следующая сессия':''} · ${dateLabel}${shown.early?' · закрытие раньше обычного':''}`;
      const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
      const dayFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,day:'numeric',month:'short'});
      el(`${m.id}-hours`).replaceChildren(...shown.intervals.map(([from,to])=>{const span=document.createElement('span');span.textContent=`${fmt.format(from)} — ${fmt.format(to)}${dateKey(from,zone)!==nextDate||dateKey(to,zone)!==nextDate?' ('+dayFmt.format(from)+' / '+dayFmt.format(to)+')':''}`;return span;}));
      el(`${m.id}-exchange`).textContent=`На бирже: ${shown.early?'09:30–13:00':m.hours.map(h=>h.join('–')).join(' · ')} · ${m.zone}`;
    }
  }
  previousMinute=minute;
}
zoneSelect.addEventListener('change',()=>{try {localStorage.setItem('radar-session-zone',zoneSelect.value);}catch {}previousMinute='';render();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){previousMinute='';render();}});
render();setInterval(()=>{if(!document.hidden)render();},1000);
void fetch('/api/health').then(r=>r.json()).then(async health=>{
  if(!health.capabilities?.calendar)return;
  const {createReminderClient}=await import('./reminder-client.js');let timer;
  const client=createReminderClient({token:document.querySelector('meta[name="radar-token"]').content,onReminder:item=>{const toast=document.querySelector('#sessions-toast');clearTimeout(timer);toast.textContent=`${item.title}. ${item.body}`;toast.hidden=false;timer=setTimeout(()=>toast.hidden=true,7000);}});
  const events=new EventSource('/api/events');events.addEventListener('reminder',event=>{try{void client.handle(JSON.parse(event.data));}catch{}});events.onopen=()=>void client.catchUp();
}).catch(()=>{});
