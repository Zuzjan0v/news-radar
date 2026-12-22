// Optional news services that need the user's own free account key. Each key is stored encrypted
// (Windows DPAPI) in data\<service>-key.dpapi, is sent only to that service, and never reaches the UI.
// Items are stored like Benzinga API items: transport 'api', provider id '<service>:<id>', exact times.
import { createHash } from 'node:crypto';
import { plain, safeLink } from './core.mjs';

const fingerprint = title => createHash('sha256').update(title.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).digest('hex');
const ymd = time => new Date(time).toISOString().slice(0, 10);

function item({service, id, title, url, description, published, received, symbols, source}) {
  const cleanTitle = plain(title).slice(0, 500), link = safeLink(url);
  if (!id || !cleanTitle || !link || !Number.isFinite(published)) return null;
  return {action: 'created', providerId: `${service}:${id}`, title: cleanTitle, url: link, description: plain(description || '').slice(0, 4000),
    published, publishedKnown: true, eventTime: published, received, fingerprint: fingerprint(cleanTitle),
    symbols: [...new Set(symbols)].filter(s => /^[A-Z][A-Z0-9.]{0,9}$/.test(s)).slice(0, 12).join(','), source};
}

export const services = {
  // Crypto news aggregator, filtered to the user's coins. Free developer plan: about 5 requests per second.
  cryptopanic: {
    title: 'CryptoPanic', signup: 'https://cryptopanic.com/developers/api/', intervalMs: 15000,
    requests: (token, watch) => {
      const params = new URLSearchParams({auth_token: token, public: 'true', currencies: watch.crypto.join(','), kind: 'news'});
      // The API moved to /api/developer/v2/; the older /api/v1/ path is tried if v2 answers 404.
      return [{url: `https://cryptopanic.com/api/developer/v2/posts/?${params}`, fallback: `https://cryptopanic.com/api/v1/posts/?${params}`}];
    },
    parse: (json, received) => (Array.isArray(json?.results) ? json.results : []).map(post => item({
      service: 'cryptopanic', id: post.id, title: post.title,
      url: post.original_url || post.url || (post.id ? `https://cryptopanic.com/news/${post.id}/${post.slug || ''}` : ''),
      description: post.description || post.metadata?.description || '',
      published: Date.parse(post.published_at || post.created_at), received,
      symbols: (post.currencies || post.instruments || []).map(c => String(c.code || '').toUpperCase()),
      source: post.source?.title ? `${post.source.title} · CryptoPanic` : 'CryptoPanic'
    })).filter(Boolean)
  },
  // Company news for watched stocks plus the crypto category. Free plan: about 60 requests per minute.
  finnhub: {
    title: 'Finnhub', signup: 'https://finnhub.io/register', intervalMs: 15000,
    requests: (token, watch, now) => [
      ...watch.stocks.map(symbol => ({url: `https://finnhub.io/api/v1/company-news?${new URLSearchParams({symbol, from: ymd(now - 86400000), to: ymd(now), token})}`, symbol})),
      {url: `https://finnhub.io/api/v1/news?${new URLSearchParams({category: 'crypto', token})}`}
    ],
    parse: (json, received, request) => (Array.isArray(json) ? json : []).map(news => item({
      service: 'finnhub', id: news.id, title: news.headline, url: news.url, description: news.summary,
      published: Number(news.datetime) * 1000, received,
      symbols: [...String(news.related || '').split(','), request.symbol || ''].map(s => s.trim().toUpperCase()),
      source: news.source ? `${news.source} · Finnhub` : 'Finnhub'
    })).filter(Boolean)
  }
};

