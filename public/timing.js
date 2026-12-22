export function firstReceived(item) {
  const stamp=item.first_received ?? item.received;
  return typeof stamp==='number' && Number.isFinite(stamp)?stamp:null;
}

export function publicationDelay(item) {
  const received=firstReceived(item);
  if(!item.published_known || received===null || typeof item.published!=='number' || !Number.isFinite(item.published) || received<item.published)return null;
  return received-item.published;
}

export function formatDuration(milliseconds) {
  if(typeof milliseconds!=='number' || !Number.isFinite(milliseconds) || milliseconds<0)return 'неизвестно';
  if(milliseconds>0 && milliseconds<1000)return 'менее 1 с';
  const total=Math.floor(milliseconds/1000);
  const days=Math.floor(total/86400),hours=Math.floor(total%86400/3600),minutes=Math.floor(total%3600/60),seconds=total%60;
  return [days?`${days} д`:null,days || hours?`${hours} ч`:null,days || hours || minutes?`${minutes} мин`:null,`${seconds} с`].filter(Boolean).join(' ');
}
