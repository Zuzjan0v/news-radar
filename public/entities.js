// Decode HTML entities in plain text. Some feeds encode twice ("&amp;ldquo;"), so a second pass
// handles that. The result is plain text: callers must still escape it before inserting into HTML.
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»',
  bull: '•', middot: '·', trade: '™', reg: '®', copy: '©', euro: '€', pound: '£', yen: '¥', cent: '¢',
  deg: '°', times: '×', divide: '÷', minus: '−', plusmn: '±', frac12: '½', frac14: '¼', frac34: '¾', shy: ''
};
const ENTITY = /&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,8});/gi;

function decodeOnce(text) {
  return text.replace(ENTITY, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      // Skip control characters and invalid code points instead of producing garbage.
      return code > 31 && code !== 127 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : match;
    }
    const value = NAMED[body.toLowerCase()];
    return value === undefined ? match : value;
  });
}

export function decodeEntities(text) {
  const once = decodeOnce(String(text ?? ''));
  return once.includes('&') ? decodeOnce(once) : once;
}
