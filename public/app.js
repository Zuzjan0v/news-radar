import './i18n.js';
import {firstReceived,publicationDelay,formatDuration} from './timing.js';
import {extractTickers,followedSymbols} from './tickers.js';
import {decodeEntities} from './entities.js';
import {CATALOG,ASPECTS,catalogBySymbol} from './catalog.js';
import {parseSummaryRequest,parseLocalInput,localInputValue,validateSummaryRange} from './summary-period.js';
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
let token = $('meta[name="radar-token"]').content;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  feed:'M4 5h16v14H4z M8 9h8 M8 13h8 M8 16h5',
  summary:'M8 3H5v18h14V7l-4-4H8 M14 3v5h5 M8 12h7 M8 16h7',
  calendar:'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h2 M14 14h2 M8 17h2',
  bitcoin:'M9 5v14 M13 3v2 M13 19v2 M7 5h7a3 3 0 0 1 0 6H9 M9 11h6a4 4 0 0 1 0 8H7',
  chart:'M4 3v17h17 M7 14l4-5 4 3 5-7 M17 5h3v3',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M3 12h18 M12 3c5 5 5 13 0 18-5-5-5-13 0-18',
  shield:'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6',
  bolt:'M13 2L4 14h7l-1 8 10-13h-7z',
  building:'M4 21V6h10v15 M14 10h6v11 M8 10h2 M8 14h2 M8 18h2 M17 14h1 M17 18h1',
  plus:'M12 5v14 M5 12h14',
  settings:'M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  lock:'M6 10h12v11H6z M8 10V6a4 4 0 0 1 8 0v4 M12 14v3',
  bell:'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 21h4',
  refresh:'M20 7a9 9 0 1 0 1 7 M20 3v5h-5',
  search:'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  pause:'M8 5v14 M16 5v14',
  play:'M7 4l13 8-13 8z',
  star:'M12 3l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  popout:'M14 3h7v7 M21 3l-9 9 M10 5H4v15h15v-6',
  download:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  trash:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  external:'M14 3h7v7 M21 3l-10 10 M10 5H4v15h15v-6'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.globe}"/></svg>`;
function hydrateIcons(root=document) { root.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML=icon(node.dataset.icon); }); }
hydrateIcons();

let state, view='feed', selectedTopic='', selectedSub='', starred=false, paused=false, pending=0, feedItems=[], feedTotal=0, hours=1, searchTimer, toastTimer, settingsDirty=false, summaryBusy=false;
let lastNotifiedId=0, notificationReady=false;
let arrivalNodes=[],feedCursor=null,liveRefreshTimer=null,liveRefreshRunning=false,liveRefreshAgain=false,liveRefreshFeed=false;
let requestNeedsParse=false;
const popout=location.pathname === '/charts';
if(popout) { document.body.classList.add('popout-mode'); document.title='News Radar — графики'; $('#popout-btn').hidden=true; }

let streamOnly=localStorage.getItem('radar-delivery')==='stream';
$('#stream-only').checked=streamOnly;
let tickerPaused=matchMedia('(prefers-reduced-motion: reduce)').matches || localStorage.getItem('radar-ticker-pause') === '1';
let audio;
// Alert preferences (local to this window): scope priority|attention|off, sound id, volume 0..100.
const alertPrefs={scope:localStorage.getItem('radar-alert-scope')||(localStorage.getItem('radar-sound')==='1'?'attention':'priority'),sound:localStorage.getItem('radar-sound-id')||'chime',volume:Number(localStorage.getItem('radar-sound-volume')??100),soundOn:localStorage.getItem('radar-sound')!=='0'};

