const DAY=86400000;

function localStamp(year,month,day,hour,minute,second=0) {
  const date=new Date(year,month-1,day,hour,minute,second,0);
  if(date.getFullYear()!==year || date.getMonth()!==month-1 || date.getDate()!==day || date.getHours()!==hour || date.getMinutes()!==minute || date.getSeconds()!==second)throw new Error('Проверьте дату и время: такой даты или местного времени не существует.');
  return date.getTime();
}
export function localInputValue(timestamp) {
  const d=new Date(timestamp),pad=value=>String(value).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function parseLocalInput(value) {
  const match=String(value).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if(!match)throw new Error('Укажите дату и время начала и конца периода.');
  return localStamp(...match.slice(1,6).map(Number),Number(match[6] || 0));
}
export function validateSummaryRange(from,to,now=Date.now()) {
  if(!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from<0 || to<=from)throw new Error('Конец периода должен быть позже начала.');
  if(to>now+5000)throw new Error('Конец периода ещё не наступил. Выберите прошедшее время.');
  if(to-from>366*DAY)throw new Error('Для одной сводки выберите период не длиннее 366 дней.');
  const effectiveTo=Math.min(to,now);
  if(effectiveTo<=from)throw new Error('Выберите период, который уже наступил.');
  return {from,to:effectiveTo};
}
function endpoint(dateWord,hour,minute,reference) {
  let base=new Date(reference),explicit=Boolean(dateWord);
  const value=(dateWord || '').toLowerCase();
  if(['сегодня','вчера','позавчера'].includes(value))base.setDate(base.getDate()-({'сегодня':0,'вчера':1,'позавчера':2}[value]));
  else if(value) {
    const parts=value.includes('.')?value.split('.').reverse():value.split('-');
    return {stamp:localStamp(Number(parts[0]),Number(parts[1]),Number(parts[2]),Number(hour),Number(minute || 0)),explicit};
  }
  return {stamp:localStamp(base.getFullYear(),base.getMonth()+1,base.getDate(),Number(hour),Number(minute || 0)),explicit};
}
function withDay(stamp,dayDelta) {const date=new Date(stamp);date.setDate(date.getDate()+dayDelta);return localStamp(date.getFullYear(),date.getMonth()+1,date.getDate(),date.getHours(),date.getMinutes());}
function onDay(stamp,reference) {const t=new Date(stamp),d=new Date(reference);return localStamp(d.getFullYear(),d.getMonth()+1,d.getDate(),t.getHours(),t.getMinutes());}

export function parseSummaryRequest(text,now=Date.now()) {
  if(typeof text!=='string' || text.length>1000)throw new Error('Запрос должен быть не длиннее 1000 символов.');
  const date='(сегодня|вчера|позавчера|\\d{2}\\.\\d{2}\\.\\d{4}|\\d{4}-\\d{2}-\\d{2})';
  const point=`(?:${date}\\s+(?:в\\s+)?)?(\\d{1,2})(?::(\\d{2}))?`;
  const pattern=new RegExp(`(?:^|\\s)со?\\s*${point}\\s*(?:до|по)\\s*${point}(?=$|\\s|[,.!?])`,'i');
  const normalized=text.toLowerCase().replaceAll('ё','е').replace(/(\d{1,2}:\d{2})\s+(сегодня|вчера|позавчера)/g,'$2 $1');
  const match=normalized.match(pattern);
  if(!match){const error=new Error('Не удалось определить период. Напишите «с 23:00 до 08:00» или «с вчера 23:00 до сегодня 08:00», либо выберите даты ниже.');error.code='NO_PERIOD';throw error;}
  let start=endpoint(match[1],match[2],match[3],now),end=endpoint(match[4],match[5],match[6],now),note='';
  if(!start.explicit && !end.explicit) {
    if(Number(match[2])===Number(match[5]) && Number(match[3] || 0)===Number(match[6] || 0))throw new Error('Время начала и конца совпадает. Укажите даты для суточного периода.');
    if(end.stamp>now)end.stamp=withDay(end.stamp,-1);
    start.stamp=onDay(start.stamp,end.stamp);
    if(start.stamp>=end.stamp)start.stamp=withDay(start.stamp,-1);
    note='Даты не указаны: выбран последний завершённый промежуток. Проверьте даты перед сборкой сводки.';
  }else if(!start.explicit){start.stamp=onDay(start.stamp,end.stamp);if(start.stamp>=end.stamp)start.stamp=withDay(start.stamp,-1);}
  else if(!end.explicit){end.stamp=onDay(end.stamp,start.stamp);if(end.stamp<=start.stamp)end.stamp=withDay(end.stamp,1);}
  return {...validateSummaryRange(start.stamp,end.stamp,now),note};
}
