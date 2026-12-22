// Publisher-provided summary of an article page: <meta property="og:description">, twitter:description
// or <meta name="description">. This is the text sites themselves publish for link previews; nothing is
// generated or rewritten here. Returns '' when the page has no usable summary.
import { plain } from './core.mjs';

const META = /<meta\b[^>]*>/gi;
const attribute = (tag, name) => {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
};

export function extractSummary(html, title = '') {
  const head = String(html || '').slice(0, 300_000); // meta tags live in <head>
  const found = {};
  for (const tag of head.match(META) || []) {
    const key = (attribute(tag, 'property') || attribute(tag, 'name')).toLowerCase();
    if (['og:description', 'twitter:description', 'description'].includes(key) && !found[key]) found[key] = plain(plain(attribute(tag, 'content'))); // twice: entity-encoded tags (&lt;b&gt;) are decoded, then stripped
  }
  const candidates = [found['og:description'], found['twitter:description'], found.description].filter(Boolean);
  const normalise = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const best = candidates.find(text => text.length >= 40 && normalise(text) !== normalise(title));
  return best ? best.slice(0, 600) : '';
}