const time = date => new Date(date).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
const dateTime = date => new Date(date).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const summaryTime=date=>new Date(date).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
function age(date) { const minutes=Math.floor((Date.now()-date)/60000); return minutes<1 ? 'только что' : minutes<60 ? `${minutes} мин назад` : minutes<1440 ? `${Math.floor(minutes/60)} ч назад` : dateTime(date); }
function toast(message) { clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,6000); }
async function api(path, data) {
  const response=await fetch(path,data === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json','X-Radar-Token':token},body:JSON.stringify(data)});
  const result=await response.json(); if(!response.ok) throw new Error(result.error || 'Ошибка подключения'); return result;
}
function readableColor(color) {
  let values=color.match(/[a-f\d]{2}/gi)?.map(c=>parseInt(c,16)) || [166,176,186];
  const luminance = rgb => rgb.map(x=>x/255).map(x=>x<=.04045 ? x/12.92 : ((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
  for(let i=0;i<12 && (luminance(values)+.05)/(.011+.05)<4.5;i++) values=values.map(x=>Math.round(x+(255-x)*.15));
  return `rgb(${values.join(',')})`;
}
const topicInfo = id => state.config.topics.find(x=>x.id===id);
function topicTag(tag) { const t=topicInfo(tag.id); return t ? `<span class="topic-tag" style="color:${readableColor(t.color)}"><span class="tag-dot"></span>${esc(t.name)}</span>` : ''; }
function empty(title,text,kind='feed') { return `<div class="empty-state"><span class="empty-icon">${icon(kind)}</span><h2>${esc(title)}</h2><p>${esc(text)}</p></div>`; }

function renderNavigation() {
  $('#nav-count').textContent=state.total;
  const topicButtons=state.config.topics.map(t=>`<button class="topic-button ${selectedTopic===t.id && !selectedSub ? 'active':''}" data-topic="${esc(t.id)}" title="${esc(t.name)}"><span class="topic-glyph" style="color:${readableColor(t.color)}">${icon(t.icon)}</span><span class="topic-label">${esc(t.name)}</span></button>${selectedTopic===t.id ? t.children.map(c=>`<button class="topic-button subtopic-button ${selectedSub===c.name?'active':''}" data-topic="${esc(t.id)}" data-sub="${esc(c.name)}">${esc(c.name)}</button>`).join(''):''}`).join('');
  $('#topic-nav').innerHTML=topicButtons;
  $('#feed-filters').innerHTML=`<button data-topic="" class="chip ${!selectedTopic?'active':''}" aria-pressed="${!selectedTopic}">Все новости</button><button data-topic="assets" class="chip assets-chip ${selectedTopic==='assets'?'active':''}" aria-pressed="${selectedTopic==='assets'}">Мои активы</button><button data-topic="priority" class="chip priority-chip ${selectedTopic==='priority'?'active':''}" aria-pressed="${selectedTopic==='priority'}">Приоритет</button><button data-topic="tracked" class="chip ${selectedTopic==='tracked'?'active':''}" aria-pressed="${selectedTopic==='tracked'}">Мои темы</button>`+state.config.topics.map(t=>`<button data-topic="${esc(t.id)}" class="chip ${selectedTopic===t.id?'active':''}" aria-pressed="${selectedTopic===t.id}"><span class="dot" style="background:${esc(t.color)}"></span>${esc(t.name)}</button>`).join('');
  const current=topicInfo(selectedTopic);
  if(current?.children.length) $('#feed-filters').insertAdjacentHTML('beforeend',`<div class="subtopic-chips">${current.children.map(c=>`<button class="chip ${selectedSub===c.name?'active':''}" data-topic="${esc(current.id)}" data-sub="${esc(c.name)}" aria-pressed="${selectedSub===c.name}">${esc(c.name)}</button>`).join('')}</div>`);
  const summarySelected=$('#summary-topic').value;
  const followed=(state.config.watchlist||[]).map(e=>`<option value="asset:${esc(e.symbol)}">${esc(e.symbol)}${catalogBySymbol.get(e.symbol)?' · '+esc(catalogBySymbol.get(e.symbol).name):''}</option>`).join('');
  $('#summary-topic').innerHTML='<option value="">Все темы</option>'+(followed?`<optgroup label="Мои активы — сводка по одному">${followed}</optgroup>`:'')+`<optgroup label="Темы">`+state.config.topics.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')+'</optgroup>';
  if([...$('#summary-topic').options].some(o=>o.value===summarySelected)) $('#summary-topic').value=summarySelected;
  $('#summary-ai').disabled=!state.config.ollamaModel;
  $('#ai-hint').textContent=state.config.ollamaModel ? `(${state.config.ollamaModel})` : '(не настроен)';
  updateSummarySelection();
}
function renderStatus() {
  if(!state) return;
  const sources=state.config.sources.filter(s=>s.enabled);
  const okay=sources.filter(s=>state.statuses[s.id]?.ok).length;
  const failures=sources.filter(s=>state.statuses[s.id]?.ok===false).length;
  $('#connection-dot').className=`status-dot ${failures?'warning':okay?'online':''}`;
  $('#connection-text').textContent=state.polling ? 'Проверка источников…' : sources.length ? `${okay} из ${sources.length} источников подключены` : 'Источники отключены';
  if(state.stream?.phase==='connected') {
    $('#connection-dot').className=`status-dot ${state.stream.lastNewsAt?'online':'warning'}`;$('#connection-text').textContent=state.stream.lastNewsAt?'Benzinga · новости поступают':'Benzinga · ждём первую новость';
  }
  $('#source-statuses').innerHTML=state.config.sources.map(s=>{
    const status=state.statuses[s.id];
    const label=!s.enabled?'Выключен':!status?'Подключение…':status.ok?`Проверен ${time(status.checked)}`:'Повторим позже';
    return `<div class="source-status" title="${esc(status?.error || s.url)}"><span><span class="status-dot ${s.enabled?(status?.ok?'online':status?'warning':''):''}"></span>${esc(s.name)}</span><span class="source-result ${s.enabled && status?.ok===false?'error':''}">${esc(label)}</span></div>`;
  }).join('');
  const streamState=state.stream || {};
  const apiFeed=state.apiFeed || {};
  const apiLive=Boolean(apiFeed.enabled && apiFeed.ok);
  const apiText=!apiFeed.enabled?(apiFeed.message || 'резерв News API выключен').replace(/\.$/,''):apiLive?`News API отвечает, новых записей за запуск — ${apiFeed.receivedCount || 0}${apiFeed.lastNewsAt?', последняя '+dateTime(apiFeed.lastNewsAt):''}`:(apiFeed.message || 'News API ещё не проверялся');

  const freeMode=!streamState.enabled;
  const live=streamState.phase==='connected';
  const warning=freeMode&&!apiLive?sources.length>0 && okay===0:!(live&&streamState.lastNewsAt&&streamState.lastDelayMs<=60000) && !(apiLive&&apiFeed.lastNewsAt);
  const labels={needs_key:'Быстрый поток не подключён',disabled:'Поток выключен',connecting:'Подключаем поток Benzinga…',reconnecting:'Поток прерван — переподключение',connected:'Benzinga · постоянный поток новостей'};
  const label=apiLive&&!(live&&streamState.lastNewsAt)?`Benzinga · резервный News API (опрос раз в ${state.config.apiInterval||30} с)`:freeMode?'Бесплатный режим · RSS':live&&!streamState.lastNewsAt?'Benzinga · связь есть, новости ещё не получены':labels[streamState.phase] || 'Поток не подключён';
  const delay=streamState.lastDelayMs===null || streamState.lastDelayMs===undefined?'Задержка ещё не измерена.':`Последняя доставка: ${(streamState.lastDelayMs/1000).toLocaleString('ru-RU',{maximumFractionDigits:1})} с.${streamState.lastDelayMs>60000?' Превышены 60 секунд.':''}`;
  const detail=apiLive&&!(live&&streamState.lastNewsAt)?`Это опрос, а не поток: к задержке поставщика добавляется до ${state.config.apiInterval||30} с. ${apiText}. ${apiFeed.message || ''} WebSocket: ${live?'связь есть, событий '+(streamState.receivedCount||0):'не подключён'}.`:freeMode?`Проверяем сайты каждые ${state.config.interval} с. RSS может публиковаться с опозданием; при запуске загружаются и старые статьи.`:live&&!streamState.lastNewsAt?'Соединение установлено, но доставка новостей пока не подтверждена. В ленте могут быть RSS. Проверьте, что у ключа есть доступ к News Stream.':live?`${delay} Получено событий: ${streamState.receivedCount}. Скорость публикации зависит от поставщика.`:streamState.phase==='needs_key'?'Для Benzinga нужен ключ News Stream. Сейчас доступны RSS с проверкой по расписанию.':`${streamState.credentialError || streamState.message || 'Проверьте настройки потока.'} RSS остаются доступны.`;
  $('#stream-alert').className=`stream-alert ${warning?'warning':'live'}`;
  $('#stream-alert').innerHTML=`<strong>${icon(freeMode?'globe':warning?'bell':'bolt')} ${esc(label)}</strong><p>${esc(detail)} <a href="#settings" id="connect-stream-link">${freeMode?'Подключить быстрый поток Benzinga':'Открыть настройки потока'}</a></p>`;
  $('#connect-stream-link')?.addEventListener('click',event=>{event.preventDefault();location.hash='settings';route();$('#settings-delivery').open=true;const section=$('#optional-stream');if(section){section.open=true;section.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}});
  $('#stream-settings-state').textContent=`${label}. ${streamState.hasKey?'Ключ сохранён.':'Ключ не добавлен.'} Новостей / обновлений за этот запуск: ${streamState.receivedCount || 0}. ${streamState.lastNewsAt?'Последнее получение: '+dateTime(streamState.lastNewsAt)+'.':''} ${streamState.credentialError || ''}`;
  const diagnostics=$('#delivery-diagnostics');if(diagnostics)diagnostics.textContent=`RSS: ${okay} из ${sources.length} источников отвечают. Проверка каждые ${state.config.interval} с. Benzinga WebSocket: ${live?'соединение установлено':'не подключён'}, новостей за запуск — ${streamState.receivedCount || 0}, служебных сообщений — ${streamState.serviceCount || 0}${streamState.lastService?' (последнее: '+streamState.lastService+')':''}. Benzinga News API: ${apiText}. ${streamState.lastNewsAt?'Последняя новость: '+dateTime(streamState.lastNewsAt)+'.':'Потоковых новостей за этот запуск ещё не было.'}`;
  $('#live-feed-state').innerHTML=`<span class="status-dot ${paused?'warning':'online'}"></span>${paused?'На паузе, сбор продолжается':'Обновляется сама'}`;
  if(!freeMode || streamState.hasKey)$('#source-statuses').insertAdjacentHTML('afterbegin',`<div class="source-status"><span><span class="status-dot ${live?'online':'warning'}"></span>Benzinga · WebSocket</span><span class="source-result ${live?'':'error'}">${live?'Подключён':streamState.hasKey?'Не подключён':'Нет ключа'}</span></div>`);
  if(streamState.hasKey)$('#source-statuses').insertAdjacentHTML('afterbegin',`<div class="source-status" title="${esc(apiFeed.message || '')}"><span><span class="status-dot ${apiLive?'online':apiFeed.enabled?'warning':''}"></span>Benzinga · News API</span><span class="source-result ${apiFeed.enabled&&!apiLive&&apiFeed.checked?'error':''}">${!apiFeed.enabled?'Выключен':apiLive?'Проверен '+time(apiFeed.checked):apiFeed.checked?'Повторим позже':'Ожидает'}</span></div>`);
  $('#delete-stream-key').disabled=!streamState.hasKey || streamState.credentialSource==='environment';
  $('#save-stream-key').disabled=streamState.credentialSource==='environment';
  $('#stream-only').parentElement.querySelector('span').textContent=streamOnly?'RSS скрыты':'Сейчас также показаны RSS';
  $('#last-update').textContent=`Проверка каждые ${state.config.interval} с · RSS зависит от скорости публикации источника`;
  $('#refresh-btn').disabled=state.polling;
}
async function loadState() { state=await api('/api/state'); renderStatus(); renderKeyed(); renderSourceHealth(); }

// One news item, reader style: a quiet meta line, the headline, a short excerpt; tools appear on hover/focus.
// Delivery timing is one short note; the full breakdown lives in its tooltip.
// Clock time with seconds for today; earlier days also get the date.
// Time since arrival, compact: seconds only within the first hour.
function since(ms){const t=Math.max(0,Math.floor(ms/1000)),d=Math.floor(t/86400),h=Math.floor(t%86400/3600),m=Math.floor(t%3600/60),sec=t%60;return d?`${d} д ${h} ч`:h?`${h} ч ${m} мин`:m?`${m} мин ${sec} с`:`${sec} с`;}
function when(stamp){const date=new Date(stamp),today=new Date();const time=date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});return date.toDateString()===today.toDateString()?time:`${date.toLocaleDateString('ru-RU',{day:'numeric',month:'short'})}, ${time}`;}
// Other sources of the same story: who had it first, who later.
function relatedBlock(item){
  if(!item.related?.length)return '';
  const all=[{source:item.source,url:item.url,first_received:firstReceived(item),transport:item.transport},...item.related].sort((a,b)=>a.first_received-b.first_received);
  const t=stamp=>new Date(stamp).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const n=item.related.length,word=n===1?'источник':n<5?'источника':'источников';
  return `<details class="related"><summary>Ещё ${n} ${word} · первым: ${esc(all[0].source)}</summary><ol>${all.map((r,i)=>`<li><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.source)}</a> <span>${t(r.first_received)}${i?` · +${esc(since(r.first_received-all[0].first_received))}`:' · первым'}</span></li>`).join('')}</ol></details>`;
}
function story(raw) {
  // Older rows were saved before full entity decoding; decode for display (esc() still applies).
  const item={...raw,title:decodeEntities(raw.title),description:decodeEntities(raw.description||'')};
  const topic=topicInfo(item.tags[0]?.id);
  const priority=item.priorities?.length>0;
  const blink=priority && state.config.flashPriority && Date.now()-item.received<120000 && Date.now()-item.published<600000;
  const seconds=stamp=>new Date(stamp).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const appeared=firstReceived(item),lag=publicationDelay(item);
  const realtime=item.transport==='stream'||item.transport==='api';
  const via=item.transport==='api'?'Benzinga News API':item.transport==='stream'?'Benzinga, поток':'RSS';
  const detail=[`Источник доставки: ${via}${item.provider_action==='updated'?' (обновление)':''}`,item.published_known?`Опубликовано: ${seconds(item.published)}`:'Время публикации источник не передал',realtime&&item.event_time&&item.provider_action==='updated'?`Обновлено: ${seconds(item.event_time)}`:'',`Появилось в приложении: ${seconds(appeared)}`].filter(Boolean).join('\n');
  const late=lag!==null&&lag>60000;
  const note=lag===null?'время публикации неизвестно':`через ${formatDuration(lag)}`;
  const clock=new Date(item.published).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  const channel=item.transport==='api'?'News API':item.transport==='stream'?'поток':'RSS';
  // Every topic with its matched subtopics, then tickers named in the text (click = search by ticker).
  const topics=item.tags.slice(0,3).map(tag=>{const t=topicInfo(tag.id);if(!t)return '';return `<span class="topic-mark" style="--topic:${readableColor(t.color)}">${esc(t.name)}${tag.children?.length?`<span class="topic-sub">${esc(tag.children.slice(0,2).join(', '))}</span>`:''}</span>`;}).join('');
  // Provider-tagged tickers (Benzinga) first — they are exact; then ones recognised in the text.
  const tagged=String(item.symbols||'').split(',').filter(Boolean);
  const tickers=[...new Set([...tagged,...extractTickers(`${item.title} ${item.description}`,followedSymbols([...(state.config.ticker||[]),...(state.config.charts||[])]))])].slice(0,6);
  const tickerChips=tickers.map(symbol=>`<button type="button" class="ticker-chip${tagged.includes(symbol)?' tagged':''}" data-ticker="${esc(symbol)}" title="Показать новости с ${esc(symbol)}">${esc(symbol)}</button>`).join('');
  const long=(item.description||'').length>230;
  // Delay in words people read at a glance: fast / normal / slow, or an old article the source listed late.
  const speed=lag===null?'':lag<=60000?'fast':lag<=15*60000?'normal':lag<=6*3600000?'slow':'archive';
  const lagText=lag===null?'':speed==='archive'?`старая статья: вышла за ${since(lag)} до получения`:`через ${formatDuration(lag)} после выхода`;
  // Priority words: drop ones contained in a longer match (powell inside jerome powell), tickers in capitals.
  const nice=word=>/^[a-z]{2,5}$/.test(word)?word.toUpperCase():word.replace(/(^|\s)\p{L}/gu,m=>m.toUpperCase());
  const unique=[...new Map((item.priorities||[]).map(word=>[word.toLocaleLowerCase(),word])).keys()];
  const priorityWords=unique.filter(word=>!unique.some(other=>other!==word&&other.length>word.length&&other.includes(word))).map(nice).slice(0,4);
  // Reading part (headline, text) and an info side (times, source, tags). On wide screens the side sits
  // to the right; on narrow screens .news-side uses display:contents and everything stacks.
  return `<article class="news-item ${priority?'priority-news':''}" data-id="${item.id}">
${priority?`<p class="priority-badge ${blink?'priority-blink':''}"><span class="badge-label">Приоритет</span> ${priorityWords.map(esc).join(', ')}</p>`:''}
<h2><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a></h2>
${item.description?`<p class="news-excerpt">${esc(item.description)}</p>${long?'<button type="button" class="text-action read-more" aria-expanded="false">Читать дальше</button>':''}`:''}
<div class="translation-result" hidden></div>
<div class="news-side">
<dl class="news-times">
<div class="time-cell"><dt>Вышла в мире</dt><dd>${item.published_known?`<time datetime="${new Date(item.published).toISOString()}">${esc(when(item.published))}</time>`:'<span class="unknown">источник не сообщил</span>'}</dd></div>
<div class="time-cell"><dt>Появилась у меня</dt><dd><time datetime="${new Date(appeared).toISOString()}">${esc(when(appeared))}</time></dd>${lagText?`<dd class="lag ${speed}">${esc(lagText)}</dd>`:''}${lag===null?'':`<dd class="lag-bar ${speed}" style="--fill:${Math.min(1,lag/60000).toFixed(3)}" title="Шкала до 60 секунд" aria-hidden="true"><span></span></dd>`}</div>
<div class="time-cell" data-arrived="${appeared}"><dt>У меня уже</dt><dd><strong>${esc(since(Date.now()-appeared))}</strong></dd></div>
</dl>
<div class="price-moves" data-moves="${item.id}" aria-live="polite"></div>
${relatedBlock(item)}
${topics||tickerChips?`<div class="news-tags">${topics}${tickerChips}</div>`:''}
<div class="news-meta"><span class="source-name">${esc(item.source)}</span><span class="channel" title="${esc(detail)}">${esc(channel)}</span></div>
<div class="news-actions"><button type="button" class="text-action" data-translate="ru">На русский</button><button type="button" class="text-action" data-translate="de">Auf Deutsch</button><button type="button" class="text-action" data-original hidden>Оригинал</button><span class="actions-spacer"></span><button class="icon-button bookmark" data-id="${item.id}" aria-label="${item.starred?'Убрать из избранного':'Добавить в избранное'}" aria-pressed="${item.starred}">${icon('star')}</button><a class="icon-button" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Открыть оригинал новости">${icon('external')}</a></div>
</div>
</article>`;
}
function feedParams(append=false) { const params=new URLSearchParams({topic:selectedTopic,sub:selectedSub,q:$('#search').value.trim(),starred:starred?'1':'0',delivery:streamOnly?'stream':''});if(append && feedCursor)params.set('cursor',feedCursor);return params; }
let feedRequest=0;
const storySignatures=new WeakMap();
function reconcileStories(items,append=false) {
  const list=$('#feed-list'),existing=new Map([...list.querySelectorAll('.news-item')].map(node=>[Number(node.dataset.id),node]));
  const hadStories=existing.size>0;
  const anchor=scrollY>240?[...existing.values()].find(node=>node.getBoundingClientRect().bottom>0):null;
  const anchorTop=anchor?.getBoundingClientRect().top;
  if(!hadStories)list.replaceChildren();
  const keep=new Set();
  items.forEach((item,index)=>{
    const signature=JSON.stringify(item);let node=existing.get(item.id);
    if(!node||storySignatures.get(node)!==signature){
      const template=document.createElement('template');template.innerHTML=story(item);const next=template.content.firstElementChild;
      storySignatures.set(next,signature);
      if(node){const grew=(node.querySelector('.news-excerpt')?.textContent||'').length<(next.querySelector('.news-excerpt')?.textContent||'').length;node.replaceWith(next);node=next;if(grew){node.classList.add('news-refreshed');node.addEventListener('animationend',()=>node.classList.remove('news-refreshed'),{once:true});}}
      else {node=next;if(hadStories&&!append&&Date.now()-(firstReceived(item)||0)<120000){node.classList.add('news-enter');node.addEventListener('animationend',()=>node.classList.remove('news-enter'),{once:true});}
        // First paint: the top stories settle in one gentle cascade (skipped with reduced motion via CSS).
        else if(!hadStories&&!append&&index<8){node.classList.add('news-first');node.style.setProperty('--i',index);node.addEventListener('animationend',()=>node.classList.remove('news-first'),{once:true});}}
    }
    keep.add(node);if(list.children[index]!==node)list.insertBefore(node,list.children[index]||null);
  });
  for(const child of [...list.children])if(!keep.has(child))child.remove();
  const currentAnchor=anchor?[...keep].find(node=>node.dataset.id===anchor.dataset.id):null;
  if(currentAnchor?.isConnected)window.scrollBy(0,currentAnchor.getBoundingClientRect().top-anchorTop);
}
async function loadFeed(append=false,seed=null,live=false) {
  const request=++feedRequest;
  try {
    const result=seed || await api(`/api/news?${feedParams(append)}`);
    const oldTail=live && (scrollY>240 || feedItems.length>20)?feedItems.at(-1):null;
    if(oldTail && !append) {
      const reached=row=>row.received<oldTail.received || row.received===oldTail.received&&row.id<=oldTail.id;
      let cursor=result.nextCursor,hasMore=result.hasMore;
      while(result.items.length && !reached(result.items.at(-1)) && hasMore) {
        if(request!==feedRequest)return;
        const params=feedParams();params.set('cursor',cursor);
        const next=await api(`/api/news?${params}`);
        const seen=new Set(result.items.map(item=>item.id));result.items.push(...next.items.filter(item=>!seen.has(item.id)));
        if(!next.items.length || next.nextCursor===cursor)break;
        cursor=next.nextCursor;hasMore=next.hasMore;
      }
      const boundary=result.items.findIndex(reached);if(boundary>=0)result.items=result.items.slice(0,boundary+1);
      const tail=result.items.at(-1);result.nextCursor=tail?`${tail.received}:${tail.id}`:null;result.hasMore=result.total>result.items.length;
    }
    if(request!==feedRequest) return;
    const incoming=append?result.items.filter(item=>!feedItems.some(existing=>existing.id===item.id)):result.items;
    feedItems=append?[...feedItems,...incoming]:incoming;feedTotal=result.total;feedCursor=result.nextCursor;
    if(feedItems.length) {
      reconcileStories(feedItems,append);
    } else $('#feed-list').innerHTML=empty(starred?'В избранном пока пусто':streamOnly?'Потоковых новостей пока нет':selectedTopic || $('#search').value?'Совпадений пока нет':'Ждём первые новости',starred?'Нажмите на звёздочку у новости, чтобы сохранить её.':streamOnly?'Проверьте подключение Benzinga в настройках. Снимите флажок «Только потоковые новости», чтобы увидеть RSS.':selectedTopic || $('#search').value?'Попробуйте другую тему или поисковый запрос. Ключевые слова можно изменить в настройках.':'Источники проверяются в фоне. Статус подключения виден в панели источников.');
    const name=topicInfo(selectedTopic)?.name || (selectedTopic==='priority'?'Приоритет':selectedTopic==='assets'?'Мои активы':selectedTopic==='tracked'?'Мои темы':'Все темы');
    $('#feed-caption').textContent=`${name}${selectedSub?' / '+selectedSub:''} · ${feedTotal} новостей${starred?' · Избранное':''}${streamOnly?' · Только поток':''}`;
    $('#load-more').hidden=!result.hasMore;
    if(!append)void loadWatch();
    setTimeout(()=>void loadMoves(),300);
    arrivalNodes=$$('[data-arrived]');
  } catch(e) { if(request!==feedRequest)return;$('#feed-list').innerHTML=empty('Нет связи с приложением',`${e.message}. Проверьте, запущен ли START.cmd.`); }
}
function selectTopic(topic,sub='') { selectedTopic=topic;selectedSub=sub;location.hash='feed';renderNavigation();void loadFeed(); }
function route() {
  const target=location.hash.slice(1);view=['feed','summary','settings'].includes(target)?target:'feed';
  for(const name of ['feed','summary','settings']) $(`#${name}-view`).hidden=view!==name;
  $$('[data-view]').forEach(el=>{el.classList.toggle('active',el.dataset.view===view);if(el.dataset.view===view)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');});
  if(view==='settings' && state && !settingsDirty) renderSettings();
}

// Keep all form controls mounted; native validation can reveal a collapsed group.
const settingSections=[...$('#settings-form').children].filter(node=>node.classList.contains('settings-section'));
const settingsGroups=[
  {id:'assets',title:'Мои активы и сигналы',hint:'Слова и тикеры, которые важны, и как о них предупреждать',sections:[9,0,8]},
  {id:'topics',title:'Темы',hint:'Как раскладывать новости по темам',sections:[1]},
  {id:'delivery',title:'Источники',hint:'Откуда приходят новости и как быстро',sections:[10,7,2]},
  {id:'markets',title:'Графики',hint:'Бегущая строка и три графика TradingView',sections:[3,4]},
  {id:'extras',title:'Перевод и данные',hint:'Локальный ИИ, сводки и резервная копия',sections:[5,6]}
];
for(const group of settingsGroups){
  const details=document.createElement('details');details.className='settings-group';details.id=`settings-${group.id}`;details.open=group.id==='reading';
  details.innerHTML=`<summary><span><strong>${group.title}</strong><small>${group.hint}</small></span>${icon('plus')}</summary><div class="settings-group-body"></div>`;
  const body=details.querySelector('.settings-group-body');
  if(group.id==='delivery')body.innerHTML='<section class="delivery-check"><h2>Что происходит сейчас</h2><p id="delivery-diagnostics" class="help"></p><p class="help">Лента получает события от сборщика сразу. Если вы нажали «Пауза ленты», новости продолжают сохраняться, а показ приостановлен.</p><div class="delivery-stats"><div class="delivery-stats-head"><h3>Задержка по источникам</h3><label class="sr-only" for="delivery-period">Период</label><select id="delivery-period"><option value="24">За сутки</option><option value="168">За неделю</option></select></div><div id="delivery-table" aria-live="polite"><p class="help">Откройте раздел, чтобы посчитать.</p></div><p class="help">От публикации у источника до первого появления в приложении. Учтены только статьи, опубликованные при работающем приложении и с настоящим временем публикации; старые статьи, загруженные при запуске, не считаются. У RSS время публикации — то, что указал сайт.</p></div></section>';
  group.sections.forEach(index=>body.append(settingSections[index]));$('#settings-form').insertBefore(details,$('.save-bar'));
}
// Delivery delay table: computed by the collector from the database, refreshed at most once a minute while visible.
const duration=ms=>{const s=Math.round(ms/1000);if(s<60)return `${s} с`;const m=Math.round(s/60);if(m<60)return `${m} мин`;return `${Math.floor(m/60)} ч ${m%60} мин`;};
let deliveryLoaded=0;
async function loadDelivery(force=false){
  const group=$('#settings-delivery');if(!group?.open || (!force && Date.now()-deliveryLoaded<60000))return;
  deliveryLoaded=Date.now();const box=$('#delivery-table');
  try{
    const data=await api(`/api/delivery?hours=${$('#delivery-period').value}`);
    if(!data.sources.length){box.innerHTML='<p class="help">Пока нет статей, опубликованных во время работы приложения. Оставьте его работать — таблица заполнится.</p>';return;}
    const rows=data.sources.map(x=>`<tr><th scope="row">${esc(x.name)}</th><td>${x.count}</td><td>${esc(duration(x.median))}</td><td>${esc(duration(x.p90))}</td><td>${esc(duration(x.max))}</td><td class="${x.withinMinute/x.count>=0.9?'good':x.withinMinute/x.count<0.5?'bad':''}">${Math.round(100*x.withinMinute/x.count)}%</td></tr>`).join('');
    const skew=data.sources.filter(x=>x.clockAhead).map(x=>`${x.name}: ${x.clockAhead}`).join(', ');
    box.innerHTML=`<div class="table-scroll"><table class="delivery-table"><thead><tr><th scope="col">Источник</th><th scope="col">Статей</th><th scope="col">Обычно</th><th scope="col">9 из 10 быстрее</th><th scope="col">Худшая</th><th scope="col">До 60 с</th></tr></thead><tbody>${rows}</tbody></table></div><p class="help">Приложение работало ${Math.round(data.coverage*100)}% выбранного периода.${skew?' Время публикации позже получения (часы источника спешат), считается как 0: '+esc(skew)+'.':''}</p>`;
  }catch(error){box.innerHTML=`<p class="help error">${esc(error.message)}</p>`;}
}
$('#settings-delivery').addEventListener('toggle',()=>void loadDelivery(true));
$('#delivery-period').addEventListener('change',()=>void loadDelivery(true));
$$('[data-settings-target]').forEach(button=>button.addEventListener('click',()=>{const group=$(`#settings-${button.dataset.settingsTarget}`);group.open=true;group.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});group.querySelector('summary').focus();}));
$('#settings-form').addEventListener('invalid',event=>{let parent=event.target.parentElement;while(parent){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement;}},true);

