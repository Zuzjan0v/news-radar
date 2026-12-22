import { classify } from './core.mjs';

export function migrateStream(db) {
  const columns=new Set(db.prepare('PRAGMA table_info(news)').all().map(c=>c.name));
  for(const [name,definition] of [['transport',"TEXT NOT NULL DEFAULT 'rss'"],['provider_id','TEXT'],['event_time','INTEGER'],['provider_action',"TEXT NOT NULL DEFAULT 'created'"],['published_known','INTEGER NOT NULL DEFAULT 0'],['first_received','INTEGER'],['symbols',"TEXT NOT NULL DEFAULT ''"]]){
    if(!columns.has(name))db.exec(`ALTER TABLE news ADD COLUMN ${name} ${definition}`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS news_provider ON news(provider_id) WHERE provider_id IS NOT NULL');
  // Older RSS code used exactly the receipt timestamp only when the source date was absent/invalid.
  db.exec("UPDATE news SET published_known=1 WHERE transport='rss' AND published_known=0 AND published<>received");
  db.exec('UPDATE news SET first_received=received WHERE first_received IS NULL');
  db.exec('CREATE INDEX IF NOT EXISTS news_received ON news(received DESC,id DESC)');
  const receiptIndex=db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND name='news_first_received'").get();
  if(receiptIndex && !receiptIndex.sql.includes('COALESCE'))db.exec('DROP INDEX news_first_received');
  db.exec('CREATE INDEX IF NOT EXISTS news_first_received ON news(COALESCE(first_received,received))');
}
// transport: the real-time path that delivered this event: 'stream' (WebSocket) or 'api' (REST fallback).
// A row keeps the first real-time path that brought it; an RSS row is upgraded to the real-time path.
export function storeStreamArticle(db,item,topics,transport='stream') {
  if(!['stream','api'].includes(transport))throw new Error('Unknown transport');
  if(item.action==='deleted') {
    const changes=Number(db.prepare('DELETE FROM news WHERE provider_id=?').run(item.providerId).changes);
    return {changed:Boolean(changes),removed:Boolean(changes)};
  }
  const matches=db.prepare('SELECT * FROM news WHERE provider_id=? OR url=? OR fingerprint=? ORDER BY CASE WHEN provider_id=? THEN 0 ELSE 1 END,id').all(item.providerId,item.url,item.fingerprint,item.providerId);
  const existing=matches[0];
  if(['stream','api'].includes(existing?.transport) && (existing.event_time || 0)>(item.eventTime || 0)) return {changed:false};
  // Same visible content already delivered in real time: an API poll repeating it (as 'updated') must not
  // move the receipt time or relabel a WebSocket 'created' event — that would distort the measured delay.
  if(['stream','api'].includes(existing?.transport) && existing.title===item.title && existing.description===item.description && existing.url===item.url) return {changed:false};
  const tags=JSON.stringify(classify(item,topics));
  const keptTransport=['stream','api'].includes(existing?.transport)?existing.transport:transport;
  const firstReceived=Math.min(item.received,...matches.map(row=>row.first_received ?? row.received));
  db.exec('BEGIN');
  try {
    let id;
    if(existing) {
      const starred=matches.some(m=>m.starred)?1:0;
      for(const duplicate of matches.slice(1)) db.prepare('DELETE FROM news WHERE id=?').run(duplicate.id);
      db.prepare("UPDATE news SET title=?,description=?,url=?,fingerprint=?,source=?,published=?,received=?,tags=?,transport=?,provider_id=?,event_time=?,provider_action=?,starred=?,published_known=?,first_received=?,symbols=? WHERE id=?").run(item.title,item.description,item.url,item.fingerprint,item.source||'Benzinga',item.published,item.received,tags,keptTransport,item.providerId,item.eventTime,item.action,starred,item.publishedKnown?1:0,firstReceived,item.symbols||'',existing.id);
      id=existing.id;
    } else {
      id=Number(db.prepare("INSERT INTO news(title,description,url,fingerprint,source,published,received,tags,transport,provider_id,event_time,provider_action,published_known,first_received,symbols) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(item.title,item.description,item.url,item.fingerprint,item.source||'Benzinga',item.published,item.received,tags,transport,item.providerId,item.eventTime,item.action,item.publishedKnown?1:0,firstReceived,item.symbols||'').lastInsertRowid);
    }
    db.exec('COMMIT');return {changed:true,id,created:!existing};
  }catch(error){db.exec('ROLLBACK');throw error;}
}