// Watched assets come from the user's priority words: tickers they wrote (BTC, ETH, SOL, NVDA).
export function watchFromKeywords(keywords) {
  const words = new Set(String(keywords || '').split(',').map(w => w.trim().toUpperCase()).filter(Boolean));
  const crypto = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'ADA', 'BNB'].filter(c => words.has(c));
  // A stock ticker counts only if the user wrote it in capitals (NVDA), so a name like «Trump» is not a ticker.
  const typed = String(keywords || '').split(',').map(w => w.trim()).filter(Boolean);
  const stocks = [...new Set(typed.filter(w => /^[A-Z]{2,5}$/.test(w)))].filter(w => !crypto.includes(w) && !['CEO', 'USA', 'ETF', 'SEC', 'FED', 'AI'].includes(w)).slice(0, 5);
  return {crypto: crypto.length ? crypto : ['BTC', 'ETH', 'SOL'], stocks: stocks.length ? stocks : ['NVDA']};
}

export class KeyedFeed {
  constructor({id, getToken, getWatch, onArticle, onState, fetchImpl = fetch, now = () => Date.now()}) {
    Object.assign(this, {id, service: services[id], getToken, getWatch, onArticle, onState, fetchImpl, now});
    this.state = {id, title: this.service.title, signup: this.service.signup, hasKey: false, ok: false, status: 'idle', checked: null, receivedCount: 0, lastNewsAt: null, message: 'Ключ не добавлен.'};
    this.next = 0; this.busy = false;
  }
  setState(patch) { this.state = {...this.state, ...patch}; if (!this.stopped) this.onState(this.state); }
  async getJson(url) {
    // The key is part of the URL (the services' scheme); errors never include the URL.
    const response = await this.fetchImpl(url, {headers: {accept: 'application/json'}, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000)});
    if (!response.ok) return {status: response.status};
    const chunks = []; let size = 0;
    for await (const chunk of response.body) { size += chunk.length; if (size > 2 * 1024 * 1024) throw new Error('size'); chunks.push(Buffer.from(chunk)); }
    return {status: response.status, json: JSON.parse(Buffer.concat(chunks).toString('utf8'))};
  }
  async tick() {
    if (this.busy || this.stopped) return;
    const token = this.getToken();
    if (Boolean(token) !== this.state.hasKey) this.setState({hasKey: Boolean(token), message: token ? 'Ключ сохранён, проверка в ближайшее время.' : 'Ключ не добавлен.', status: token ? 'idle' : 'off', ok: false});
    if (!token || this.now() < this.next) return;
    this.busy = true; this.next = this.now() + this.service.intervalMs;
    try {
      let count = 0, denied = 0, limited = 0, answered = 0;
      for (const request of this.service.requests(token, this.getWatch(), this.now())) {
        let result = await this.getJson(request.url);
        if (result.status === 404 && request.fallback) result = await this.getJson(request.fallback);
        if (result.status === 401 || result.status === 403) { denied++; continue; }
        if (result.status === 429) { limited++; continue; }
        if (!result.json) continue;
        answered++;
        for (const article of this.service.parse(result.json, this.now(), request).reverse()) if (!this.stopped && this.onArticle(article)?.changed) count++;
      }
      if (denied && !answered) { this.next = this.now() + 3600000; return this.setState({ok: false, status: 'denied', checked: this.now(), message: `${this.service.title} отклонил ключ. Проверьте его в личном кабинете сервиса. Повтор через час.`}); }
      if (limited && !answered) { this.next = this.now() + 600000; return this.setState({ok: false, status: 'error', checked: this.now(), message: `${this.service.title}: превышен лимит бесплатного плана. Пауза 10 минут.`}); }
      if (!answered) { this.next = this.now() + 120000; return this.setState({ok: false, status: 'error', checked: this.now(), message: `${this.service.title} не ответил. Повтор через 2 минуты.`}); }
      this.setState({ok: true, status: 'ok', checked: this.now(), receivedCount: this.state.receivedCount + count, lastNewsAt: count ? this.now() : this.state.lastNewsAt, message: `Проверяется каждые ${this.service.intervalMs / 1000} с.`});
    } catch {
      if (!this.stopped) { this.next = this.now() + 120000; this.setState({ok: false, status: 'error', checked: this.now(), message: `${this.service.title} недоступен: ошибка сети или формата. Повтор через 2 минуты.`}); }
    } finally { this.busy = false; }
  }
  stop() { this.stopped = true; }
}