function widgetFrame(type,settings,title) {
  const iframe=document.createElement('iframe');iframe.title=title;iframe.lang='ru';iframe.referrerPolicy='no-referrer';
  iframe.loading=popout?'eager':'lazy';
  iframe.src=`https://s.tradingview.com/embed-widget/${type}/?locale=ru#${encodeURIComponent(JSON.stringify({...settings,locale:'ru','page-uri':location.origin}))}`;
  iframe.setAttribute('allow','fullscreen');return iframe;
}
let chartSignature='',tickerSignature='';
function renderWidgets(force=false) {
  const chartsKey=JSON.stringify(state.config.charts);
  if(force || chartSignature!==chartsKey) {
  chartSignature=chartsKey;
  $('#charts').replaceChildren();
  state.config.charts.forEach((symbol,index)=>{
    const card=document.createElement('section');card.className='chart-card';card.setAttribute('aria-label',`${symbol}, 15-минутный график`);
    card.innerHTML=`<div class="chart-card-header"><strong>${esc(symbol)}</strong><span>15 мин</span></div><div class="chart-frame"><span class="widget-loading">Подключаем TradingView…</span></div><a class="widget-link" href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}" target="_blank" rel="noopener noreferrer">График ${esc(symbol.split(':')[1])} от TradingView ↗</a>`;
    const iframe=widgetFrame('advanced-chart',{autosize:true,symbol,interval:'15',timezone:'Etc/UTC',theme:'dark',style:'1',allow_symbol_change:true,save_image:false,hide_side_toolbar:true,hide_top_toolbar:true,hide_legend:false,hide_volume:true,backgroundColor:'#171c20',gridColor:'rgba(166,176,186,0.06)',support_host:'https://www.tradingview.com'},`TradingView: ${symbol} — свечи 15 минут`);
    iframe.addEventListener('load',()=>card.querySelector('.widget-loading').hidden=true);
    card.querySelector('.chart-frame').append(iframe);$('#charts').append(card);
  });
  }
  const tickerKey=JSON.stringify([state.config.ticker,tickerPaused]);
  if(!popout && (force || tickerSignature!==tickerKey)) {
    tickerSignature=tickerKey;
    $('#ticker-widget').replaceChildren();
    const frame=widgetFrame(tickerPaused?'tickers':'ticker-tape',{symbols:state.config.ticker.map(s=>({proName:s,title:s.split(':')[1]})),showSymbolLogo:true,colorTheme:'dark',isTransparent:false,displayMode:'regular',width:'100%',height:58},'TradingView: цены и изменение инструментов');
    $('#ticker-widget').append(frame);
    const credit=document.createElement('a');credit.className='ticker-credit';credit.href='https://www.tradingview.com/';credit.target='_blank';credit.rel='noopener noreferrer';credit.textContent='Котировки от TradingView';$('#ticker-widget').append(credit);
    $('#ticker-pause').setAttribute('aria-pressed',String(tickerPaused));$('#ticker-pause').setAttribute('aria-label',tickerPaused?'Включить бегущую строку котировок':'Остановить движение котировок');$('#ticker-pause').innerHTML=icon(tickerPaused?'play':'pause');
  }
}

