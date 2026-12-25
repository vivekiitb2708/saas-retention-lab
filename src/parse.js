// Reading files: bytes -> text -> rows -> numbers, dates and months.
// Nothing here guesses silently. When a column can be read two ways the caller is told.

export function decodeBytes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0x50 && b[1] === 0x4b) {
    throw new Error('This is an Excel or zip file. In Excel choose File, Save As, "CSV UTF-8", then open the CSV here.');
  }
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b).replace(/^\uFEFF/, '');
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b).replace(/^\uFEFF/, '');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

function splitRows(text, delimiter) {
  const rows = [];
  let row = [], field = '', quoted = false, line = 1, rowLine = 1;
  const endRow = () => {
    row.push(field); field = '';
    if (row.some((v) => v.trim() !== '')) rows.push({ line: rowLine, cells: row });
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else { if (c === '\n') line++; field += c; }
    } else if (c === '"' && field.trim() === '') { quoted = true; field = ''; }
    else if (c === delimiter) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow(); line++; rowLine = line;
    } else field += c;
  }
  if (quoted) throw new Error('A quotation mark that opens a value is never closed, so the rows cannot be separated safely. Export the file again.');
  if (field !== '' || row.length) endRow();
  return rows;
}

export function parseTable(text) {
  const firstLine = text.slice(0, 20000);
  let best = null;
  for (const d of [',', ';', '\t', '|']) {
    const sample = (() => { try { return splitRows(firstLine, d).slice(0, 12); } catch { return []; } })();
    if (!sample.length) continue;
    const width = sample[0].cells.length;
    const same = sample.filter((r) => r.cells.length === width).length;
    const score = width > 1 ? width * (same / sample.length) : 0;
    if (!best || score > best.score) best = { d, score };
  }
  const delimiter = best && best.score > 0 ? best.d : ',';
  const all = splitRows(text, delimiter);
  if (all.length < 2) throw new Error('This file has no data rows under its header.');
  const headers = all[0].cells.map((h) => h.trim());
  const rows = all.slice(1).map((r) => ({
    line: r.line, cells: headers.map((_, i) => (r.cells[i] ?? '').trim()), extra: r.cells.slice(headers.length).some((v) => v.trim() !== ''),
  }));
  return { headers, rows, delimiter };
}

