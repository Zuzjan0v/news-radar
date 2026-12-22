// The user's watched assets (BTC, ETH, SOL, NVDA… from priority words): which news is about them,
// minute prices, price moves after a story, surges of distinct news, and an «while you were away» digest.
import { extractTickers } from './public/tickers.js';

// Which watched assets a story is about: provider ticker tags first, then names/tickers found in the text.
// Small memo so repeated scans (feed, digest, reactions, surge) do not re-run the regexes per story.
const memo = (limit = 6000) => { const map = new Map(); return (key, make) => { if (map.has(key)) return map.get(key); if (map.size > limit) map.clear(); const value = make(); map.set(key, value); return value; }; };
const assetMemo = memo();
export function assetsOf(item, watch) {
  const all = [...watch.crypto, ...watch.stocks];
  return assetMemo(`${all.join(',')}|${item.symbols || ''}|${item.title}|${item.description || ''}`, () => {
    return all.filter(symbol => mentions(item, symbol));
  });
}

// Same story from different sources: titles that share most of their meaningful words.
const STOP = new Set('the a an of to in on for and or as at by with from is are its it this that after over new says report reports amid'.split(' '));
// Numbers count ("$58,000" vs "$60,000" are different stories); very short titles never merge by words.
const tokenMemo = memo();
const tokens = title => tokenMemo(String(title), () => new Set(String(title).toLowerCase().match(/[\p{L}\p{N}$]+/gu)?.filter(t => (t.length > 2 || /\d/.test(t)) && !STOP.has(t)) || []));
export function sameStory(a, b) {
  const x = tokens(a), y = tokens(b);
  if (x.size < 3 || y.size < 3) return false;
  let shared = 0; for (const t of x) if (y.has(t)) shared++;
  return shared / Math.min(x.size, y.size) >= 0.6;
}
// Groups rows into distinct stories (newest first); a row joins the cluster whose headline it matches.
export function clusterStories(rows) {
  const clusters = [], byFingerprint = new Map();
  for (const row of rows) {
    const match = byFingerprint.get(row.fingerprint) || clusters.find(cluster => sameStory(cluster.head.title, row.title));
    if (match) match.rows.push(row); else { const cluster = {head: row, rows: [row]}; clusters.push(cluster); if (row.fingerprint) byFingerprint.set(row.fingerprint, cluster); }
  }
  return clusters;
}