function topicEditor(t) {
  return `<div class="topic-editor" data-topic-id="${esc(t.id)}"><div class="editor-heading"><strong>Тема</strong><button type="button" class="icon-button delete-button delete-topic" aria-label="Удалить тему">${icon('trash')}</button></div><div class="editor-grid"><label>Название<input class="topic-name" value="${esc(t.name)}" maxlength="70" required></label><label>Цвет<input type="color" class="topic-color" value="${esc(t.color)}"></label><label>Иконка<select class="topic-icon">${[['bitcoin','Крипто'],['chart','Акции'],['globe','Мир'],['shield','Правила'],['bolt','События'],['building','Компании']].map(([value,label])=>`<option value="${value}" ${t.icon===value?'selected':''}>${label}</option>`).join('')}</select></label></div><label>Ключевые слова<textarea class="topic-keywords" rows="2" placeholder="bitcoin, btc, биткоин">${esc(t.keywords)}</textarea></label><label>Исключить слова<input class="topic-exclude" value="${esc(t.exclude)}" placeholder="реклама, sponsored"></label><div class="children-editor">${t.children.map(childEditor).join('')}</div><button type="button" class="text-button add-child">+ Добавить подтему</button></div>`;
}
function childEditor(c) { return `<div class="child-row"><label>Подтема<input class="child-name" value="${esc(c.name)}" maxlength="70" required></label><label>Ключевые слова<input class="child-keywords" value="${esc(c.keywords)}" required></label><button type="button" class="icon-button delete-button delete-child" aria-label="Удалить подтему">${icon('trash')}</button></div>`; }
function sourceEditor(s) { const fresh=!s.name; return `<div class="source-editor" data-source-id="${esc(s.id)}"><div class="source-row"><label class="switch" title="Включить или выключить источник"><input type="checkbox" class="source-enabled" ${s.enabled?'checked':''}><span class="switch-track" aria-hidden="true"></span><span class="sr-only">Включён</span></label><span class="source-title">${esc(s.name||'Новый источник')}</span><span class="source-health" data-health="${esc(s.id)}"></span><button type="button" class="icon-button edit-source" aria-expanded="${fresh}" aria-label="Изменить ${esc(s.name||'источник')}" title="Изменить название или адрес">${icon('settings')}</button><button type="button" class="icon-button delete-button delete-source" aria-label="Удалить источник ${esc(s.name)}">${icon('trash')}</button></div><div class="source-edit"${fresh?'':' hidden'}><label>Название<input class="source-name-input" value="${esc(s.name)}" required maxlength="70"></label><label>HTTPS-адрес RSS<input type="url" class="source-url" value="${esc(s.url)}" required placeholder="https://example.com/rss"></label></div></div>`; }
function renderSettings() {
  $('#topic-editors').innerHTML=state.config.topics.map(topicEditor).join('');
  $('#source-editors').innerHTML=state.config.sources.map(sourceEditor).join('');
  $('#poll-interval').value=state.config.interval;
  $('#stream-enabled').checked=state.config.streamEnabled;
  $('#api-fallback').checked=state.config.apiFallback!==false;
  $('#api-interval').value=String(state.config.apiInterval||30);
  const limits=state.apiFeed?.rateLimit;$('#api-limits').textContent=limits?`Лимит ключа по ответу Benzinga: ${limits.perSecond||'?'} запросов в секунду, ${limits.perMinute} в минуту; суточная квота в ответах не сообщается.`:'';
  $('#stream-key').placeholder=state.stream?.hasKey?'Ключ сохранён. Введите новый для замены.':'Вставьте ключ здесь — не в чат';
  $('#priority-keywords').value=state.config.priorityKeywords || '';
  watchEntries=new Map((state.config.watchlist||[]).map(e=>[e.symbol,{...e,aspects:[...e.aspects]}]));renderWatchCatalog();
  $('#priority-flash').checked=Boolean(state.config.flashPriority);
  $('#ticker-symbols').value=state.config.ticker.join('\n');
  state.config.charts.forEach((s,i)=>$(`#chart-${i}`).value=s);
  $('#ollama-model').value=state.config.ollamaModel;renderAlertSettings();renderKeyed();renderSourceHealth();
}
// «Мои активы»: catalog with search; a followed asset expands into aspect checkboxes and own words.
let watchEntries=new Map(),watchFilter='all',binanceCoins=null;
const assetOf=symbol=>catalogBySymbol.get(symbol)||{symbol,type:watchEntries.get(symbol)?.type||'crypto',name:symbol,names:[],ru:[],extra:true};
async function loadBinanceCoins(){if(binanceCoins)return;binanceCoins=[];try{binanceCoins=(await (await fetch('/api/coins')).json()).coins||[];}catch{}renderWatchCatalog();}const watchOpen=new Set();
const watchKey=value=>String(value).toLowerCase().replace(/ё/g,'е');
function watchRow(asset){
  const entry=watchEntries.get(asset.symbol),on=Boolean(entry),open=watchOpen.has(asset.symbol),id='w-'+asset.symbol.replace(/\W/g,'_');
  const aspects=ASPECTS[asset.type].map(a=>`<label class="check-line"><input type="checkbox" class="watch-aspect" value="${a.id}" ${entry?.aspects.includes(a.id)?'checked':''} ${!on?'disabled':''}> ${esc(a.label)}</label>`).join('');
  const summary=!on?'':entry.aspects.includes('all')?'все новости':entry.aspects.map(id=>ASPECTS[asset.type].find(a=>a.id===id)?.label).filter(Boolean).join(', ').toLowerCase();
  return `<li class="watch-row${on?' on':''}${open?' open':''}" data-symbol="${esc(asset.symbol)}"><div class="watch-head"><input type="checkbox" class="watch-follow" id="${id}" ${on?'checked':''} aria-label="Следить за ${esc(asset.name)}"><button type="button" class="watch-toggle" aria-expanded="${open}" aria-controls="${id}-panel"><span class="watch-sym">${esc(asset.symbol)}</span><span class="watch-name">${esc(asset.name)}</span><span class="watch-type">${asset.type==='crypto'?(asset.extra?'Binance':'крипто'):'акция'}</span><span class="watch-sum">${esc(summary+(on&&entry.words?' · '+entry.words:''))}</span>${icon('plus')}</button></div><div class="watch-panel" id="${id}-panel" ${open?'':'hidden'}>${on?'':'<p class="help">Поставьте галочку слева, чтобы следить.</p>'}<fieldset><legend>Какие новости важны</legend><div class="watch-aspects">${aspects}</div></fieldset><label>Свои слова через запятую<input class="watch-words" maxlength="500" value="${esc(entry?.words||'')}" placeholder="${asset.type==='crypto'?'Например: Saylor, halving':'Например: имя главы компании, Blackwell'}" ${!on?'disabled':''} spellcheck="false"></label></div></li>`;
}
function renderWatchCatalog(){
  const list=$('#watch-catalog');if(!list)return;
  const q=watchKey($('#watch-search').value.trim());
  const extra=[...new Set([...watchEntries.keys(),...(binanceCoins||[])])].filter(s=>!catalogBySymbol.has(s)).map(assetOf);
  const shown=[...CATALOG,...extra].filter(a=>(watchFilter==='all'||(watchFilter==='followed'?watchEntries.has(a.symbol):a.type===watchFilter))&&(!q||[a.symbol,a.name,...a.names,...a.ru].some(n=>watchKey(n).includes(q))))
    .filter(a=>!a.extra||watchEntries.has(a.symbol)||(q&&watchKey(a.symbol).startsWith(q)))
    .sort((a,b)=>Number(watchEntries.has(b.symbol))-Number(watchEntries.has(a.symbol))).slice(0,200);
  list.innerHTML=shown.map(watchRow).join('');
  $('#watch-empty').hidden=shown.length>0;$('#watch-count').textContent=watchEntries.size?`(${watchEntries.size})`:'';
}
$('#watch-search')?.addEventListener('input',()=>{void loadBinanceCoins();renderWatchCatalog();});
$('.watch-filter')?.addEventListener('click',event=>{const b=event.target.closest('[data-watch-filter]');if(!b)return;watchFilter=b.dataset.watchFilter;$$('.watch-filter .chip').forEach(c=>{const on=c===b;c.classList.toggle('active',on);c.setAttribute('aria-pressed',String(on));});renderWatchCatalog();});
$('#watch-catalog')?.addEventListener('click',event=>{const t=event.target.closest('.watch-toggle');if(!t)return;const row=t.closest('.watch-row'),s=row.dataset.symbol;
  if(watchOpen.has(s))watchOpen.delete(s);else watchOpen.add(s);row.classList.toggle('open');row.querySelector('.watch-panel').hidden=!watchOpen.has(s);t.setAttribute('aria-expanded',String(watchOpen.has(s)));});
$('#watch-catalog')?.addEventListener('change',event=>{
  const row=event.target.closest('.watch-row');if(!row)return;const s=row.dataset.symbol,asset=assetOf(s);
  if(event.target.classList.contains('watch-follow')){
    if(event.target.checked){watchEntries.set(s,{symbol:s,type:asset.type,aspects:['all'],words:''});watchOpen.add(s);}else watchEntries.delete(s);
  }else if(event.target.classList.contains('watch-aspect')){
    const entry=watchEntries.get(s);if(!entry)return;const id=event.target.value;
    if(id==='all')entry.aspects=event.target.checked?['all']:[];
    else{entry.aspects=entry.aspects.filter(a=>a!=='all'&&a!==id);if(event.target.checked)entry.aspects.push(id);}
    if(!entry.aspects.length)entry.aspects=['all'];
  }else return;
  const focusSel=event.target.classList.contains('watch-follow')?'.watch-follow':`.watch-aspect[value="${event.target.value}"]`;
  const fresh=document.createElement('template');fresh.innerHTML=watchRow(asset);row.replaceWith(fresh.content);
  $(`#watch-catalog [data-symbol="${CSS.escape(s)}"] ${focusSel}`)?.focus();$('#watch-count').textContent=watchEntries.size?`(${watchEntries.size})`:'';
  scheduleAutosave();
});
$('#watch-catalog')?.addEventListener('input',event=>{if(!event.target.classList.contains('watch-words'))return;const e=watchEntries.get(event.target.closest('.watch-row').dataset.symbol);if(e)e.words=event.target.value;});
function readSettings() {
  const field=(root,name)=>root.querySelector('.'+name).value.trim();
  return {interval:Number($('#poll-interval').value),streamEnabled:$('#stream-enabled').checked,apiFallback:$('#api-fallback').checked,apiInterval:Number($('#api-interval').value),priorityKeywords:$('#priority-keywords').value.trim(),flashPriority:$('#priority-flash').checked,topics:$$('.topic-editor').map(t=>({id:t.dataset.topicId,name:field(t,'topic-name'),color:field(t,'topic-color'),icon:field(t,'topic-icon'),keywords:field(t,'topic-keywords'),exclude:field(t,'topic-exclude'),children:[...t.querySelectorAll('.child-row')].map(c=>({name:field(c,'child-name'),keywords:field(c,'child-keywords')}))})),sources:$$('.source-editor').map(s=>({id:s.dataset.sourceId,name:field(s,'source-name-input'),url:field(s,'source-url'),enabled:s.querySelector('.source-enabled').checked})),ticker:$('#ticker-symbols').value.split(/[\n,]+/).map(s=>s.trim()).filter(Boolean),charts:[0,1,2].map(i=>$(`#chart-${i}`).value.trim()),ollamaModel:$('#ollama-model').value.trim(),watchlist:[...watchEntries.values()]};
}

