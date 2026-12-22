import {parseBenzingaMessage} from './stream.mjs';

// Fallback for when the WebSocket delivers nothing: polls Benzinga News API (REST).
// This is polling, not streaming: an article appears here at most POLL_MS after the provider lists it.
export const POLL_MS = 30000; // default; the user can choose 15/30/60 s
const PAGE_SIZE = 50;
const MAX_PAGES = 4; // a burst of up to 200 updates per poll is fetched completely
const MAX_BYTES = 2 * 1024 * 1024;

export class RestNews {
  constructor({getToken,enabled,onArticle,onState,interval=()=>POLL_MS,fetchImpl=fetch,now=()=>Date.now()}){
    Object.assign(this,{getToken,enabled,onArticle,onState,interval,fetchImpl,now});
    this.state={ok:false,enabled:null,checked:null,lastNewsAt:null,receivedCount:0,requests:0,status:'idle',message:'News API ещё не проверялся.'};
    this.next=0;this.busy=false;this.since=null;
  }
  setState(patch){this.state={...this.state,...patch};if(!this.stopped)this.onState(this.state);}
  // The token travels only in the request URL (Benzinga's scheme); it is never put into state, messages or logs.
  async fetchPage(since,page){
    const url=new URL('https://api.benzinga.com/api/v2/news');
    url.search=new URLSearchParams({token:this.getToken(),page:String(page),pageSize:String(PAGE_SIZE),displayOutput:'abstract',sort:'updated:desc',updatedSince:String(Math.floor(since/1000))});
    this.state.requests++;
    const r=await this.fetchImpl(url,{headers:{accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
    // Benzinga reports its limits in headers (e.g. 250/s, 4000/min); keep them visible for choosing the interval.
    const header=name=>r.headers?.get?.(name);
    if(header('x-ratelimit-limit-minute'))this.state.rateLimit={perMinute:Number(header('x-ratelimit-limit-minute')),perSecond:Number(header('x-ratelimit-limit-second'))||null,remainingMinute:Number(header('x-ratelimit-remaining-minute'))};
    if(!r.ok)return {status:r.status};
    const chunks=[];let size=0;
    for await(const chunk of r.body){size+=chunk.length;if(size>MAX_BYTES)throw Error('Ответ News API больше 2 МБ.');chunks.push(Buffer.from(chunk));}
    const rows=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!Array.isArray(rows))throw Error('Неожиданный формат ответа News API.');
    return {status:r.status,rows};
  }
  async tick(){
    if(this.busy||this.stopped)return;
    const active=Boolean(this.enabled()&&this.getToken());
    if(active!==this.state.enabled){
      // Toggling does not cancel a 401/403/429 pause: next keeps its back-off time.
      this.since=null;
      this.setState({enabled:active,ok:false,status:active?'idle':'off',message:active?'News API включён, проверка в ближайшее время.':this.getToken()?'Резерв News API выключен в настройках.':'Резерв News API не работает: ключ Benzinga не добавлен.'});
    }
    if(!active||this.now()<this.next)return;
    this.busy=true;this.next=this.now()+this.interval();
    try{
      const requestStarted=this.now(),since=this.since??requestStarted-300000;
      const rows=[];let complete=false;
      for(let page=0;page<MAX_PAGES;page++){
        const result=await this.fetchPage(since,page);
        if(result.status===401||result.status===403){
          this.next=this.now()+3600000;
          return this.setState({ok:false,checked:this.now(),status:'denied',message:`News API отклонил ключ (HTTP ${result.status}): вероятно, тариф не включает News API. Следующая попытка через час; RSS работает.`});
        }
        if(!result.rows){
          this.next=this.now()+(result.status===429?600000:120000);
          return this.setState({ok:false,checked:this.now(),status:'error',message:result.status===429?'News API: превышен лимит запросов (HTTP 429). Пауза 10 минут.':`News API ответил HTTP ${result.status}. Повтор через 2 минуты.`});
        }
        rows.push(...result.rows);
        if(result.rows.length<PAGE_SIZE){complete=true;break;}
      }
      let count=0;
      for(const content of rows.reverse()){
        if(this.stopped||!this.enabled())break; // switched off mid-request: store nothing more
        const item=parseBenzingaMessage(JSON.stringify({kind:'news',data:{action:'updated',content}}),this.now());
        if(item&&this.onArticle(item)?.changed)count++;
      }
      // Overlap windows by a minute: late-indexed provider updates are not skipped; duplicates are ignored by the store.
      this.since=requestStarted-60000;
      this.setState({ok:true,checked:this.now(),status:'ok',receivedCount:this.state.receivedCount+count,lastNewsAt:count?this.now():this.state.lastNewsAt,
        message:complete?`News API проверяется каждые ${this.interval()/1000} с.`:`За ${this.interval()/1000} с вышло больше ${PAGE_SIZE*MAX_PAGES} обновлений; самые старые из них могли не попасть.`});
    }catch(error){
      if(!this.stopped){this.next=Math.max(this.next,this.now()+120000);this.setState({ok:false,checked:this.now(),status:'error',message:`News API недоступен: ${error.name==='TimeoutError'?'нет ответа за 10 секунд':'ошибка сети или формата'}. Повтор через 2 минуты; RSS работает.`});}
    }finally{this.busy=false;}
  }
  stop(){this.stopped=true;}
}
