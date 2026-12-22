import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { decodeEntities } from './public/entities.js';

export const defaults = {
  interval: 10,
  streamEnabled: false,
  apiFallback: true,
  apiInterval: 30,
  priorityKeywords: 'Трамп, Trump, NVIDIA, Нвидиа',
  flashPriority: true,
  topics: [
    { id: 'crypto', name: 'Криптовалюты', color: '#f6b76b', icon: 'bitcoin', keywords: 'bitcoin, btc, ethereum, eth, crypto, крипто, биткоин, solana, blockchain', exclude: '', children: [
      { name: 'Bitcoin и ETF', keywords: 'bitcoin, btc, etf, биткоин' },
      { name: 'Биржи и безопасность', keywords: 'binance, coinbase, hack, exploit, взлом, exchange' }
    ] },
    { id: 'stocks', name: 'Акции', color: '#87bdff', icon: 'chart', keywords: 'stock, shares, earnings, nvidia, nvda, tesla, tsla, apple, aapl, nasdaq, акции, отчетност', exclude: '', children: [
      { name: 'Технологии', keywords: 'nvidia, nvda, apple, aapl, microsoft, msft, tesla, tsla, semiconductor' }
    ] },
    { id: 'macro', name: 'Макроэкономика', color: '#c5adff', icon: 'globe', keywords: 'federal reserve, fed, inflation, interest rate, cpi, payroll, gdp, фрс, инфляц, ставк', exclude: '', children: [] },
    { id: 'policy', name: 'Регулирование', color: '#f7a5bd', icon: 'shield', keywords: 'sec, regulation, lawsuit, sanction, regulator, регулир, санкц, legislation', exclude: '', children: [] }
  ],
  sources: [
    { id: 'cointelegraph', name: 'Cointelegraph', url: 'https://cointelegraph.com/rss', enabled: true },
    { id: 'coindesk', name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', enabled: true },
    { id: 'cnbc', name: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', enabled: true },
    { id: 'fed', name: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml', enabled: true },
    // Fastest free feeds measured on 2026-11-30 (several items within the last hour, newest 4–20 minutes old).
    { id: 'seekingalpha', name: 'Seeking Alpha · Market News', url: 'https://seekingalpha.com/market_currents.xml', enabled: true },
    { id: 'nasdaq', name: 'Nasdaq · Markets', url: 'https://www.nasdaq.com/feed/rssoutbound?category=Markets', enabled: true },
    { id: 'wsj-markets', name: 'WSJ · Markets', url: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain', enabled: true },
    { id: 'theblock', name: 'The Block', url: 'https://www.theblock.co/rss.xml', enabled: true },
    { id: 'decrypt', name: 'Decrypt', url: 'https://decrypt.co/feed', enabled: true }
  ],
  ticker: ['NASDAQ:NVDA', 'NASDAQ:AAPL', 'NASDAQ:TSLA', 'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'AMEX:SPY'],
  charts: ['BINANCE:BTCUSDT', 'NASDAQ:NVDA', 'NASDAQ:TSLA'],
  ollamaModel: ''
};

const words = value => String(value || '').split(',').map(x => x.trim().toLocaleLowerCase()).filter(Boolean);
// Case endings only: vowels plus в/г/й/м/х («-ами», «-ого», «-ией»), never other consonants,
// so «Трамп» finds «Трампа»/«Трампом» but not «трамплин», «Индия» does not find «индикатор».
const RU_ENDING = '[аеиоуыэюяйвмхг]{0,3}';
// Drop an ending the keyword was written with: «Нвидия» → «нвиди», «генеральный» → «генеральн».
const ruStem = word => word.length > 5 && /(ый|ий|ой)$/u.test(word) ? word.slice(0, -2) : /[ая]$/u.test(word) ? word.slice(0, -1) : word;
export function contains(text, word) {
  // ё and е are written interchangeably in news: fold both sides.
  if (/\p{Script=Cyrillic}/u.test(word)) { text = text.replace(/ё/g, 'е'); word = word.replace(/ё/g, 'е'); }
  if (/^\p{Script=Cyrillic}+$/u.test(word)) {
    // Up to 3 letters («ЕС», «газ», «ФРС») — whole word only, otherwise «ЕС» would match «если».
    if (word.length <= 3) return new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'iu').test(text);
    // Names and stems decline: «Трамп» → «Трампа», «санкц» → «санкции»; a final а/я is an ending: «Нвидия» → «Нвидии».
    const stem = ruStem(word);
    if (new RegExp(`(?<![\\p{L}\\p{N}])${stem}${RU_ENDING}(?![\\p{L}\\p{N}])`, 'iu').test(text)) return true;
    // Longer stems keep the old substring rule, e.g. «инфляц» inside «гиперинфляция».
    return word.length > 5 && text.includes(word);
  }
  // Phrases with Russian words decline word by word: «Джером Пауэлл» → «Джерома Пауэлла», «глава NVIDIA» → «главы NVIDIA».
  const tokens = word.split(/\s+/);
  if (tokens.length > 1 && /\p{Script=Cyrillic}/u.test(word) && tokens.every(token => /^[\p{L}\p{N}]+$/u.test(token))) {
    const parts = tokens.map(token => /^\p{Script=Cyrillic}{4,}$/u.test(token) ? ruStem(token) + RU_ENDING : token);
    if (new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('\\s+')}(?![\\p{L}\\p{N}])`, 'iu').test(text)) return true;
  }
  // Short Latin tickers match whole words: ETH must not match "whether".
  if (/^[\p{L}\p{N}]{1,5}$/u.test(word)) {
    return new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'iu').test(text);
  }
  return text.includes(word);
}
export function classify(item, topics) {
  const text = `${item.title} ${item.description}`.toLocaleLowerCase();
  return topics.flatMap(t => {
    if (words(t.exclude).some(w => contains(text, w))) return [];
    const children = t.children.filter(c => words(c.keywords).some(w => contains(text, w))).map(c => c.name);
    return children.length || words(t.keywords).some(w => contains(text, w)) ? [{ id: t.id, children }] : [];
  });
}
export function priorityMatches(item,keywords) {
  const original=`${item.title} ${item.description}`,text=original.toLocaleLowerCase();
  // Provider ticker tags (Benzinga "stocks") count too: a priority word «BTC» matches an article tagged $BTC.
  const symbols=new Set(String(item.symbols||'').toLocaleLowerCase().split(',').filter(Boolean));
  // Short Latin priority words are tickers (BTC, ETH, SOL): match them only in capitals, so «Sol-Gel» or «Eth»
  // inside a name do not count. The user may type them in any case.
  const ticker=word=>/^[a-z]{2,4}$/.test(word)&&new RegExp(`(?<![\\p{L}\\p{N}$])\\$?${word.toUpperCase()}(?![\\p{L}\\p{N}])`,'u').test(original);
  return [...new Set(words(keywords).filter(word=>symbols.has(word)||(/^[a-z]{2,4}$/.test(word)?ticker(word):contains(text,word))))];
}
export function plain(value) {
  const str = typeof value === 'object' && value ? (value['#text'] || '') : String(value || '');
  // Entities are decoded after tags are removed, so decoded '<' stays text (it is escaped when shown).
  return decodeEntities(str.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
export function safeLink(value) {
  try { const u = new URL(String(value)); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : ''; } catch { return ''; }
}
export function canonical(value) {
  const u = new URL(value); u.hash = '';
  for (const key of [...u.searchParams.keys()]) if (/^utm_|^(fbclid|gclid)$/i.test(key)) u.searchParams.delete(key);
  return u.href;
}
export function parseFeed(xml, now = Date.now()) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DTD и XML-сущности запрещены');
  if (XMLValidator.validate(xml) !== true) throw new Error('Источник вернул некорректный XML');
  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', processEntities: false, parseTagValue: false }).parse(xml);
  const feed = parsed.rss?.channel || parsed.feed || parsed['rdf:RDF'];
  if (!feed) throw new Error('Ожидалась RSS- или Atom-лента');
  const list = feed.item || feed.entry || parsed['rdf:RDF']?.item || [];
  return (Array.isArray(list) ? list : [list]).slice(0, 250).flatMap(item => {
    let link = item.link;
    if (Array.isArray(link)) link = link.find(l => l['@rel'] === 'alternate' || !l['@rel']);
    if (typeof link === 'object') link = link['@href'] || link['#text'];
    const url = safeLink(link);
    const title = plain(item.title).slice(0, 800);
    if (!url || !title) return [];
    const rawDate = Date.parse(item.pubDate || item.published || item.updated || item['dc:date']);
    const published = Number.isFinite(rawDate) && rawDate <= now + 300000 ? rawDate : now;
    return [{ title, description: plain(item.description || item.summary || item['content:encoded'] || item.content).slice(0, 4000), url: canonical(url), published, publishedKnown:Number.isFinite(rawDate) && rawDate<=now+300000,
      fingerprint: createHash('sha256').update(title.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).digest('hex') }];
  });
}

export function publicAddress(address) {
  let ip = address.toLowerCase();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (isIP(ip) === 4) {
    const [a,b] = ip.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && [18,19].includes(b)));
  }
  // Only globally routable unicast IPv6, excluding transition networks.
  return isIP(ip) === 6 && /^[23]/.test(ip) && !ip.startsWith('2001:') && !ip.startsWith('2002:');
}
export async function validateSourceUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Укажите полный HTTPS-адрес RSS'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('RSS должен иметь публичный HTTPS-адрес без пароля и нестандартного порта');
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
  if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw new Error('Локальные и служебные адреса источников запрещены');
  return url;
}

const bounded = (v, max, label) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Error(`${label}: заполните поле (до ${max} символов)`);
  return v.trim();
};
export function validateSettings(input) {
  const result = { interval: Number(input.interval), streamEnabled:Boolean(input.streamEnabled), apiFallback:input.apiFallback===undefined?true:Boolean(input.apiFallback), apiInterval:input.apiInterval===undefined?30:Number(input.apiInterval), priorityKeywords:String(input.priorityKeywords || '').slice(0,2000), flashPriority:Boolean(input.flashPriority), topics: [], sources: [], ticker: [], charts: [], ollamaModel: '' };
  if (![10,15,30,60,120,300].includes(result.interval)) throw new Error('Недопустимый интервал проверки');
  if (![10,15,30,60].includes(result.apiInterval)) throw new Error('Недопустимый интервал News API');
  if (!Array.isArray(input.topics) || input.topics.length > 30) throw new Error('Допускается до 30 тем');
  const ids = new Set();
  result.topics = input.topics.map(t => {
    const id = bounded(t.id, 60, 'ID темы');
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw new Error('ID тем должны быть уникальны');
    ids.add(id);
    if (!/^#[0-9a-f]{6}$/i.test(t.color)) throw new Error('Неверный цвет темы');
    if (!['bitcoin','chart','globe','shield','bolt','building'].includes(t.icon)) throw new Error('Неизвестная иконка');
    if (!Array.isArray(t.children) || t.children.length > 20) throw new Error('Допускается до 20 подтем');
    return { id, name: bounded(t.name, 70, 'Название темы'), color: t.color, icon: t.icon,
      keywords: String(t.keywords || '').slice(0, 2000), exclude: String(t.exclude || '').slice(0,1000),
      children: t.children.map(c => ({ name: bounded(c.name,70,'Подтема'), keywords: bounded(c.keywords,1000,'Слова подтемы') })) };
  });
  if (!Array.isArray(input.sources) || input.sources.length > 20) throw new Error('Допускается до 20 источников');
  const sourceIds = new Set();
  result.sources = input.sources.map(s => {
    const id = bounded(s.id,60,'ID источника');
    if (!/^[\w-]+$/.test(id) || sourceIds.has(id)) throw new Error('ID источников должны быть уникальны');
    sourceIds.add(id);
    return { id, name: bounded(s.name,70,'Имя источника'), url: bounded(s.url,2000,'Адрес RSS'), enabled: Boolean(s.enabled) };
  });
  const symbol = s => {
    const v = bounded(s,60,'Тикер').toUpperCase();
    if (!/^[A-Z0-9_]+:[A-Z0-9_.!/-]+$/.test(v)) throw new Error('Тикер: используйте формат NASDAQ:AAPL или BINANCE:BTCUSDT');
    return v;
  };
  if (!Array.isArray(input.ticker) || input.ticker.length < 1 || input.ticker.length > 20) throw new Error('Бегущая строка: от 1 до 20 инструментов');
  if (!Array.isArray(input.charts) || input.charts.length !== 3) throw new Error('Выберите ровно 3 инструмента для графиков');
  result.ticker = [...new Set(input.ticker.map(symbol))]; result.charts = input.charts.map(symbol);
  if (input.watchlist !== undefined) {
    if (!Array.isArray(input.watchlist) || input.watchlist.length > 60) throw new Error('Мои активы: до 60 позиций');
    const seen = new Set();
    result.watchlist = input.watchlist.map(entry => {
      const symbol = String(entry?.symbol || '').toUpperCase();
      if (!/^[A-Z0-9.]{1,10}$/.test(symbol) || seen.has(symbol)) throw new Error('Мои активы: неверный тикер');
      seen.add(symbol);
      const aspects = Array.isArray(entry.aspects) ? [...new Set(entry.aspects.map(String))].filter(a => /^[a-z]{2,12}$/.test(a)).slice(0, 12) : [];
      return {symbol, type: entry.type === 'crypto' ? 'crypto' : 'stock', aspects: aspects.length ? aspects : ['all'], words: String(entry.words || '').slice(0, 500)};
    });
  }
  result.ollamaModel = String(input.ollamaModel || '').trim();
  if (result.ollamaModel.length > 100 || (result.ollamaModel && !/^[\w.:-]+$/.test(result.ollamaModel))) throw new Error('Недопустимое имя модели Ollama');
  return result;
}

export function digest(items, topics) {
  const groups = topics.map(t => ({ id: t.id, name: t.name, color: t.color, icon: t.icon, items: items.filter(x => x.tags.some(a => a.id === t.id)) }));
  groups.push({ id:'other', name:'Другие новости', color:'#b0bbc5', icon:'globe', items:items.filter(x => !x.tags.length) });
  return groups.filter(g => g.items.length).map(g => ({ ...g, count:g.items.length, items:g.items.slice(0,5).map(x => ({ id:x.id, title:x.title, url:x.url, source:x.source, published:x.published,
    excerpt:(x.description.match(/^.{30,400}?[.!?](?:\s|$)/)?.[0] || x.description.slice(0,280)).trim() })) }));
}

// Benzinga's stream also carries machine translations of English stories (Korean, Japanese, Spanish,
// French, German…) under /content/<id>/. The app shows English and Russian only, so other languages are
// recognised by script (CJK, Arabic…) and, for Latin-script languages, by their common short words.
const LANGUAGE_WORDS = {
  en: 'the and of to for is on with as at by from after its are has will this that how much would be invested years ago today worth stock shares',
  es: 'el los las del y que por para con hoy años invertidos dólares valdrían así cuánto una sería',
  fr: 'le les des du et pour dans aujourd ans investis vaudraient voici combien une serait',
  de: 'der die das und vor jahren wäre heute aus geworden mit für ein eine so viel investiert',
  pt: 'os do da na no em que investidos hoje anos seriam veja quanto valeriam uma',
  it: 'il lo gli di della che oggi anni investiti varrebbero ecco quanto una sarebbe',
  tr: 've bir bu için yıl önce yatırılan bugün kaç değerinde son yılda yatırım ne kadar hissesine kazanırdınız'
};
const LANGUAGE_SETS = Object.fromEntries(Object.entries(LANGUAGE_WORDS).map(([lang, list]) => [lang, new Set(list.split(' '))]));
export function guessLanguage(text) {
  const tokens = String(text || '').toLowerCase().match(/\p{L}+/gu) || [];
  // Turkish dotless ı / ş / ğ / İ do not occur in English or Russian.
  if ((String(text || '').match(/[ışğİ]/g) || []).length >= 2) return 'tr';
  const scores = Object.fromEntries(Object.keys(LANGUAGE_SETS).map(lang => [lang, tokens.filter(t => LANGUAGE_SETS[lang].has(t)).length]));
  const [best, score] = Object.entries(scores).filter(([lang]) => lang !== 'en').sort((a, b) => b[1] - a[1])[0];
  return score >= 3 && score > scores.en ? best : 'en';
}
export function isForeignEdition(item) {
  const text = String(item.title || '') + ' ' + String(item.description || '');
  const translation = /^https:\/\/www\.benzinga\.com\/content\/\d+\//.test(String(item.url || '')) && !item.publishedKnown && !item.published_known;
  const letters = String(item.title || '').match(/\p{L}/gu) || [];
  const readable = letters.filter(ch => /[\p{Script=Latin}\p{Script=Cyrillic}]/u.test(ch)).length;
  const cyrillic = /\p{Script=Cyrillic}/u.test(text);
  return translation || (letters.length >= 6 && readable / letters.length < 0.6) || (!cyrillic && guessLanguage(text) !== 'en');
}