function updateSummaryRangePreview() {
  try {
    const range=validateSummaryRange(parseLocalInput($('#summary-from').value),parseLocalInput($('#summary-to').value));
    $('#summary-period-preview').textContent=`Выбран период: ${summaryTime(range.from)} — ${summaryTime(range.to)}.`;
    $('#summary-period-preview').className='help';updateSummarySelection();return range;
  }catch(error){$('#summary-period-preview').textContent=error.message;$('#summary-period-preview').className='help summary-period-error';updateSummarySelection();return null;}
}
function showSummaryRange() {
  const custom=$('#summary-custom').checked;
  $('#summary-range-fields').hidden=!custom;
  $$('[data-hours]').forEach(button=>{const selected=!custom && Number(button.dataset.hours)===hours;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));});
  if(custom)updateSummaryRangePreview();else updateSummarySelection();
}
function updateSummarySelection() {
  const target=$('#summary-selection-preview');if(!target)return;
  if(requestNeedsParse){target.textContent='Период из текста ещё не применён. При сборке сначала определим указанные даты и время.';return;}
  try {
    const now=Date.now(),range=$('#summary-custom').checked?validateSummaryRange(parseLocalInput($('#summary-from').value),parseLocalInput($('#summary-to').value)):{from:now-hours*3600000,to:now};
    const topic=$('#summary-topic').selectedOptions[0]?.textContent || 'Все темы';
    target.textContent=`${topic} · ${summaryTime(range.from)} — ${summaryTime(range.to)} · ${$('#summary-compact').checked?'только главное':'подробнее'}`;
  }catch {target.textContent='Проверьте даты начала и конца периода.';}
}
for(const id of ['summary-topic','summary-compact','summary-basis'])$(`#${id}`).addEventListener('change',updateSummarySelection);
function applySummaryRequest() {
  const range=parseSummaryRequest($('#summary-request').value);
  $('#summary-from').value=localInputValue(range.from);$('#summary-to').value=localInputValue(range.to);
  $('#summary-custom').checked=true;requestNeedsParse=false;showSummaryRange();
  $('#summary-request-message').textContent=range.note || 'Период определён. Проверьте даты и нажмите «Собрать сводку».';
  $('#summary-request-message').className='help';return range;
}
const summaryDefaultNow=Date.now();
$('#summary-from').value=localInputValue(summaryDefaultNow-8*3600000);$('#summary-to').value=localInputValue(summaryDefaultNow);
$('#summary-timezone').textContent=`Время вашего ПК: ${Intl.DateTimeFormat().resolvedOptions().timeZone}. Начало включается, конец не включается.`;
$('#summary-request').addEventListener('input',()=>{requestNeedsParse=Boolean($('#summary-request').value.trim());$('#summary-request-message').textContent=requestNeedsParse?'Новый период из текста ещё не применён. Нажмите «Применить время из запроса» или «Собрать сводку».':'';updateSummarySelection();});
$('#parse-summary-request').addEventListener('click',()=>{try{applySummaryRequest();}catch(error){$('#summary-request-message').textContent=error.message;$('#summary-request-message').className='help summary-period-error';}});
$('#summary-custom').addEventListener('change',showSummaryRange);
$$('[data-summary-example]').forEach(button=>button.addEventListener('click',()=>{
  try{
    if(button.dataset.summaryExample==='night'){$('#summary-request').value='Кратко расскажи, что произошло, пока я спал, с 23:00 до 08:00';applySummaryRequest();}
    else{const now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate());$('#summary-request').value='Кратко расскажи главные новости с начала дня.';$('#summary-from').value=localInputValue(start.getTime());$('#summary-to').value=localInputValue(now.getTime());$('#summary-custom').checked=true;requestNeedsParse=false;showSummaryRange();$('#summary-request-message').textContent='Выбрано время с начала сегодняшнего дня.';}
  }catch(error){$('#summary-request-message').textContent=error.message;}
}));
$('#summary-request').addEventListener('keydown',event=>{if(event.key==='Enter' && (event.ctrlKey || event.metaKey)){event.preventDefault();void generateSummary();}});
for(const id of ['summary-from','summary-to'])$(`#${id}`).addEventListener('input',()=>{requestNeedsParse=false;updateSummaryRangePreview();$('#summary-request-message').textContent='Период изменён вручную. Используются даты ниже, а не время из текста запроса.';$('#summary-request-message').className='help';});

async function generateSummary() {
  if(summaryBusy) return;summaryBusy=true;
  const btn=$('#generate-summary');btn.disabled=true;btn.innerHTML=`${icon('refresh')} ${$('#summary-ai').checked?'Модель готовит сводку…':'Собираем новости…'}`;
  btn.classList.add('is-busy');
  const selectedHours=hours, selectedName=topicInfo($('#summary-topic').value)?.name || $('#summary-topic').selectedOptions[0]?.textContent || 'Все темы';
  try {
    if($('#summary-request').value.trim() && requestNeedsParse) {
      try{applySummaryRequest();}
      catch(error){if(!$('#summary-custom').checked || error.code!=='NO_PERIOD')throw error;requestNeedsParse=false;$('#summary-request-message').textContent='В запросе не распознан период. Используем выбранные ниже даты.';}
    }
    const range=$('#summary-custom').checked?validateSummaryRange(parseLocalInput($('#summary-from').value),parseLocalInput($('#summary-to').value)):null;
    const result=await api('/api/summary',{...(range || {hours:selectedHours}),basis:$('#summary-basis').value,compact:$('#summary-compact').checked,request:$('#summary-request').value.trim(),topic:$('#summary-topic').value,ai:$('#summary-ai').checked});
    const period=`${summaryTime(result.from)} — ${summaryTime(result.to)}`;
    let html=`<div class="coverage-note"><strong>${esc(selectedName)} · ${result.count} новостей</strong><p>${esc(period)}</p><p>${result.mode==='ollama'?'Пересказ локального ИИ':result.compact?'Только главное · до 3 новостей на тему':'Подробнее · до 5 новостей на тему'}</p><details class="summary-coverage-details"><summary>Как собрана сводка</summary><p>${result.basis==='received'?'Отбор по первому появлению в приложении.':'Отбор по дате публикации источника; записи без даты не включены.'} Собрано ${esc(dateTime(result.generated))}. ${result.mode==='ollama'?`Модель использовала ${result.aiItemCount} последних новостей. Проверяйте выводы по оригиналам.`:'Заголовки и выдержки на языке источника.'} ${result.coverage<.98?`История неполная: приложение собирало новости около ${Math.round(result.coverage*100)}% выбранного времени. `:''}Включены только сохранённые публикации.${result.error?`<br>${esc(result.error)}`:''}</p></details></div>`;
    if(result.text) html+=`<div class="ai-text">${esc(result.text)}</div><h2 class="summary-sources-heading">Исходные новости</h2>`;
    html+=result.groups.map(g=>`<section class="summary-group"><div class="summary-group-title"><span style="color:${readableColor(g.color)}">${icon(g.icon)}</span><h2>${esc(g.name)}</h2><span>${g.count} новостей</span></div>${g.items.map(x=>`<article class="summary-story"><h3><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${result.mode==='ollama'?`[${x.id}] `:''}${esc(x.title)}</a></h3>${x.excerpt?`<p>${esc(x.excerpt)}</p>`:''}<small>${esc(x.source)} · ${esc(dateTime(x.published))}</small></article>`).join('')}</section>`).join('');
    if(!result.count) html+=empty('За этот период новостей нет','Выберите более длинный период или дождитесь новых публикаций.','summary');
    $('#summary-output').innerHTML=html;
    if(view==='summary')$('.summary-result-heading').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  } catch(e) { $('#summary-output').innerHTML=empty('Не удалось собрать сводку',`${e.message}. Попробуйте ещё раз.`,'summary'); }
  finally {summaryBusy=false;btn.disabled=false;btn.classList.remove('is-busy');btn.innerHTML=`${icon('summary')} Собрать сводку`;}
}

$('#topic-nav').addEventListener('click',e=>{const b=e.target.closest('[data-topic]');if(b)selectTopic(b.dataset.topic,b.dataset.sub || '');});
$('#feed-filters').addEventListener('click',e=>{const b=e.target.closest('[data-topic]');if(b)selectTopic(b.dataset.topic,b.dataset.sub || '');});
$('#search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>void loadFeed(),250);});
$('#star-filter').addEventListener('click',()=>{starred=!starred;$('#star-filter').setAttribute('aria-pressed',String(starred));void loadFeed();});
$('#load-more').addEventListener('click',async()=>{ $('#load-more').disabled=true;await loadFeed(true);$('#load-more').disabled=false; });
$('#feed-list').addEventListener('click',async e=>{
  const btn=e.target.closest('.bookmark');if(!btn) return;
  const item=feedItems.find(x=>x.id===Number(btn.dataset.id));if(!item)return;
  btn.disabled=true;
  try { await api('/api/star',{id:item.id,starred:!item.starred});item.starred=!item.starred;btn.setAttribute('aria-pressed',String(item.starred));btn.setAttribute('aria-label',item.starred?'Убрать из избранного':'Добавить в избранное');if(starred)void loadFeed(); }
  catch(error) {toast(error.message);} finally{btn.disabled=false;}
});
$('#refresh-btn').addEventListener('click',async()=>{try {await api('/api/refresh',{});await loadState();await loadFeed();}catch(e){toast(e.message);}});
$('#pause-btn').addEventListener('click',()=>{
  paused=!paused;$('#pause-btn').setAttribute('aria-pressed',String(paused));$('#pause-btn').innerHTML=`${icon(paused?'play':'pause')}<span class="sr-only">${paused?'Продолжить ленту':'Пауза ленты'}</span>`;$('#pause-btn').title=paused?'Продолжить ленту':'Пауза ленты';
  if(!paused){pending=0;$('#new-news').hidden=true;void loadFeed();}else toast('Лента на паузе. Сбор новостей продолжается.');renderStatus();
});
$('#new-news').addEventListener('click',()=>{pending=0;$('#new-news').hidden=true;window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});if(paused)$('#pause-btn').click();else void loadFeed();});
$$('[data-hours]').forEach(btn=>btn.addEventListener('click',()=>{hours=Number(btn.dataset.hours);$('#summary-custom').checked=false;requestNeedsParse=false;$('#summary-request').value='';showSummaryRange();$('#summary-request-message').textContent=`Выбран быстрый период: «${btn.textContent}».`;$('#summary-request-message').className='help';}));
$('#generate-summary').addEventListener('click',generateSummary);
$('#stream-only').addEventListener('change',()=>{streamOnly=$('#stream-only').checked;localStorage.setItem('radar-delivery',streamOnly?'stream':'all');renderStatus();void loadFeed();});
async function changeStreamKey(remove=false) {
  const btn=remove?$('#delete-stream-key'):$('#save-stream-key');
  btn.disabled=true;$('#stream-key-message').textContent=remove?'Удаляем ключ…':'Шифруем ключ средствами Windows…';
  const value=remove?{remove:true}:{token:$('#stream-key').value.trim()};
  $('#stream-key').value='';
  try{await api('/api/stream/key',value);await loadState();$('#stream-enabled').checked=state.config.streamEnabled;$('#stream-key-message').textContent=remove?'Ключ удалён.':'Ключ сохранён. Проверяем подключение к потоку; результат виден выше.';}
  catch(error){$('#stream-key-message').textContent=error.message;}
  finally{btn.disabled=false;renderStatus();}
}
$('#save-stream-key').addEventListener('click',()=>void changeStreamKey());
$('#delete-stream-key').addEventListener('click',()=>void changeStreamKey(true));
$('#ticker-pause').addEventListener('click',()=>{tickerPaused=!tickerPaused;localStorage.setItem('radar-ticker-pause',tickerPaused?'1':'0');renderWidgets();});
$('#popout-btn').addEventListener('click',async()=>{if(navigator.userAgent.includes('Electron/')){window.open('/charts','radar-charts','popup,width=480,height=1000');return;}try {await api('/api/popout',{});toast('Открываем отдельное окно графиков поверх окон Windows.');}catch(e){toast(e.message);}});
$('#sessions-window').addEventListener('click',event=>{
  event.preventDefault();
  const popup=window.open('/sessions','news-radar-sessions','popup,width=640,height=940');
  if(popup){popup.opener=null;popup.focus();}
  else {toast('Окно заблокировано браузером. Разрешите всплывающие окна или откройте ссылку «Сессии бирж» через правую кнопку мыши.');}
});
$('#calendar-window').addEventListener('click',event=>{
  event.preventDefault();const popup=window.open(state?.capabilities?.calendar?'/calendar':'','news-radar-calendar','popup,width=1080,height=940');
  if(!popup)return toast('Разрешите всплывающие окна Chrome или откройте ссылку «Календарь» через правую кнопку мыши.');
  popup.opener=null;
  if(!state?.capabilities?.calendar){
    popup.document.title='News Radar — нужно обновить сборщик';const heading=popup.document.createElement('h1');heading.textContent='Нужно перезапустить News Radar';const description=popup.document.createElement('p');description.textContent='Календарь установлен. Запустите D:\\NewsRadar\\RESTART.cmd и обновите главное окно через Ctrl+R. Новости, настройки и ключ сохранятся.';popup.document.body.replaceChildren(heading,description);
  }
  popup.focus();
});

