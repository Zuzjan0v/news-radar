// Company and coin tickers mentioned in a news text. Only unambiguous forms count, so ordinary
// capitalised words are not mistaken for tickers:
//   "(NASDAQ: NVDA)", "(NYSE:KO)"  — exchange notation used by press releases and Benzinga
//   "$TSLA"                         — cashtag
//   symbols the user already follows (ticker strip and charts), as whole words: "NVDA", "BTC"
const EXCHANGE = /\((?:NASDAQ|NYSE(?:\s+American)?|AMEX|OTC(?:QX|QB)?|TSX|LSE|HKEX|XETRA|CBOE)\s*:\s*([A-Z][A-Z0-9.]{0,6})\)/g;
const CASHTAG = /(^|[^\w$])\$([A-Z]{1,5})\b/g;
const CRYPTO_QUOTES = /(USDT|USDC|USD|BUSD|EUR)$/;

// "NASDAQ:NVDA" -> ["NVDA"], "BINANCE:BTCUSDT" -> ["BTCUSDT","BTC"]
export function followedSymbols(symbols = []) {
  const result = new Set();
  for (const raw of symbols) {
    const symbol = String(raw || '').split(':').pop().toUpperCase().trim();
    if (!/^[A-Z][A-Z0-9.]{1,11}$/.test(symbol)) continue;
    result.add(symbol);
    const base = symbol.replace(CRYPTO_QUOTES, '');
    if (base !== symbol && base.length >= 2) result.add(base);
  }
  return [...result];
}

// Large, frequently covered names. Matched case-sensitively as whole words (Russian names also with
// endings: «Нвидии», «Теслы»), so «apple pie» or «meta-analysis» do not count.
const COMPANIES = {
  NVDA: ['Nvidia', 'NVIDIA', 'Нвидиа', 'Нвидия'], TSLA: ['Tesla', 'Тесла'], AAPL: ['Apple', 'Эппл'],
  MSFT: ['Microsoft', 'Майкрософт'], AMZN: ['Amazon', 'Амазон'], GOOGL: ['Alphabet', 'Google', 'Гугл'],
  META: ['Meta Platforms', 'Meta'], AVGO: ['Broadcom'], AMD: ['Advanced Micro Devices'], INTC: ['Intel', 'Интел'],
  TSM: ['TSMC'], NFLX: ['Netflix'], ORCL: ['Oracle'], PLTR: ['Palantir'], MSTR: ['MicroStrategy', 'Strategy Inc'],
  COIN: ['Coinbase'], JPM: ['JPMorgan'], GS: ['Goldman Sachs'], MS: ['Morgan Stanley'], BAC: ['Bank of America'],
  BRK: ['Berkshire Hathaway'], WMT: ['Walmart'], XOM: ['Exxon'], BA: ['Boeing'], DIS: ['Disney'],
  BTC: ['Bitcoin', 'bitcoin', 'Биткоин', 'биткоин'], ETH: ['Ethereum', 'Ether', 'Эфириум'], SOL: ['Solana'],
  XRP: ['Ripple'], DOGE: ['Dogecoin']
};
const CASE_SENSITIVE_SYMBOLS = Object.keys(COMPANIES).filter(symbol => symbol.length >= 3); // "MS", "BA", "GS" only by name

function wholeWord(source, word) {
  const cyrillic = /\p{Script=Cyrillic}/u.test(word);
  // «Нвидия» → stem «Нвиди» so «Нвидии», «Нвидию» also match; «Тесла» → «Тесл» (+ «ы», «е»).
  const stem = cyrillic && /[ая]$/u.test(word) ? word.slice(0, -1) : word;
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ending = cyrillic ? '[а-яё]{0,3}' : '';
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}${ending}(?![\\p{L}\\p{N}])`, 'u').test(source);
}

export function extractTickers(text, followed = [], limit = 5) {
  const source = String(text || '');
  const found = [];
  const add = symbol => { if (symbol && !found.includes(symbol)) found.push(symbol); };
  for (const match of source.matchAll(EXCHANGE)) add(match[1].replace(/\.$/, ''));
  for (const match of source.matchAll(CASHTAG)) add(match[2]);
  for (const symbol of [...followed, ...CASE_SENSITIVE_SYMBOLS]) {
    // Whole word, case-sensitive: "NVDA" yes, "nvda" or "NVDAX" no.
    const escaped = symbol.replace(/[.]/g, '\\.');
    if (new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`).test(source)) add(symbol);
  }
  for (const [symbol, names] of Object.entries(COMPANIES)) if (names.some(name => wholeWord(source, name))) add(symbol);
  return found.slice(0, limit);
}
