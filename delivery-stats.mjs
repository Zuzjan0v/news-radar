// Delivery delay per source: from the provider's publication time to the first time this app saw the article.
// Only articles published while the app was running count (startup backlog would look like hours of "delay"),
// and only when the source gave a real publication time.
const WARMUP_MS = 60000; // the first poll after start fetches older items; ignore publications in the first minute

export function sourceLabel(row) {
  if (row.transport === 'stream') return 'Benzinga · WebSocket';
  if (row.transport === 'api') return !row.source || row.source === 'Benzinga' ? 'Benzinga · News API' : row.source.replace(/^.* · (CryptoPanic|Finnhub)$/, '$1');
  return row.source;
}

// since: {sourceLabel: time the app started reading that source}; earlier publications are backlog.
export function deliveryStats(rows, runs, {from, to, since = {}}) {
  const covered = time => runs.some(run => time >= run.start + WARMUP_MS && time <= run.end);
  const groups = new Map();
  for (const row of rows) {
    if (!row.published_known || row.published < from || row.published >= to || !covered(row.published)) continue;
    const received = row.first_received ?? row.received;
    const label = sourceLabel(row);
    if (row.published < (since[label] ?? 0) + WARMUP_MS) continue;
    const group = groups.get(label) || {name: label, transport: row.transport, delays: [], clockAhead: 0};
    // A publication stamped after our receipt means the source clock runs ahead: count it as 0, report it separately.
    const delay = received - row.published;
    if (delay < 0) group.clockAhead++;
    group.delays.push(Math.max(0, delay));
    groups.set(label, group);
  }
  const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return [...groups.values()].map(({name, transport, delays, clockAhead}) => {
    const sorted = delays.sort((a, b) => a - b);
    return {name, transport, count: sorted.length, median: quantile(sorted, 0.5), p90: quantile(sorted, 0.9), max: sorted.at(-1),
      withinMinute: sorted.filter(value => value <= 60000).length, clockAhead};
  }).sort((a, b) => a.median - b.median);
}