$('#settings-form').addEventListener('input',event=>{if(event.target.closest('[data-local-pref]'))return;settingsDirty=true;$('#settings-message').textContent='Есть несохранённые изменения';});
$('#settings-form').addEventListener('click',e=>{
  if(e.target.closest('.delete-topic')){e.target.closest('.topic-editor').remove();settingsDirty=true;}
  if(e.target.closest('.delete-source')){e.target.closest('.source-editor').remove();settingsDirty=true;}
  if(e.target.closest('.delete-child')){e.target.closest('.child-row').remove();settingsDirty=true;}
  if(e.target.closest('.add-child')){e.target.closest('.topic-editor').querySelector('.children-editor').insertAdjacentHTML('beforeend',childEditor({name:'',keywords:''}));settingsDirty=true;}
});
$('#add-topic').addEventListener('click',()=>{if($$('.topic-editor').length>=30)return toast('Допускается до 30 тем');$('#topic-editors').insertAdjacentHTML('beforeend',topicEditor({id:crypto.randomUUID(),name:'',color:'#87bdff',icon:'globe',keywords:'',exclude:'',children:[]}));$$('.topic-editor').at(-1).querySelector('input').focus();settingsDirty=true;});
$('#add-source').addEventListener('click',()=>{if($$('.source-editor').length>=20)return toast('Допускается до 20 источников');$('#source-editors').insertAdjacentHTML('beforeend',sourceEditor({id:crypto.randomUUID(),name:'',url:'',enabled:true}));$$('.source-editor').at(-1).querySelector('.source-name-input').focus();settingsDirty=true;});
$('#settings-form').addEventListener('submit',async e=>{
  e.preventDefault();const btn=$('#save-settings');btn.disabled=true;$('#settings-message').textContent='Сохраняю…';$('#settings-message').className='';
  try {
    await api('/api/settings',readSettings());settingsDirty=false;
    await loadState();if(selectedTopic && !['tracked','other','priority','assets'].includes(selectedTopic) && !topicInfo(selectedTopic)){selectedTopic='';selectedSub='';}
    renderNavigation();renderWidgets();await loadFeed();renderSourceHealth();$('#settings-message').textContent=`Сохранено · ${new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}`;
  }catch(error){$('#settings-message').textContent=error.message;$('#settings-message').className='error';}
  finally{btn.disabled=false;}
});
// Alerts: which news, which sound, and Windows notifications. Preferences are local to this window.
// force: calendar reminders sound even when news alerts are off.
function beep(force=false){
  if(!alertPrefs.soundOn||(!force&&alertPrefs.scope==='off'))return;
  try{audio ||= new AudioContext();void audio.resume();void import('./sounds.js').then(({playSound})=>playSound(audio,alertPrefs.sound,alertPrefs.volume/100));}catch{}
}
function renderAlertSettings(){
  $('#alert-scope').value=alertPrefs.scope;$('#sound-volume').value=alertPrefs.volume;$('#sound-volume-value').textContent=`${alertPrefs.volume}%`;
  $('#alert-notify').checked=notificationReady;
}
void import('./sounds.js').then(({sounds})=>{
  $('#sound-options').innerHTML=[{id:'none',name:'Без звука',hint:'только уведомление'},...sounds].map(x=>`<div class="sound-option"><label><input type="radio" name="alert-sound" value="${x.id}"${(x.id==='none'?!alertPrefs.soundOn:alertPrefs.soundOn&&alertPrefs.sound===x.id)?' checked':''}><span><strong>${esc(x.name)}</strong><small>${esc(x.hint)}</small></span></label>${x.id==='none'?'':`<button type="button" class="icon-button" data-preview-sound="${x.id}" aria-label="Прослушать: ${esc(x.name)}">${icon('play')}</button>`}</div>`).join('');
});
$('#sound-options').addEventListener('click',event=>{const preview=event.target.closest('[data-preview-sound]');if(!preview)return;audio ||= new AudioContext();void audio.resume();void import('./sounds.js').then(({playSound})=>playSound(audio,preview.dataset.previewSound,alertPrefs.volume/100));});
$('#sound-options').addEventListener('change',event=>{if(event.target.name!=='alert-sound')return;alertPrefs.soundOn=event.target.value!=='none';if(alertPrefs.soundOn)alertPrefs.sound=event.target.value;localStorage.setItem('radar-sound',alertPrefs.soundOn?'1':'0');localStorage.setItem('radar-sound-id',alertPrefs.sound);beep(true);});
$('#alert-scope').addEventListener('change',event=>{alertPrefs.scope=event.target.value;localStorage.setItem('radar-alert-scope',alertPrefs.scope);});
$('#sound-volume').addEventListener('input',event=>{alertPrefs.volume=Number(event.target.value);localStorage.setItem('radar-sound-volume',String(alertPrefs.volume));$('#sound-volume-value').textContent=`${alertPrefs.volume}%`;});
$('#sound-volume').addEventListener('change',()=>beep(true));
$('#alert-notify').addEventListener('change',async event=>{
  if(!event.target.checked){notificationReady=false;localStorage.setItem('radar-notifications','0');$('#notify-btn').setAttribute('aria-pressed','false');return;}
  const permission='Notification' in window?(Notification.permission==='granted'?'granted':await Notification.requestPermission()):'denied';
  notificationReady=permission==='granted';localStorage.setItem('radar-notifications',notificationReady?'1':'0');event.target.checked=notificationReady;$('#notify-btn').setAttribute('aria-pressed',String(notificationReady));
  $('#alert-message').textContent=notificationReady?'Уведомления Windows включены.':'Windows не разрешила уведомления для приложения.';
});
function showNotification(title,body){
  if(!notificationReady)return;
  const n=new Notification(title,{body,icon:'/favicon.svg',tag:'news-radar'});
  // The desktop shell shows a window hidden in the tray when this hash appears.
  n.onclick=()=>{location.hash='open-from-notification';window.focus();};
}
$('#alert-test').addEventListener('click',()=>{beep(true);showNotification('Приоритет · проверка','Так будет выглядеть сигнал о новости с вашим приоритетным словом.');$('#alert-message').textContent=`Сыграл звук${notificationReady?' и отправил уведомление Windows':''}. Если уведомления нет, проверьте «Уведомления» в параметрах Windows и режим «Не беспокоить».`;});
$('#notify-btn').addEventListener('click',async()=>{
  if(!('Notification' in window))return toast('Уведомления недоступны в этом браузере. Используйте окно Chrome.');
  if(Notification.permission==='granted'){
    notificationReady=!notificationReady;localStorage.setItem('radar-notifications',notificationReady?'1':'0');
  }else{
    const permission=await Notification.requestPermission();notificationReady=permission==='granted';localStorage.setItem('radar-notifications',notificationReady?'1':'0');
    if(!notificationReady)return toast('Разрешите уведомления для локального приложения в настройках Chrome.');
  }
  $('#notify-btn').setAttribute('aria-pressed',String(notificationReady));renderAlertSettings();toast(notificationReady?'Уведомления Windows включены. Какие новости — в настройках «Сигналы о новостях».':'Уведомления выключены.');
});
notificationReady='Notification' in window && Notification.permission==='granted' && localStorage.getItem('radar-notifications')==='1';
$('#notify-btn').setAttribute('aria-pressed',String(notificationReady));
window.addEventListener('hashchange',()=>{if(location.hash==='#open-from-notification')history.replaceState(null,'','#feed');route();if(view==='feed')void loadFeed();});
document.addEventListener('keydown',e=>{if(e.key==='/' && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){e.preventDefault();location.hash='feed';$('#search').focus();}});
function updateClock() {
  if(document.hidden)return;
  const now=Date.now();$('#clock').textContent=new Date(now).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  arrivalNodes.forEach(node=>{const stamp=node.dataset.arrived;node.querySelector('strong').textContent=stamp===''?'неизвестно':since(now-Number(stamp));});
}
updateClock();setInterval(updateClock,1000);
function queueLiveRefresh(withFeed=false) {
  liveRefreshAgain=true;liveRefreshFeed ||= withFeed;
  if(document.hidden)return;
  if(liveRefreshTimer || liveRefreshRunning)return;
  liveRefreshTimer=setTimeout(async()=>{
    liveRefreshTimer=null;liveRefreshRunning=true;liveRefreshAgain=false;
    const refreshFeed=liveRefreshFeed;liveRefreshFeed=false;
    try{if(!document.hidden){if(refreshFeed && !paused && view==='feed')await loadFeed(false,null,true);await loadState();$('#nav-count').textContent=state.total;}else liveRefreshAgain=true;}
    catch{}finally{liveRefreshRunning=false;if(liveRefreshAgain)queueLiveRefresh(liveRefreshFeed);}
  },50);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){updateClock();queueLiveRefresh(true);}});

async function start() {
  try {
    const initialNode=$('#initial-data');
    let initial;
    try {initial=JSON.parse(initialNode.textContent);} catch{}
    initialNode?.remove();
    if(initial?.state){state=initial.state;renderStatus();}else await loadState();
    renderNavigation();route();await loadFeed(false,streamOnly?null:initial?.news);renderWidgets();
    lastNotifiedId=Math.max(0,...feedItems.map(item=>item.id));
    const events=new EventSource('/api/events');
    if(state.capabilities?.calendar){
      void import('./reminder-client.js').then(({createReminderClient})=>{const reminders=createReminderClient({token,onSession:next=>token=next,onReminder:item=>{toast(`${item.title}. ${item.body}`);beep(true);}});events.addEventListener('reminder',event=>{try{void reminders.handle(JSON.parse(event.data));}catch{}});events.addEventListener('open',()=>void reminders.catchUp());}).catch(()=>toast('Не удалось включить напоминания. Обновите окно приложения.'));
    }
    let disconnected=false;
    events.addEventListener('event-soon',event=>{try{onEventSoon(JSON.parse(event.data));}catch{}});
    events.addEventListener('surge',event=>{try{onSurge(JSON.parse(event.data));}catch{}});
    events.addEventListener('status',()=>{queueLiveRefresh();if(view==='settings')void loadDelivery();});
    events.addEventListener('config',async()=>{try{await loadState();renderNavigation();renderWidgets();if(!settingsDirty && view==='settings' && !$('#settings-form').contains(document.activeElement))renderSettings();await loadFeed();}catch{}});
    events.addEventListener('news',async event=>{
      const packet=JSON.parse(event.data),count=packet.count || 0;
      if(paused){pending+=Math.max(1,count);$('#new-news').hidden=false;$('#new-news').textContent=`Новых обновлений: ${pending} · Продолжить ленту`;}
      queueLiveRefresh(!paused && view==='feed');
      try {
        if(alertPrefs.scope!=='off' && (notificationReady || alertPrefs.soundOn)){const result=packet.item?{items:[packet.item]}:await api(`/api/news?topic=${alertPrefs.scope==='priority'?'priority':'attention'}`);const fresh=result.items.filter(x=>x.id>lastNotifiedId && Date.now()-x.published<600000 && (x.priorities?.length || (alertPrefs.scope==='attention' && x.tags.length)));lastNotifiedId=Math.max(lastNotifiedId,...result.items.map(x=>x.id));if(fresh.length){beep();const top=fresh[0];showNotification(top.priorities?.length?`Приоритет · ${top.priorities.join(', ')} · ${top.source}`:top.source,top.title);}}
      }catch{}
    });
    events.onerror=()=>{disconnected=true;$('#connection-dot').className='status-dot warning';$('#connection-text').textContent='Связь прервана · переподключение…';};
    events.onopen=()=>{if(!disconnected)return;disconnected=false;void loadState().then(()=>{if(!paused)return loadFeed(false,null,true);}).catch(()=>{});};
  } catch(error){$('#connection-text').textContent='Нет связи с локальным сервером';$('#feed-list').innerHTML=empty('Запустите приложение',`${error.message}. Откройте START.cmd в папке NewsRadar.`);}
}
void start();

