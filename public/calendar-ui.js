import './i18n.js';
import {createReminderClient} from './reminder-client.js';
import {markets,nextFirstOpening,dateKey} from './market-sessions.js';
const $=selector=>document.querySelector(selector),$$=selector=>[...document.querySelectorAll(selector)];
let token=$('meta[name="radar-token"]').content;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data,tab='economics',serial=0,saving=Promise.resolve(),toastTimer,macroMarkup='',earningsMarkup='',macroKey='',watchlistDirty=false,alertsDirty=false,mutations=0;
const zone=()=>$('#calendar-zone').value||'Europe/Tallinn';
const dayKey=stamp=>dateKey(stamp,zone());
const formatters=new Map();
function formatter(options){const key=zone()+JSON.stringify(options);if(!formatters.has(key))formatters.set(key,new Intl.DateTimeFormat('ru-RU',{timeZone:zone(),...options}));return formatters.get(key);}
const dateLabel=stamp=>formatter({day:'numeric',month:'long',year:'numeric'}).format(stamp);
const timeLabel=stamp=>formatter({hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(stamp);
function message(text,error=false){$('#calendar-message').textContent=text;$('#calendar-message').classList.toggle('error',error);}
function toast(text){clearTimeout(toastTimer);$('#calendar-toast').textContent=text;$('#calendar-toast').hidden=false;toastTimer=setTimeout(()=>$('#calendar-toast').hidden=true,7000);}
async function api(path,payload){const response=await fetch(path,payload===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Radar-Token':token},body:JSON.stringify(payload)});let body;try{body=await response.json();}catch{throw Error('Обновите приложение: запустите RESTART.cmd в папке D:\\NewsRadar.');}if(!response.ok)throw Error(body.error||'Не удалось загрузить календарь.');return body;}
function ready(value){$$('.calendar-panel input,.calendar-panel select,.calendar-panel button,#calendar-zone').forEach(node=>node.disabled=!value);if(value)permissionState();}
function hydrate(){
  const settings=data.settings,select=$('#calendar-zone');if(!Array.from(select.options).some(o=>o.value===settings.displayZone))select.add(new Option(settings.displayZone,settings.displayZone));
  if(!mutations){select.value=settings.displayZone;$('#macro-country').value=settings.country;}
  if(!watchlistDirty)$('#earnings-watchlist').value=settings.watchlist.join(', ');
  if(!alertsDirty){$('#session-alerts-enabled').checked=settings.sessionAlerts;$('#session-lead').value=settings.leadMinutes;for(const market of markets)$(`#alert-${market.id}`).checked=settings.alertMarkets.includes(market.id);}
}
function sourceState(kind){const cache=data.cache[kind],last=cache.updated?` Последнее успешное обновление: ${dateLabel(cache.updated)}, ${timeLabel(cache.updated)}.${Date.now()-cache.updated>6*3600000?' Данные старше 6 часов.':''}`:'';if(!data.hasKey)return cache.updated?'Ключ сейчас не подключён. Показаны сохранённые даты.'+last:'Для загрузки нужен сохранённый ключ Benzinga. Добавьте его в настройках главного окна; для экономики также доступен бесплатный календарь TradingView ниже.';if(cache.error)return `${cache.error}${cache.updated?' Показаны сохранённые данные.'+last:''}`;if(data.busy)return 'Обновляем данные источника…'+last;if(!cache.updated)return 'Ожидаем загрузку. При частой смене настроек повторный запрос выполняется не раньше чем через минуту.';return `Benzinga · обновлено ${dateLabel(cache.updated)}, ${timeLabel(cache.updated)}.${cache.truncated?' Выборка неполная: достигнут лимит 1000 событий. Выберите отдельную страну.':''}`;}
function renderMacro(){
  if(!data)return;
  const cache=data.cache.economics,today=dayKey(Date.now()),end=new Date(Date.parse(today+'T12:00Z')+(Number($('#macro-days').value)-1)*86400000).toISOString().slice(0,10),importance=Number($('#macro-importance').value);
  $('#macro-source-state').textContent=sourceState('economics');
  const key=JSON.stringify([cache.key,cache.updated,cache.error,data.busy,today,end,importance,zone()]);if(key===macroKey)return;macroKey=key;
  const items=cache.items.filter(item=>{const day=item.at?dayKey(item.at):item.date;return day>=today&&day<=end&&item.importance>=importance;});
  let previous='',html='';
  for(const item of items){const day=item.at?dayKey(item.at):item.date;if(day!==previous){html+=`<h3 class="calendar-day">${esc(new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}).format(new Date(day+'T12:00Z')))}</h3>`;previous=day;}
    const impact=item.importance>=3?'Высокая':item.importance===2?'Средняя':'Низкая';
    const value=(v,u)=>v?`${esc(v)}${u?' '+esc(u):''}`:'—';
    html+=`<article class="calendar-event"><div class="calendar-event-time">${item.at?esc(timeLabel(item.at)):'—'}<small>${item.at?'ваше время':'время не указано'}</small></div><div><h3>${esc(item.title)}</h3><div class="calendar-event-meta"><span>${esc(data.countries[item.country]||item.country)}</span><span class="event-impact ${item.importance>=3?'high':''}">${impact} важность</span><span title="Часы источника">${esc(item.date)} ${esc(item.time)} EST</span></div><div class="event-values"><span>Прогноз <strong>${value(item.forecast,item.forecastUnit)}</strong></span><span>Предыдущее <strong>${value(item.prior,item.priorUnit)}</strong></span><span>Факт <strong>${value(item.actual,item.actualUnit)}</strong></span></div></div></article>`;
  }
  const markup=html||`<p class="calendar-empty">${cache.error?'Не удалось получить события.':data.busy?'Загружаем расписание…':!cache.updated?'Календарь пока не загружен.':'В выбранном периоде нет событий с этой важностью. Измените фильтр или период.'}</p>`;
  if(markup!==macroMarkup){$('#macro-list').innerHTML=markup;macroMarkup=markup;}
}
function renderEarnings(){
  const cache=data.cache.earnings,today=dateKey(Date.now(),'Etc/GMT+5');
  const markup=data.settings.watchlist.map(ticker=>{
    const item=cache.items.find(row=>row.ticker===ticker&&row.date>=today);
    if(!item)return `<article class="earnings-row"><strong class="earnings-ticker">${esc(ticker)}</strong><div><h3>Дата пока не сообщена</h3><p>${data.busy?'Загружаем данные…':cache.error?'Источник недоступен.':!cache.updated?'Дождитесь загрузки календаря.':'В полученном расписании на 180 дней нет будущей даты. Это не означает, что отчёта не будет.'}</p></div><div><span class="earnings-status">Нет подтверждённой даты</span></div></article>`;
    const stamp=item.at??Date.parse(item.date+'T12:00Z');
    return `<article class="earnings-row"><strong class="earnings-ticker">${esc(ticker)}</strong><div><h3>${esc(item.title)}</h3><p>${esc(item.period)}</p><p>Источник: ${esc(item.date)} ${esc(item.time||'время не указано')} EST</p></div><div><div class="earnings-date">${esc(item.at?dateLabel(stamp):item.date)}</div><p>${item.at?'Ориентировочно '+esc(timeLabel(stamp))+' · '+esc(zone()):'Время публикации не указано'}</p><span class="earnings-status ${item.confirmed?'confirmed':''}">${item.confirmed?'Дата подтверждена у поставщика':'Предварительно · дата не подтверждена'}</span></div></article>`;
  }).join('');if(markup!==earningsMarkup){$('#earnings-list').innerHTML=markup;earningsMarkup=markup;}$('#earnings-source-state').textContent=sourceState('earnings');
}
function permissionState(){
  const permission='Notification'in window?Notification.permission:'unsupported';
  $('#calendar-notification-state').textContent=permission==='granted'?'Разрешены в браузере. Проверьте, что Windows не скрывает уведомления режимом «Не беспокоить».':permission==='denied'?'Уведомления запрещены для приложения. Разрешите их в настройках сайта Chrome; пока напоминание появится только внутри открытого окна.':permission==='unsupported'?'Браузер не поддерживает уведомления Windows. Напоминания будут внутри открытого окна.':'Разрешите уведомления, чтобы видеть напоминания и при свёрнутом окне.';
  $('#allow-calendar-notifications').disabled=permission==='granted'||permission==='unsupported';
}
function renderOpenings(){
  $('#next-openings').innerHTML=markets.map(m=>{const stamp=nextFirstOpening(m),enabled=data.settings.sessionAlerts&&data.settings.alertMarkets.includes(m.id);return `<section><h3>${esc(m.name)}</h3><p>${stamp?'Следующее основное открытие: '+esc(dateLabel(stamp))+', '+esc(timeLabel(stamp)):'Нет проверенного расписания на этот год'}</p><p>${enabled?'Напоминание за '+data.settings.leadMinutes+' мин.':'Напоминание выключено'}</p></section>`;}).join('');
}
function render(){if(!data)return;if(tab==='economics')renderMacro();else if(tab==='earnings')renderEarnings();else {renderOpenings();permissionState();}$('#calendar-refresh').disabled=data.busy;$('#calendar-updated').textContent=tab==='alerts'?'Открытия рассчитываются локально, без API-запросов.':sourceState(tab);}
async function load(){const request=++serial;try{const next=await api('/api/calendar');if(request!==serial)return;if(!next.settings||!next.cache)throw Error('Нужно обновить сборщик. Запустите RESTART.cmd и обновите окно.');data=next;hydrate();ready(!mutations);render();}catch(error){message(error.message,true);}}
function save(patch,success){if(!data){message('Сначала загрузите календарь кнопкой «Обновить данные».',true);return Promise.resolve();}mutations++;ready(false);const task=saving.then(async()=>{++serial;data=await api('/api/calendar/settings',{...data.settings,...patch});if(patch.watchlist)watchlistDirty=false;if(Object.hasOwn(patch,'sessionAlerts'))alertsDirty=false;hydrate();render();message(success);});saving=task.catch(()=>{});return task.catch(error=>{if(patch.country)$('#macro-country').value=data.settings.country;if(patch.displayZone)$('#calendar-zone').value=data.settings.displayZone;render();message(error.message,true);}).finally(()=>{mutations--;if(!mutations){hydrate();ready(true);}});}
$$('[data-tab]').forEach(button=>button.addEventListener('click',()=>{tab=button.dataset.tab;$$('[data-tab]').forEach(node=>node.setAttribute('aria-pressed',String(node===button)));for(const name of ['economics','earnings','alerts'])$(`#${name}-panel`).hidden=tab!==name;render();}));
$('#macro-country').addEventListener('change',()=>void save({country:$('#macro-country').value},'Страна сохранена. Загружаем её расписание.'));
for(const id of ['macro-importance','macro-days'])$(`#${id}`).addEventListener('change',renderMacro);
$('#calendar-zone').addEventListener('change',()=>{render();void save({displayZone:zone()},'Часовой пояс сохранён.');});
$('#watchlist-form').addEventListener('submit',event=>{event.preventDefault();void save({watchlist:$('#earnings-watchlist').value.split(/[\s,;]+/).map(s=>s.trim().toUpperCase()).filter(Boolean)},'Список компаний сохранён. Обновляем даты отчётов.');});
$('#alerts-form').addEventListener('submit',event=>{event.preventDefault();void save({sessionAlerts:$('#session-alerts-enabled').checked,leadMinutes:Number($('#session-lead').value),alertMarkets:markets.filter(m=>$(`#alert-${m.id}`).checked).map(m=>m.id)},'Настройки напоминаний сохранены.');});
$('#calendar-refresh').addEventListener('click',async()=>{if(!data)return void load();try{++serial;data=await api('/api/calendar/refresh',{});render();message(data.busy?'Обновляем расписание…':'Данные проверялись недавно. Повторное обновление доступно через минуту.');}catch(error){message(error.message,true);}});
$('#allow-calendar-notifications').addEventListener('click',async()=>{try{if(!('Notification'in window))return;const permission=await Notification.requestPermission();permissionState();message(permission==='granted'?'Уведомления разрешены. Можно проверить их кнопкой рядом.':'Уведомления не разрешены. Напоминания останутся внутри окна.',permission!=='granted');}catch{message('Разрешите уведомления в настройках сайта Chrome.',true);}});
$('#test-calendar-notification').addEventListener('click',()=>{toast('Проверка напоминания: это тест, биржа сейчас не открывается.');if('Notification'in window&&Notification.permission==='granted')try{new Notification('News Radar · проверка напоминания',{body:'Это тестовое уведомление. Открытие биржи сейчас не запланировано.',icon:'/favicon.svg',tag:'radar-reminder-test'});}catch{message('Браузер не смог показать уведомление Windows.',true);}else message('Проверка показана внутри окна. Для Windows сначала разрешите уведомления.');});
const reminders=createReminderClient({token,onSession:next=>token=next,onReminder:item=>toast(`${item.title}. ${item.body}`)});
$('#earnings-watchlist').addEventListener('input',()=>{watchlistDirty=true;message('Список изменён. Нажмите «Сохранить список», чтобы применить его.');});$('#alerts-form').addEventListener('input',()=>{alertsDirty=true;message('Напоминания изменены. Нажмите «Сохранить напоминания».');});ready(false);
const events=new EventSource('/api/events');events.addEventListener('calendar',()=>void load());events.addEventListener('reminder',event=>{try{void reminders.handle(JSON.parse(event.data));}catch{}});events.onopen=()=>{if($('#calendar-message').textContent.startsWith('Связь со сборщиком'))message('Связь восстановлена.');void reminders.catchUp();void load();};events.onerror=()=>message('Связь со сборщиком прервана. Переподключимся автоматически.',true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});setInterval(()=>{if(!document.hidden)void load();},60000);void load();
