// 1010music blackbox and nanobox preset files: XML as the units' own OS writes it (4 spaces a level, a byte order mark in front).
// A small reader and writer that keep every element and setting in place, known to the editor or not. No other XML is meant.
// A node is { name, attrs: Map, children: [] }. Traced and checked in docs/devices/1010music-blackbox.md.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : NAMED[e.toLowerCase()]));
const encode = (s) => String(s).replace(/[&<>"']/g, (c) => `&${Object.keys(NAMED).find((k) => NAMED[k] === c)};`);
export const node = (name, attrs = {}, children = []) => ({ name, attrs: new Map(Object.entries(attrs)), children });
export const child = (n, name) => n?.children.find((c) => c.name === name) ?? null;
export const childrenOf = (n, name) => n?.children.filter((c) => c.name === name) ?? [];

const TAG = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
/** The <document> of a preset file (root 'settings': of the unit's settings file). Throws a plain sentence when the file is something else
 *  or cut off. */
export function parse(bytes, root = 'session') {
  const text = typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes), top = node(''), open = [top];
  let at = 0;
  for (const m of text.replace(/^\uFEFF/, '').matchAll(TAG)) {
    if (!m[2]) continue;
    at++;
    if (m[1]) { if (open.length < 2 || open.pop().name !== m[2]) throw new Error('This preset file is damaged: its parts do not close in order.'); continue; }
    const n = node(m[2]);
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.attrs.set(a[1], decode(a[2] ?? a[3]));
    open.at(-1).children.push(n);
    if (!m[4]) open.push(n);
  }
  if (at && open.length > 1) throw new Error('This preset file is damaged: it ends too early.');
  const doc = child(top, 'document');
  if (!child(doc, root)) throw new Error(`This is not a 1010music ${root === 'session' ? 'preset' : 'settings'} file.`);
  return doc;
}

const line = (n, pad) => {
  const head = `${pad}<${n.name}${[...n.attrs].map(([k, v]) => ` ${k}="${encode(v)}"`).join('')}`;
  return n.children.length ? `${head}>\n${n.children.map((c) => line(c, `${pad}    `)).join('')}${pad}</${n.name}>\n` : `${head}/>\n`;
};
/** The file's bytes. */
export const print = (doc) => new TextEncoder().encode(`\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n${line(doc, '')}`);