$('#feed-list').addEventListener('click',async event=>{
 const original=event.target.closest('[data-original]');if(original){const article=original.closest('.news-item');article.querySelector('.translation-result').hidden=true;original.hidden=true;return;}
 const button=event.target.closest('[data-translate]');if(!button)return;
 const article=button.closest('.news-item'),result=article.querySelector('.translation-result');button.disabled=true;result.hidden=false;result.textContent='Переводим локальной моделью… Оригинал остаётся выше.';
 try{const translated=await api('/api/translate',{id:Number(article.dataset.id),language:button.dataset.translate,model:$('#translation-model').value});result.innerHTML='<strong>'+esc(translated.title)+'</strong><p>'+esc(translated.description)+'</p><small>Машинный перевод · '+esc(translated.model)+' · сверяйте важные формулировки с оригиналом</small>';article.querySelector('[data-original]').hidden=false;}catch(error){result.textContent=error.message;}finally{button.disabled=false;}
});

// View menu: closes on outside click or Escape; its settings link opens the delivery group.
document.addEventListener('click',event=>{const menu=$('.view-menu');if(menu?.open&&!menu.contains(event.target))menu.open=false;});
document.addEventListener('keydown',event=>{const menu=$('.view-menu');if(event.key==='Escape'&&menu?.open){menu.open=false;menu.querySelector('summary').focus();}});
$('[data-settings-open]')?.addEventListener('click',event=>{event.preventDefault();$('.view-menu').open=false;location.hash='settings';route();const group=$('#settings-'+event.currentTarget.dataset.settingsOpen);if(group){group.open=true;group.scrollIntoView({block:'start'});}});

// Topic tabs: one amber underline that glides to the active tab instead of jumping.
(()=>{
  const bar=$('.filter-bar'),filters=$('#feed-filters');if(!bar||!filters)return;
  const ink=document.createElement('span');ink.className='tab-ink';ink.setAttribute('aria-hidden','true');bar.append(ink);
  const move=()=>{const active=filters.querySelector('.chip.active,.chip[aria-pressed=true]');if(!active||!active.offsetParent){ink.style.opacity='0';return;}
    const barBox=bar.getBoundingClientRect(),box=active.getBoundingClientRect();
    ink.style.opacity='1';ink.style.width=box.width+'px';ink.style.transform=`translate(${box.left-barBox.left}px,${box.bottom-barBox.top-2}px)`;};
  new MutationObserver(()=>requestAnimationFrame(move)).observe(filters,{subtree:true,childList:true,attributes:true,attributeFilter:['class','aria-pressed']});
  addEventListener('resize',()=>requestAnimationFrame(move));filters.addEventListener('scroll',()=>requestAnimationFrame(move),{passive:true});addEventListener('hashchange',()=>requestAnimationFrame(move));requestAnimationFrame(move);
})();

// Settings as tabs: one group on screen at a time instead of a long accordion.
// Groups stay <details>, so existing code that opens a group (links, validation) simply switches the tab.
(()=>{
  const groups=$$('.settings-group');if(!groups.length)return;
  const tabs=document.createElement('nav');tabs.className='settings-tabs';tabs.setAttribute('aria-label','Разделы настроек');
  tabs.innerHTML=groups.map(g=>`<button type="button" data-tab="${g.id}">${esc(g.querySelector('summary strong').textContent)}</button>`).join('');
  const hint=document.createElement('p');hint.className='settings-hint';hint.setAttribute('aria-live','polite');
  $('#settings-form').prepend(tabs,hint);
  let current='';
  const show=id=>{
    if(!groups.some(g=>g.id===id))id=groups[0].id;
    current=id;
    hint.textContent=groups.find(g=>g.id===id)?.querySelector('summary small')?.textContent||'';
    groups.forEach(g=>{const on=g.id===id;g.hidden=!on;if(g.open!==on)g.open=on;});
    tabs.querySelectorAll('button').forEach(b=>{if(b.dataset.tab===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    try{localStorage.setItem('radar-settings-tab',id);}catch{}
  };
  tabs.addEventListener('click',event=>{const button=event.target.closest('[data-tab]');if(button)show(button.dataset.tab);});
  groups.forEach(g=>g.addEventListener('toggle',()=>{if(g.open&&g.id!==current)show(g.id);else if(!g.open&&g.id===current)g.open=true;}));
  show(localStorage.getItem('radar-settings-tab')||groups[0].id);
})();

// Card extras: expand the full text in place; a ticker chip searches the feed for that symbol.
$('#feed-list').addEventListener('click',event=>{
  const more=event.target.closest('.read-more');
  if(more){const article=more.closest('.news-item');const open=article.classList.toggle('expanded');more.setAttribute('aria-expanded',String(open));more.textContent=open?'Свернуть':'Читать дальше';return;}
  const ticker=event.target.closest('[data-ticker]');
  if(ticker){$('#search').value=ticker.dataset.ticker;void loadFeed();window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});toast(`Новости с ${ticker.dataset.ticker}. Очистите поиск, чтобы вернуться ко всей ленте.`);}
});

// «Сейчас важно»: the freshest news on the user's priority words / watched tickers (BTC, SOL, ETH, NVDA…),
// pinned above the feed for two hours after publication. Hidden when there is nothing fresh.
let watchSignature='',watchSeen=new Set();
async function loadWatch(){
  const box=$('#watch-strip');if(!box)return;
  try{
    const result=await api('/api/news?topic=priority');
    const fresh=result.items.filter(item=>Date.now()-item.published<2*3600000).sort((x,y)=>y.published-x.published).slice(0,4);
    const signature=fresh.map(item=>item.id+':'+item.title).join('|');if(signature===watchSignature)return;watchSignature=signature;
    if(!fresh.length){box.hidden=true;box.replaceChildren();return;}
    box.innerHTML=`<h2 class="watch-title"><span class="watch-dot" aria-hidden="true"></span>Сейчас важно</h2><ol class="watch-list">${fresh.map(raw=>{
      const item={...raw,title:decodeEntities(raw.title)};
      const words=[...new Map((item.priorities||[]).map(word=>[word.toLocaleLowerCase(),word])).values()].slice(0,3);
      const isNew=watchSeen.size>0&&!watchSeen.has(item.id);return `<li class="watch-item${isNew?' watch-new':''}"><time datetime="${new Date(item.published).toISOString()}">${esc(new Date(item.published).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}))}</time><span class="watch-words">${words.map(esc).join(', ')}</span><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a><span class="watch-source">${esc(item.source)} · ${esc(age(item.published))}</span></li>`;}).join('')}</ol>`;
    box.hidden=false;fresh.forEach(item=>watchSeen.add(item.id));
  }catch{}
}
setInterval(()=>{if(!document.hidden)void loadWatch();},60000);

// Unread counter in the sidebar gives a small bump when it changes.
(()=>{const counter=$('#nav-count');if(!counter)return;let last=counter.textContent;
  new MutationObserver(()=>{if(counter.textContent===last)return;last=counter.textContent;counter.classList.remove('bump');void counter.offsetWidth;counter.classList.add('bump');}).observe(counter,{childList:true,characterData:true,subtree:true});})();

// Keyed services (CryptoPanic, Finnhub): built once, then only the status line updates, so typing is never lost.
function renderKeyed(){
  // Defined inside: renderKeyed can run (via renderSettings) before this part of the module has executed.
  const keyedInfo={cryptopanic:'Криптоновости со всего рынка по BTC, ETH, SOL. Бесплатный план: до 5 запросов в секунду.',finnhub:'Новости компаний (NVDA) и крипторынка. Бесплатный план: около 60 запросов в минуту.'};
  const box=$('#keyed-services');if(!box||!state?.keyedFeeds)return;
  if(!box.childElementCount)box.innerHTML=state.keyedFeeds.map(feed=>`<div class="keyed-service" data-service="${esc(feed.id)}"><div class="keyed-head"><strong>${esc(feed.title)}</strong><span class="keyed-state"></span></div><p class="help">${esc(keyedInfo[feed.id]||'')} <a class="inline-link" href="${esc(feed.signup)}" target="_blank" rel="noopener noreferrer">Получить бесплатный ключ</a></p><label>API-ключ ${esc(feed.title)}<input type="password" class="keyed-input" maxlength="256" autocomplete="off" spellcheck="false" placeholder="Вставьте ключ здесь — не в чат"></label><div class="stream-key-actions"><button type="button" class="button primary keyed-save">Сохранить и подключить</button><button type="button" class="button secondary keyed-remove">Удалить ключ</button></div></div>`).join('');
  for(const feed of state.keyedFeeds){
    const node=box.querySelector(`[data-service="${feed.id}"]`);if(!node)continue;
    node.querySelector('.keyed-state').innerHTML=`<span class="status-dot ${feed.ok?'online':feed.hasKey?'warning':''}"></span>${esc(feed.hasKey?(feed.ok?`подключён, новостей за запуск: ${feed.receivedCount}`:feed.message):'ключ не добавлен')}`;
    node.querySelector('.keyed-remove').disabled=!feed.hasKey;
  }
}
$('#keyed-services')?.addEventListener('click',async event=>{
  const node=event.target.closest('.keyed-service');if(!node)return;
  const remove=event.target.closest('.keyed-remove'),save=event.target.closest('.keyed-save');if(!remove&&!save)return;
  const input=node.querySelector('.keyed-input');
  try{await api(`/api/keys/${node.dataset.service}`,remove?{remove:true}:{token:input.value.trim()});input.value='';await loadState();renderKeyed();toast(remove?'Ключ удалён.':'Ключ сохранён. Первая проверка — в течение нескольких секунд.');}
  catch(error){toast(error.message);}
});

// Stories reveal once as they scroll into view (cheap: one observer, class added once, then unobserved).
if('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches){
  const reveal=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('in-view');reveal.unobserve(entry.target);}},{rootMargin:'0px 0px -40px 0px'});
  new MutationObserver(()=>{for(const node of $$('#feed-list .news-item:not(.reveal-watch)')){node.classList.add('reveal-watch');if(node.getBoundingClientRect().top>innerHeight)reveal.observe(node);else node.classList.add('in-view');}}).observe($('#feed-list'),{childList:true});
}

// Live health next to each source: works / error / switched off.
function renderSourceHealth(){
  if(!state)return;
  for(const node of $$('[data-health]')){
    const id=node.dataset.health,status=state.statuses?.[id],enabled=node.closest('.source-editor')?.querySelector('.source-enabled')?.checked;
    const text=!enabled?'выключен':!status?'ещё не проверялся':status.ok?`работает · проверен ${time(status.checked)}`:`ошибка: ${status.error||'нет ответа'}`;
    node.textContent=text;node.className=`source-health ${!enabled?'off':!status?'':status.ok?'ok':'bad'}`;node.title=status?.error||'';
  }
}
// Autosave: any change is saved about a second later; no separate «Сохранить» step.
let autosaveTimer=null;
function scheduleAutosave(){
  clearTimeout(autosaveTimer);
  $('#settings-message').textContent='Сохраню через секунду…';$('#settings-message').className='';
  autosaveTimer=setTimeout(()=>{
    const form=$('#settings-form');
    const invalid=[...form.querySelectorAll('input,textarea,select')].find(field=>!field.closest('[data-local-pref]')&&!field.checkValidity());
    if(invalid){$('#settings-message').textContent=`Не сохранено: заполните поле «${invalid.closest('label')?.childNodes[0]?.textContent?.trim()||'обязательное поле'}».`;$('#settings-message').className='error';return;}
    form.requestSubmit();
  },1100);
}
$('#settings-form').addEventListener('input',event=>{if(!event.target.closest('[data-local-pref]'))scheduleAutosave();});
$('#settings-form').addEventListener('change',event=>{if(event.target.classList.contains('source-enabled'))renderSourceHealth();});
$('#settings-form').addEventListener('click',event=>{if(event.target.closest('.delete-source,.delete-topic,.delete-child'))scheduleAutosave();});

