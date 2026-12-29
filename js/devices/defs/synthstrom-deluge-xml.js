// Synthstrom Deluge card files: XML as the unit's own program writes it (tabs, one attribute a line). Its reader knows no &amp; or &lt;:
// text is kept as it stands. Every element and attribute stays in place, known to the editor or not. No other XML is meant.
// A node is { name, attrs: Map, children: [], text, flat (the attributes that share the line before them, or true) }. Checked in docs/devices/synthstrom-deluge.md.
export const node = (name, attrs = {}, children = [], more = {}) => ({ name, attrs: new Map(Object.entries(attrs)), children, text: '', ...more });
export const child = (n, name) => n?.children.find((c) => c.name === name) ?? null;
export const childrenOf = (n, name) => n?.children.filter((c) => c.name === name) ?? [];
const KINDS = ['sound', 'synth', 'kit', 'song'];
const TAG = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)(\s*)(\/?)>/g;
const ATTR = /(\s+)([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const damaged = (why) => new Error(`This Deluge file is damaged: ${why}.`);
/** The top element of a synth, kit or song file. Throws a plain sentence when the file is something else or cut off. roots: names allowed. */
export function parse(bytes, roots = KINDS) {
  const text = (typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes)).replace(/^\uFEFF/, ''), top = node(''), open = [top];
  let end = 0;
  for (const m of text.matchAll(TAG)) {
    const between = text.slice(end, m.index); end = m.index + m[0].length;
    if (between.trim()) open.at(-1).text += between;
    if (!m[2]) continue;
    if (m[1]) { if (open.length < 2 || open.pop().name !== m[2]) throw damaged('its parts do not close in order'); continue; }
    if (open.length === 1 && !roots.includes(m[2])) break;
    const n = node(m[2], {}, [], { flat: new Set() });
    for (const a of m[3].matchAll(ATTR)) { n.attrs.set(a[2], a[3] ?? a[4]); if (!a[1].includes('\n')) n.flat.add(a[2]); }
    open.at(-1).children.push(n);
    if (!m[5]) open.push(n);
  }
  const doc = top.children.find((c) => roots.includes(c.name));
  if (!doc) throw new Error('This is not a synth, kit or song file of the Deluge.');
  if (open.length > 1) throw damaged('it ends too early');
  return doc;
}
/** Text that the Deluge's reader takes back as it is: no quote, no line break. */
export const clean = (t) => String(t).replace(/["<>\u0000-\u001f]/g, '');
const line = (n, pad) => {
  const head = `${pad}<${n.name}${[...n.attrs].map(([k, v]) => `${n.flat === true || n.flat?.has(k) ? ' ' : `\n${pad}\t`}${k}="${v}"`).join('')}`;
  if (n.children.length) return `${head}>\n${n.text.trim() ? `${pad}\t${n.text.trim()}\n` : ''}${n.children.map((c) => line(c, `${pad}\t`)).join('')}${pad}</${n.name}>\n`;
  return n.text ? `${head}>${n.text}</${n.name}>\n` : `${head} />\n`;
};
/** The file's text. */
export const print = (doc) => `<?xml version="1.0" encoding="UTF-8"?>\n${line(doc, '')}`;
export const bytesOf = (text) => new TextEncoder().encode(text);

/** A setting is an attribute or a small element with text: both are read by the unit, new files have attributes. at: 'delay/rate'. */
export function find(n, at) {
  const way = at.split('/'), last = way.pop();
  for (const w of way) { n = child(n, w); if (!n) return null; }
  return { n, last };
}
export function get(n, at) { const x = find(n, at); if (!x) return undefined; return x.n.attrs.get(x.last) ?? child(x.n, x.last)?.text.trim(); }
export function set(n, at, value) {
  const way = at.split('/'), last = way.pop();
  for (const w of way) { let c = child(n, w); if (!c) n.children.push(c = node(w)); n = c; }
  const c = !n.attrs.has(last) && child(n, last);
  if (c) c.text = String(value); else n.attrs.set(last, String(value));
}
export function remove(n, at) { const x = find(n, at); if (!x) return; x.n.attrs.delete(x.last); x.n.children = x.n.children.filter((c) => c.name !== x.last); }