const strip = (s) => s.replace(/^([\s(\-]*)\p{L}{1,3}\.?(?=[\s\d$-])/u, '$1').replace(/[\s\u00a0\u202f']/g, '').replace(/^\((.*)\)$/, '-$1').replace(/[^\d.,\-]/g, '');

// Decide once per column whether "," or "." is the decimal mark.
export function detectDecimal(values) {
  let dot = 0, comma = 0, unclear = 0;
  for (const raw of values) {
    const s = strip(String(raw)).replace(/^-/, '');
    if (!s) continue;
    const d = s.lastIndexOf('.'), c = s.lastIndexOf(',');
    if (d < 0 && c < 0) continue;
    if (d >= 0 && c >= 0) { d > c ? dot++ : comma++; continue; }
    const mark = d >= 0 ? '.' : ',';
    const parts = s.split(mark);
    const grouped = parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3 && parts[0] !== '0' && parts[0] !== '';
    if (parts.length > 2) { mark === '.' ? comma++ : dot++; }
    else if (grouped) unclear++;
    else mark === '.' ? dot++ : comma++;
  }
  if (dot && comma) return { mark: '.', ambiguous: true, conflict: true };
  if (comma) return { mark: ',', ambiguous: false };
  return { mark: '.', ambiguous: !dot && unclear > 0 };
}

export function parseNumber(raw, mark = '.') {
  const original = String(raw ?? '').trim();
  if (!original) return null;
  // Letters are allowed only as a short currency mark at one end (USD 10, 10 kr). "5k" and "10 users" are not numbers.
  const words = original.match(/\p{L}+/gu) || [];
  if (words.length > 1 || (words[0] || '').length > 3 || /\d[^\d]*\p{L}[^\d]*\d/u.test(original) || /^(k|m|b|mn|mm|bn|cr|lac|x)$/i.test(words[0] || '')) return null;
  let s = strip(original);
  if (!/\d/.test(s)) return null;
  s = mark === ',' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  return /^-?\d*\.?\d*$/.test(s) && s !== '-' ? Number(s) : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthByName = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());
const fullYear = (y) => (y < 100 ? 2000 + y : y);

function utc(y, m, d, hh = 0, mm = 0, ss = 0) {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  const t = Date.UTC(y, m - 1, d, hh, mm, ss);
  return new Date(t).getUTCDate() === d ? t : null;
}

export function detectDateOrder(values) {
  let dmy = 0, mdy = 0, unclear = 0;
  for (const v of values) {
    const m = String(v).trim().match(/^(\d{1,2})([/.\-])(\d{1,2})\2(\d{2}|\d{4})\b/);
    if (!m) continue;
    if (m[2] === '.' || +m[1] > 12) dmy++;
    else if (+m[3] > 12) mdy++;
    else unclear++;
  }
  if (dmy && mdy) return { order: 'dmy', ambiguous: true, conflict: true };
  if (dmy) return { order: 'dmy', ambiguous: false };
  if (mdy) return { order: 'mdy', ambiguous: false };
  return { order: 'dmy', ambiguous: unclear > 0 };
}

export function parseDate(raw, order = 'dmy') {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return utc(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  m = s.match(/^(\d{1,2})([/.\-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)(?:[T ,]+(\d{1,2}):(\d{2}))?/);
  if (m) {
    const [d, mo] = order === 'mdy' ? [+m[3], +m[1]] : [+m[1], +m[3]];
    return utc(fullYear(+m[4]), mo, d, +(m[5] || 0), +(m[6] || 0));
  }
  m = s.match(/^(\d{1,2})[ \-]([A-Za-z]{3,9})\.?[ \-,]+(\d{4}|\d{2})\b/);
  if (m && monthByName(m[2]) >= 0) return utc(fullYear(+m[3]), monthByName(m[2]) + 1, +m[1]);
  m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/);
  if (m && monthByName(m[1]) >= 0) return utc(+m[3], monthByName(m[1]) + 1, +m[2]);
  if (/^\d{10}$/.test(s)) return +s * 1000;
  if (/^\d{13}$/.test(s)) return +s;
  return null;
}

// Months are counted as year * 12 + (0..11), so they subtract cleanly.
export function parseMonth(raw, order = 'dmy') {
  const s = String(raw ?? '').trim();
  let m = s.match(/^(\d{4})[-/. ]?(\d{2})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] > 1989 && +m[1] < 2101) return +m[1] * 12 + +m[2] - 1;
  m = s.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) return +m[2] * 12 + +m[1] - 1;
  m = s.match(/^([A-Za-z]{3,9})\.?[ \-/']+(\d{2}|\d{4})$/);
  if (m && monthByName(m[1]) >= 0) return fullYear(+m[2]) * 12 + monthByName(m[1]);
  if (/^\d+$/.test(s)) return null;
  const t = parseDate(s, order);
  return t === null ? null : monthOf(t);
}

export const monthOf = (t) => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
export const monthStart = (i) => Date.UTC(Math.floor(i / 12), i % 12, 1);
export const monthLabel = (i) => `${MONTHS[i % 12][0].toUpperCase()}${MONTHS[i % 12].slice(1)} ${Math.floor(i / 12)}`;
export const dateLabel = (t) => { const d = new Date(t); return `${d.getUTCDate()} ${monthLabel(monthOf(t))}`; };
export const isoDay = (t) => new Date(t).toISOString().slice(0, 10);

// SHA-256 in plain JavaScript, because browsers hide crypto.subtle on some local pages.
export function sha256(input) {
  const msg = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  const K = sha256.K || (sha256.K = (() => {
    const out = []; let n = 2;
    while (out.length < 64) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; }
      if (p) out.push(((Math.cbrt(n) % 1) * 2 ** 32) | 0); n++; }
    return out;
  })());
  const H = [2, 3, 5, 7, 11, 13, 17, 19].map((p) => ((Math.sqrt(p) % 1) * 2 ** 32) | 0);
  const len = msg.length, padded = new Uint8Array(((len + 72) >> 6) << 6);
  padded.set(msg); padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(len / 2 ** 29)); view.setUint32(padded.length - 4, (len << 3) >>> 0);
  const w = new Int32Array(64), r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padded.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = (w[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + w[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
  }
  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