// Pencil button opens the name/address fields of one source.
$('#settings-form').addEventListener('click',event=>{const button=event.target.closest('.edit-source');if(!button)return;const panel=button.closest('.source-editor').querySelector('.source-edit');panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)panel.querySelector('input')?.focus();});

// Motion level: rich (default) / calm / off. Stored per window; the system «reduce motion» setting still wins in CSS.
(()=>{
  const apply=level=>{document.documentElement.dataset.motion=level;try{localStorage.setItem('radar-motion',level);}catch{}};
  let level='max';try{level=localStorage.getItem('radar-motion')||'max';
    // One-time switch to the new top level; the user's later choice is respected.
    if(!localStorage.getItem('radar-motion-max')){localStorage.setItem('radar-motion-max','1');level='max';}}catch{}
  apply(level);const select=$('#motion-level');if(select){select.value=level;select.addEventListener('change',()=>apply(select.value));}
})();
// Rich mode: a story tilts slightly toward the pointer (max 3°), one rAF per frame, only on hover-capable pointers.
if(matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches){
  let frame=0,target=null,event=null;
  $('#feed-list').addEventListener('pointermove',e=>{if(!['rich','max'].includes(document.documentElement.dataset.motion))return;event=e;target=e.target.closest('.news-item');if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!target)return;const box=target.getBoundingClientRect();const x=(event.clientX-box.left)/box.width-.5,y=(event.clientY-box.top)/box.height-.5;target.style.setProperty('--tilt-x',(-y*3).toFixed(2)+'deg');target.style.setProperty('--tilt-y',(x*3).toFixed(2)+'deg');});});
  $('#feed-list').addEventListener('pointerout',e=>{const item=e.target.closest('.news-item');if(item&&!item.contains(e.relatedTarget)){item.style.removeProperty('--tilt-x');item.style.removeProperty('--tilt-y');}});
}

// «Максимум»: 24 extra bokeh particles (depth) and a gentle parallax of the dust layer toward the pointer.
(()=>{
  const dust=$('.dust');if(!dust)return;
  for(let i=0;i<24;i++){const p=document.createElement('i');p.className='bokeh';const size=4+Math.random()*12;
    p.style.cssText=`--x:${(Math.random()*100).toFixed(1)}%;--s:${size.toFixed(1)}px;--d:${(30+Math.random()*30).toFixed(1)}s;--w:-${(Math.random()*50).toFixed(1)}s;--sway:${(Math.random()*90-45).toFixed(0)}px;--blur:${(size/4).toFixed(1)}px`;dust.append(p);}
  if(!matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches)return;
  let frame=0,x=0,y=0;
  addEventListener('pointermove',e=>{if(document.documentElement.dataset.motion!=='max')return;x=e.clientX/innerWidth-.5;y=e.clientY/innerHeight-.5;if(!frame)frame=requestAnimationFrame(()=>{frame=0;dust.style.transform=`translate3d(${(x*-18).toFixed(1)}px,${(y*-12).toFixed(1)}px,0)`;});},{passive:true});
})();

// 1) Price move of the story's asset after publication: +5 / +15 / +60 minutes. Refreshed each minute.
var movesCache=new Map(); // var: loadFeed may call loadMoves before this line has run
function renderMove(node,move){
  if(!move){node.replaceChildren();return;}
  const fmt=pct=>`${pct>=0?'+':'−'}${Math.abs(pct).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})}%`;
  node.innerHTML=`<span class="move-asset">${esc(move.asset)}</span>${move.points.map(p=>`<span class="move ${p.pct>0.05?'up':p.pct<-0.05?'down':'flat'}${p.live?' live':''}" title="Изменение цены ${esc(move.asset)} от момента выхода новости">${esc(p.label)} <strong>${fmt(p.pct)}</strong></span>`).join('')}`;
}
async function loadMoves(){
  const nodes=$$('[data-moves]');if(!nodes.length)return;
  const ids=nodes.map(n=>n.dataset.moves).slice(0,40);
  try{
    const {moves}=await api('/api/moves?ids='+ids.join(','));
    for(const node of nodes){const move=moves[node.dataset.moves];if(move)movesCache.set(node.dataset.moves,move);renderMove(node,move||movesCache.get(node.dataset.moves));}
  }catch{}
}
new MutationObserver(()=>{for(const node of $$('[data-moves]:empty')){const m=movesCache.get(node.dataset.moves);if(m)renderMove(node,m);}clearTimeout(loadMoves.t);loadMoves.t=setTimeout(loadMoves,400);}).observe($('#feed-list'),{childList:true});
setInterval(()=>{if(!document.hidden)void loadMoves();},60000);

// 6) Surge: many distinct stories on one asset within 10 minutes (the same story from several sources counts once).
function onSurge(packet){
  if(alertPrefs.scope==='off')return;
  beep(true);
  showNotification(`${packet.asset}: ${packet.count} разных новостей за 10 минут`,packet.titles.join(' · '));
  toast(`Всплеск новостей по ${packet.asset}: ${packet.count} разных за 10 минут. Открываю «Мои активы».`);
  const strip=$('#watch-strip');if(strip){strip.classList.remove('surge');void strip.offsetWidth;strip.classList.add('surge');}
}

// 4) «Пока вас не было»: when the window comes back after 2+ hours, a short digest of what happened to your assets.
const AWAY_MS=2*3600000;
function markSeen(){if(!document.hidden){try{localStorage.setItem('radar-seen',String(Date.now()));}catch{}}}
async function showAway(from,to){
  const box=$('#away-card');if(!box)return;
  try{
    const data=await api(`/api/away?from=${from}&to=${to}`);
    if(!data.groups.some(g=>g.stories)&&!data.other.length){box.hidden=true;return;}
    const range=`${dateTime(from)} — ${new Date(to).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}`;
    const pct=v=>v===null?'':`<span class="move ${v>0.05?'up':v<-0.05?'down':'flat'}"><strong>${v>=0?'+':'−'}${Math.abs(v).toLocaleString('ru-RU',{maximumFractionDigits:2})}%</strong></span>`;
    const story=x=>`<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(decodeEntities(x.title))}</a> <small>${esc(x.source)}${x.sources>1?` и ещё ${x.sources-1}`:''}</small></li>`;
    box.innerHTML=`<div class="away-head"><h2>Пока вас не было</h2><span class="away-range">${esc(range)}</span><button type="button" class="text-action away-close">Понятно</button></div>
<div class="away-grid">${data.groups.map(g=>`<section class="away-asset"><h3>${esc(g.asset)} ${pct(g.change)}</h3><p class="help">${g.stories?`${g.stories} ${g.stories===1?'новость':'разных новостей'}`:'новостей не было'}</p>${g.top.length?`<ol>${g.top.map(story).join('')}</ol>`:''}</section>`).join('')}</div>
${data.other.length?`<section class="away-other"><h3>Другое важное</h3><ol>${data.other.map(story).join('')}</ol></section>`:''}`;
    box.hidden=false;box.querySelector('.away-close').addEventListener('click',()=>{box.hidden=true;});
  }catch{}
}
(()=>{
  let last=0;try{last=Number(localStorage.getItem('radar-seen'))||0;}catch{}
  if(last&&Date.now()-last>AWAY_MS)void showAway(last,Date.now());
  markSeen();setInterval(markSeen,30000);
  let hiddenAt=document.hidden?Date.now():0;
  document.addEventListener('visibilitychange',()=>{if(document.hidden){hiddenAt=Date.now();}else{if(hiddenAt&&Date.now()-hiddenAt>AWAY_MS)void showAway(hiddenAt,Date.now());hiddenAt=0;markSeen();}});
})();

// 10) Compact view: headlines and times only, more stories on screen. Stored per window.
(()=>{
  const box=$('#compact-view');let on=false;try{on=localStorage.getItem('radar-compact')==='1';}catch{}
  const apply=value=>{document.documentElement.classList.toggle('compact',value);try{localStorage.setItem('radar-compact',value?'1':'0');}catch{}};
  apply(on);if(box){box.checked=on;box.addEventListener('change',()=>apply(box.checked));}
})();

// 2) Next event in the header (counts down) and a reminder one hour before.
let upcoming=[];
function eventText(e,now=Date.now()){
  const left=e.at-now,expected=e.status==='expected'?' (ожид.)':'';
  if(!e.timeKnown)return `${e.title}${expected} · ${new Date(e.at).toLocaleDateString('ru-RU',{day:'numeric',month:'short'})}, время не объявлено`;
  if(left<=0)return `${e.title} · сейчас`;
  if(left<24*3600000){const h=Math.floor(left/3600000),m=Math.floor(left%3600000/60000);return `${e.title}${expected} · через ${h?h+' ч ':''}${m} мин`;}
  return `${e.title}${expected} · ${new Date(e.at).toLocaleString('ru-RU',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`;
}
function renderNextEvent(){
  const node=$('#next-event');if(!node)return;
  const now=Date.now(),next=upcoming.find(e=>e.at>now-30*60000);
  if(!next){node.hidden=true;return;}
  node.hidden=false;node.textContent=eventText(next,now);node.classList.toggle('soon',next.timeKnown&&next.at-now<=3600000&&next.at>now);
  node.title=upcoming.slice(0,8).map(e=>`${eventText(e,now)}${e.details?.length?' — '+e.details.join(', '):''}\nИсточник: ${e.source}`).join('\n\n');
}
async function loadEvents(){try{upcoming=(await api('/api/upcoming-events')).events;renderNextEvent();}catch{}}
void loadEvents();setInterval(()=>void loadEvents(),5*60000);setInterval(renderNextEvent,30000);
function onEventSoon(packet){
  beep(true);
  const text=`Через час: ${packet.title}${packet.status==='expected'?' (дата ожидаемая)':''}`;
  showNotification(text,(packet.details||[]).join(' · '));toast(text);void loadEvents();
}

// 7) «Что двигало рынок»
let reactionsDays=7,reactionsLoaded=0;
async function loadReactions(force=false){
  const box=$('#reactions-list');if(!box||(!force&&Date.now()-reactionsLoaded<5*60000))return;
  reactionsLoaded=Date.now();box.innerHTML='<p class="help">Считаю по минутным ценам…</p>';
  try{
    const data=await api(`/api/reactions?days=${reactionsDays}`);
    const pct=v=>v===null?'—':`<span class="move ${v>0.05?'up':v<-0.05?'down':'flat'}"><strong>${v>=0?'+':'−'}${Math.abs(v).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})}%</strong></span>`;
    box.innerHTML=Object.entries(data.assets).map(([asset,list])=>`<section class="reaction-asset"><h3>${esc(asset)}</h3>${list.length?`<table class="reaction-table"><thead><tr><th scope="col">Новость</th><th scope="col">15 мин</th><th scope="col">1 ч</th><th scope="col">Вместе с</th></tr></thead><tbody>${list.map(r=>`<tr><td><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(decodeEntities(r.title))}</a><small>${esc(dateTime(r.at))} · ${esc(r.source)}${r.sources>1?` и ещё ${r.sources-1}`:''}</small></td><td>${pct(r.m15)}</td><td>${pct(r.m60)}</td><td>${r.nearby?r.nearby:'—'}</td></tr>`).join('')}</tbody></table>`:'<p class="help">Нет данных за период.</p>'}</section>`).join('')+`<p class="help">${esc(data.note)}</p>`;
  }catch(error){box.innerHTML=`<p class="help error">${esc(error.message)}</p>`;}
}
$('.reactions-period')?.addEventListener('click',event=>{const b=event.target.closest('[data-days]');if(!b)return;reactionsDays=Number(b.dataset.days);$$('.reactions-period button').forEach(x=>x.classList.toggle('active',x===b));void loadReactions(true);});
addEventListener('hashchange',()=>{if(location.hash==='#summary')void loadReactions();});
if(location.hash==='#summary')void loadReactions();
