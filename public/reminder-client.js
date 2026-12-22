export function createReminderClient({token,onReminder=null,onError=()=>{},onSession=()=>{}}) {
  let settings={displayZone:'Europe/Tallinn'},stopped=false;
  const seen=new Set(),inFlight=new Set();
  async function handle(item){
    if(stopped||!item||typeof item.id!=='string'||item.id.length>180||!Number.isFinite(item.opening)||item.opening<=Date.now()||seen.has(item.id)||inFlight.has(item.id))return;
    const permitted='Notification' in window && Notification.permission==='granted';
    if(document.hidden&&!permitted)return;
    inFlight.add(item.id);
    try{
      // Give a window with desktop permission priority over an in-app-only fallback.
      if(!permitted)await new Promise(resolve=>setTimeout(resolve,1500));
      if(stopped||item.opening<=Date.now()||document.hidden&&!permitted)return;
      const response=await fetch('/api/calendar/claim',{method:'POST',headers:{'Content-Type':'application/json','X-Radar-Token':token},body:JSON.stringify({id:item.id})});
      if(!response.ok)throw Error('Не удалось получить напоминание.');
      const result=await response.json();if(!result.claimed||item.opening<=Date.now())return;
      const displayZone=item.zone||settings.displayZone;
      const at=new Intl.DateTimeFormat('ru-RU',{timeZone:displayZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(item.opening);
      const body=`Открытие ${at} · ${displayZone}. Осталось ${Math.max(1,Math.ceil((item.opening-Date.now())/60000))} мин.`;
      let shown=false;
      try{if(onReminder){onReminder({title:item.title,body});shown=!document.hidden;}}catch(error){onError(error);}
      if(permitted)try{const notification=new Notification(item.title,{body,icon:'/favicon.svg',tag:item.id});notification.onclick=()=>window.focus();shown=true;}catch(error){onError(error);}
      if(shown){seen.add(item.id);await acknowledge(item.id,result.lease);}
    }catch(error){onError(error);}finally{inFlight.delete(item.id);}
  }
  async function acknowledge(id,lease){
    for(let attempt=0;attempt<3&&!stopped;attempt++){
      try{const response=await fetch('/api/calendar/delivered',{method:'POST',headers:{'Content-Type':'application/json','X-Radar-Token':token},body:JSON.stringify({id,lease})});if(response.ok&&(await response.json()).delivered)return;}catch{}
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
  }
  async function catchUp(){
    try{const response=await fetch('/api/calendar/reminders');if(!response.ok)return;const data=await response.json();settings=data.settings||settings;if(typeof data.sessionToken==='string'&&/^[a-f0-9]{64}$/.test(data.sessionToken)){token=data.sessionToken;onSession(token);}for(const item of data.items||[])void handle(item);}catch{}
  }
  const visible=()=>{if(!document.hidden)void catchUp();};document.addEventListener('visibilitychange',visible);
  const timer=setInterval(()=>void catchUp(),30000);void catchUp();
  return {handle,catchUp,stop(){stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',visible);}};
}
