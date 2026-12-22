// Upcoming events that move the user's assets: key US macro releases (from the existing economic calendar,
// Benzinga) and earnings of watched stocks (Finnhub, with the user's key). Nothing is invented: an event without
// a known time is shown by date only, and Finnhub earnings dates are labelled as expected, not confirmed.

// US releases that move crypto and tech stocks; grouped when several lines come at the same minute (CPI m/m, y/y…).
const MACRO = [
  [/Productivity|Unit Labor/i, null], // not a payrolls release
  [/FOMC Press Conference/i, 'Пресс-конференция ФРС'],
  [/FOMC|Interest Rate Decision|Fed(eral)? Funds|Fed Interest/i, 'Решение ФРС по ставке'],
  [/Fed Chair|Powell/i, 'Выступление главы ФРС'],
  [/FOMC Minutes/i, 'Протокол ФРС'],
  [/Core PCE|PCE Price/i, 'Инфляция PCE'],
  [/Core CPI|CPI|Consumer Price/i, 'Инфляция CPI'],
  [/Core PPI|PPI|Producer Price/i, 'Цены производителей PPI'],
  [/Nonfarm Payrolls|Non-Farm Payrolls|Private Nonfarm|Government Payrolls/i, 'Занятость (Nonfarm Payrolls)'],
  [/ADP Nonfarm|ADP Employment/i, 'Занятость ADP'],
  [/Unemployment Rate/i, 'Безработица'],
  [/GDP/i, 'ВВП'],
  [/Retail Sales/i, 'Розничные продажи']
];
export function macroLabel(title) { for (const [re, label] of MACRO) if (re.test(title)) return label; return null; } // first match wins; null = ignore

export function macroEvents(cache, now) {
  const groups = new Map();
  for (const item of cache?.economics?.items || []) {
    if (item.country !== 'USA' || !Number.isFinite(item.at) || item.at < now - 3600000) continue;
    const label = macroLabel(item.title); if (!label) continue;
    const key = `${label}:${item.at}`;
    const group = groups.get(key) || {id: `macro:${key}`, kind: 'macro', title: label, details: [], at: item.at, timeKnown: true, status: 'scheduled', source: 'Экономический календарь (Benzinga)'};
    group.details.push(item.title); groups.set(key, group);
  }
  return [...groups.values()].map(g => ({...g, details: [...new Set(g.details)].slice(0, 4)}));
}

// New York wall-clock time → epoch, DST-aware.
export function newYorkTime(date, hhmm) {
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = hhmm.split(':').map(Number);
  let guess = Date.UTC(y, m - 1, d, hh + 5, mm);
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}).formatToParts(guess).map(p => [p.type, p.value]));
    const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    guess += Date.UTC(y, m - 1, d, hh, mm) - shown;
  }
  return guess;
}

// Finnhub earnings: "bmo" before market open (~08:00 NY), "amc" after close (~16:05 NY), otherwise date only.
export function earningsEvents(rows, watched) {
  return (rows || []).filter(r => watched.includes(String(r.symbol).toUpperCase()) && /^\d{4}-\d{2}-\d{2}$/.test(r.date)).map(r => {
    const hour = String(r.hour || '').toLowerCase(), timeKnown = hour === 'bmo' || hour === 'amc';
    return {id: `earnings:${r.symbol}:${r.date}`, kind: 'earnings', title: `Отчёт ${String(r.symbol).toUpperCase()}`, at: timeKnown ? newYorkTime(r.date, hour === 'bmo' ? '08:00' : '16:05') : newYorkTime(r.date, '00:00'),
      timeKnown, when: hour === 'bmo' ? 'до открытия биржи' : hour === 'amc' ? 'после закрытия биржи' : 'время не объявлено', status: 'expected',
      details: [`Квартал ${r.quarter} · ${r.year}`, r.epsEstimate != null ? `ожидаемая прибыль на акцию ${Number(r.epsEstimate).toFixed(2)} $` : ''].filter(Boolean),
      source: 'Finnhub — ожидаемая дата, компанией не подтверждена'};
  });
}

export class EarningsBook {
  constructor({getToken, getWatched, fetchImpl = fetch, now = () => Date.now()}) {
    Object.assign(this, {getToken, getWatched, fetchImpl, now}); this.rows = []; this.loadedAt = 0; this.loading = null;
  }
  async refresh() {
    const token = this.getToken(), watched = this.getWatched();
    if (!token || !watched.length || this.now() - this.loadedAt < 6 * 3600000 || this.loading) return this.loading;
    this.loading = (async () => {
      const ymd = t => new Date(t).toISOString().slice(0, 10), rows = [];
      for (const symbol of watched) {
        const url = `https://finnhub.io/api/v1/calendar/earnings?${new URLSearchParams({symbol, from: ymd(this.now() - 86400000), to: ymd(this.now() + 200 * 86400000), token})}`;
        const response = await this.fetchImpl(url, {headers: {accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(10000)});
        if (response.ok) rows.push(...((await response.json())?.earningsCalendar || []));
      }
      this.rows = rows; this.loadedAt = this.now();
    })().catch(() => {}).finally(() => { this.loading = null; });
    return this.loading;
  }
}