// Minute closes: Binance for crypto (BTC → BTCUSDT), Yahoo Finance for stocks (incl. pre/post market).
const MINUTE = 60000, CRYPTO_BUCKET = 1000 * MINUTE;
export class PriceBook {
  constructor({fetchImpl = fetch, now = () => Date.now(), isCrypto}) {
    Object.assign(this, {fetchImpl, now, isCrypto});
    this.series = new Map(); this.loaded = new Map(); this.pending = new Map();
  }
  store(asset, minute, close) {
    if (!Number.isFinite(close) || close <= 0) return;
    if (!this.series.has(asset)) this.series.set(asset, new Map());
    this.series.get(asset).set(minute, close);
  }
  async json(url) {
    const response = await this.fetchImpl(url, {headers: {'User-Agent': 'PersonalNewsRadar/1.0 (personal news reader)', Accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }
  async load(key, task) {
    if (this.pending.has(key)) return this.pending.get(key);
    const promise = task().finally(() => this.pending.delete(key));
    this.pending.set(key, promise); return promise;
  }
  // Make sure minute prices around [from, to] are cached; the bucket that contains "now" refreshes every minute.
  async ensure(asset, from, to) {
    const now = this.now();
    if (this.isCrypto(asset)) {
      for (let bucket = Math.floor(from / CRYPTO_BUCKET) * CRYPTO_BUCKET; bucket <= Math.min(to, now); bucket += CRYPTO_BUCKET) {
        const key = `${asset}:${bucket}`, live = bucket + CRYPTO_BUCKET > now - MINUTE;
        if (this.loaded.has(key) && (!live || now - this.loaded.get(key) < MINUTE)) continue;
        await this.load(key, async () => {
          const rows = await this.json(`https://api.binance.com/api/v3/klines?symbol=${asset}USDT&interval=1m&startTime=${bucket}&limit=1000`);
          for (const k of rows) this.store(asset, Math.floor(k[0] / MINUTE), Number(k[4]));
          this.loaded.set(key, now);
        });
      }
    } else {
      const key = `${asset}:yahoo`;
      if (this.loaded.has(key) && now - this.loaded.get(key) < MINUTE) return;
      await this.load(key, async () => {
        const data = await this.json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(asset)}?interval=1m&range=5d&includePrePost=true`);
        const result = data?.chart?.result?.[0], times = result?.timestamp || [], closes = result?.indicators?.quote?.[0]?.close || [];
        times.forEach((t, i) => this.store(asset, Math.floor(t * 1000 / MINUTE), Number(closes[i])));
        this.loaded.set(key, now);
      });
    }
  }
  // Last close at or before time t (up to 30 min back: markets may be quiet or closed). null when unknown.
  priceAt(asset, t) {
    const series = this.series.get(asset); if (!series) return null;
    const minute = Math.floor(t / MINUTE);
    for (let m = minute; m >= minute - 30; m--) if (series.has(m)) return series.get(m);
    return null;
  }
}

// Price change after a story: from the publication minute to +5, +15, +60 minutes (or to now, if sooner).
export async function moveAfter(book, asset, start, now = Date.now()) {
  await book.ensure(asset, start - 31 * MINUTE, Math.min(now, start + 61 * MINUTE));
  const base = book.priceAt(asset, start);
  if (!base) return null;
  const points = [];
  for (const [minutes, label] of [[5, '5 мин'], [15, '15 мин'], [60, '1 ч']]) {
    const at = start + minutes * MINUTE;
    if (at > now) { const latest = book.priceAt(asset, now); if (latest) points.push({label: `сейчас (${Math.max(1, Math.round((now - start) / MINUTE))} мин)`, pct: (latest / base - 1) * 100, live: true}); break; }
    const price = book.priceAt(asset, at); if (price) points.push({label, pct: (price / base - 1) * 100});
  }
  return {asset, base, points};
}

// ===== Watchlist: followed assets with chosen aspects (see public/catalog.js) =====
import { CATALOG, ASPECTS, catalogBySymbol } from './public/catalog.js';

// Until the user saves a list, it is derived from the priority words (BTC, ETH, SOL, NVDA…), following everything.
export function effectiveWatchlist(config) {
  if (Array.isArray(config.watchlist)) return config.watchlist;
  const typed = String(config.priorityKeywords || '').split(',').map(w => w.trim()).filter(Boolean);
  const upper = new Set(typed.map(w => w.toUpperCase()));
  const crypto = CATALOG.filter(a => a.type === 'crypto' && upper.has(a.symbol)).map(a => a.symbol);
  const stocks = [...new Set(typed.filter(w => /^[A-Z]{2,5}$/.test(w)))].filter(w => catalogBySymbol.get(w)?.type === 'stock');
  return [...crypto, ...stocks].map(symbol => ({symbol, type: catalogBySymbol.get(symbol).type, aspects: ['all'], words: ''}));
}
export function watchFrom(list) {
  const crypto = [], stocks = [];
  for (const entry of list) ((catalogBySymbol.get(entry.symbol)?.type || entry.type) === 'crypto' ? crypto : stocks).push(entry.symbol);
  return {crypto, stocks};
}

const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Word matching: all-caps short words (SEC, CEO, AI, ETF) are case-sensitive whole words; others match at a word start.
const wordMemo = memo(2000);
function wordRegex(word) {
  return wordMemo(word, () => /^[A-Z0-9$.]{2,6}$/.test(word)
    ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(word)}(?![\\p{L}\\p{N}])`, 'u')
    : new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(word)}`, 'iu'));
}
const hasWord = (text, word) => wordRegex(word).test(text);
const splitWords = value => String(value || '').split(',').map(w => w.trim()).filter(w => w.length >= 2);

// Is the story about this asset? Provider ticker tags, $TICKER / (NASDAQ: TICKER), the ticker itself (3+ letters), or a name.
const nameMemo = memo(500);
function nameRegexes(asset) {
  return nameMemo(asset.symbol, () => [
    // Latin names are case-sensitive (Apple ≠ apple); Russian names match with endings («Нвидии»).
    ...asset.names.map(name => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, 'u')),
    ...asset.ru.map(name => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name.length > 4 && /[ая]$/.test(name) ? name.slice(0, -1) : name)}`, 'iu'))
  ]);
}
export function mentions(item, symbol) {
  if (String(item.symbols || '').split(',').includes(symbol)) return true;
  const text = `${item.title} ${item.description || ''}`, asset = catalogBySymbol.get(symbol), sym = escapeRe(symbol);
  if (new RegExp(`(\\$|: ?)${sym}(?![A-Za-z0-9])`).test(text)) return true;
  if (symbol.length >= 3 && new RegExp(`(?<![A-Za-z0-9])${sym}(?![A-Za-z0-9])`).test(text)) return true;
  return asset ? nameRegexes(asset).some(re => re.test(text)) : false;
}

// Labels for a story from the watchlist: «NVDA», «NVDA · руководство», «NVDA · Blackwell» (own words).
const SHORT = {price: 'цена', leaders: 'руководство', earnings: 'отчёты', analysts: 'аналитики', products: 'продукты', deals: 'сделки', regulation: 'регулирование', insiders: 'инсайдеры', etf: 'ETF', network: 'сеть', exchanges: 'биржи', whales: 'киты'};
export function watchMatches(item, list) {
  const text = `${item.title} ${item.description || ''}`, labels = [];
  for (const entry of list) {
    const custom = splitWords(entry.words).find(word => hasWord(text, word));
    if (custom) { labels.push(`${entry.symbol} · ${custom}`); continue; }
    if (!mentions(item, entry.symbol)) continue;
    if (entry.aspects.includes('all')) { labels.push(entry.symbol); continue; }
    const type = catalogBySymbol.get(entry.symbol)?.type || entry.type || 'stock';
    const hit = (ASPECTS[type] || ASPECTS.stock).find(aspect => entry.aspects.includes(aspect.id) && aspect.words.some(word => hasWord(text, word)));
    if (hit) labels.push(`${entry.symbol} · ${SHORT[hit.id] || hit.label}`);
  }
  return labels;
}
