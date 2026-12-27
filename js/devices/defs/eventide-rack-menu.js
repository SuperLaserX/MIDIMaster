// The setup and level menus of the Eventide H7600, H8000 and Orville as pages of controls, from the lines the units send for them
// (eventide-rack-text.js treeOf). A unit with other inputs, or a newer program, shows its own menus: the page follows what was read.
import { treeOf, formatOf, EXT_MODES, extHasChannel, extValues } from './eventide-rack-text.js';

/** Menus left out: the service page (format, clear), the dumps that the unit starts itself, faults found at power on, a test value. */
const SKIP = new Set(['10010004', '10010400', '10030800', '10010701', '40050120', '40050121', '40050125']);
/** Settings that would end the connection to this app: shown, changed on the unit only. */
const LOCKED = new Set(['10010014', '10010017', '10010018']);
const NAMES = {
  '1001004e': 'Out 1/2 bits', '1001004f': 'Out 3/4 bits', '100100fb': 'Out 1/2 copy protection', '1001004a': 'Out 1/2 emphasis', '10010014': 'MIDI', '10010012': 'Omni mode', '10010013': 'Note mode', '100100f4': 'Extra sync', '10030505': 'System bypass', '10030506': 'Machine bypass', '10030501': 'Bypass all',
};
const TABS = { '100100d0': 'Input routing', '10010816': 'Output routing', '10010818': null, '10010822': null, '100100b8': 'Machine levels', '10030010': 'Input levels', '10030600': 'Output levels', '10030040': null, '10030038': 'Pre A/D gain', '10030601': 'Post D/A gain' }; // null: in the card of the menu above
const cap = (t) => { const x = String(t).replace(/\s+/g, ' ').trim(); return x ? x[0].toUpperCase() + x.slice(1) : ''; };
const cache = new Map();
export function menuOf(text) {
  const kept = cache.get(text); if (kept) return kept;
  const nodes = treeOf(text), kids = new Map(); for (const n of nodes) if (n.parent !== n.key) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  const controls = [], byKey = new Map(), pages = [];
  const make = (n, i, line) => {
    if (byKey.has(n.key)) return byKey.get(n.key);
    const f = formatOf(n.statement), key = parseInt(n.key, 16); let c = null;
    if (n.type === 'TRG') c = { kind: 'trg', label: cap(n.statement) || cap(n.tag) };
    else if (n.type === 'NUM') { const [v, min, max, step] = n.v.map((w) => Number(w.t)); if (!(max > min)) return null; c = { kind: 'num', label: cap(f.label) || cap(n.tag), show: f.show, min, max, step: step || 1, value: v }; }
    else if (n.type === 'SET') {
      const v = parseInt(n.v[0]?.t ?? '0', 16), names = n.v.slice(3).map((w) => w.t.trim());
      if (/^mode: %-15s$/.test(n.statement)) { c = { kind: 'set', label: 'Mode', options: EXT_MODES, value: v, part: 'mode', ext: { id: n.key } }; }
      else { const lead = line[i - 1], two = line[i - 2]; const of = [lead, two].map((x) => x && byKey.get(x.key)).find((x) => x?.part === 'mode'); if (of) c = { kind: 'set', label: lead === undefined || byKey.get(lead.key) !== of ? 'Number' : 'Channel', options: null, value: v, part: byKey.get(lead.key) === of ? 'channel' : 'data', ext: of.ext }; }
      if (!c) { if (names.length < 2) return null; const to = f.after.replace(/^[\s)>(+-]+|[\s(+]+$/g, ''); c = { kind: 'set', label: cap(f.label) || (to ? `${to}` : ''), options: names, value: v }; }
    }
    if (!c) return null;
    c.key = key; c.id = n.key; c.label = NAMES[n.key] ?? c.label; c.locked = LOCKED.has(n.key); c.words = n.v; byKey.set(n.key, c); c.n = controls.push(c) - 1; return c;
  };
  const walk = (node, path, page, depth) => {
    const line = kids.get(node.key) ?? [];
    line.forEach((n, i) => {
      if (SKIP.has(n.key) || depth > 8) return;
      if (n.type !== 'COL') { const c = make(n, i, line); if (c) { if (c.label === '' && line[i + 1] === undefined) c.label = cap(n.tag); page.items.push(c); } return; }
      const own = TABS[n.key], title = own ?? cap(n.statement);
      if (own === null || (own === undefined && depth > 0 && (n.pos === 0xc || n.pos === 0x13 || !title))) return walk(n, path, page, depth + 1);
      const next = { label: title || 'Menu', path: [...path, title || 'Menu'], items: [] }; pages.push(next); walk(n, next.path, next, depth + 1);
    });
  };
  for (const r of nodes.filter((n) => n.parent === n.key && n.type === 'COL')) { const top = { label: cap(r.statement), path: [cap(r.statement)], items: [] }; if (/^(setup|level) functions$/i.test(r.statement)) walk(r, [], top, 0); else { pages.push(top); walk(r, top.path, top, 1); } if (top.items.length && !pages.includes(top)) pages.push(top); }
  // the two sources that the unit adds for one output: "Analog 1" and "Analog 1, added"
  for (const c of controls) if (c.kind === 'set' && !c.label) { const b = byKey.get((c.key + 1).toString(16)); c.label = b ? outName(b.label) : 'Source'; if (b) b.label = `${outName(b.label)}, added`; }
  const once = new Set(), shown = pages.filter((p) => { p.items = p.items.filter((c) => p.items.indexOf(c) === p.items.lastIndexOf(c) || once.has(`${p.label}${c.id}`) || once.add(`${p.label}${c.id}`)); return p.items.length; });
  const out = { title: '', pages: shown, controls, others: [], byKey }; if (cache.size > 12) cache.delete(cache.keys().next().value); cache.set(text, out); return out;
}
const outName = (t) => t.replace(/^ANA(\d)$/, 'Analog $1').replace(/^DIG(\d)$/, 'Digital $1');

/** The lines with other values, as the unit would send them (demo mode, Head Library). */
export function menuText(text, values) {
  const m = menuOf(text), edits = [];
  m.controls.forEach((c, i) => { const v = values[i]; if (c.kind === 'trg' || v === undefined || v === c.value || !c.words[0]) return; edits.push([c.words[0], c.kind === 'num' ? String(Number(v.toFixed(3))) : Math.round(v).toString(16)]); if (c.kind === 'set' && c.words[1]) edits.push([c.words[1], `'${c.options?.[v] ?? ''}'`]); });
  edits.sort((a, b) => b[0].at - a[0].at); let out = text; for (const [w, t] of edits) out = out.slice(0, w.at) + t + out.slice(w.end); return out;
}
/** Is this part of an external controller in use with these values? */
export function extShown(m, c, values) {
  if (!c.ext || c.part === 'mode') return true; const mode = values(m.controls.find((x) => x.ext?.id === c.ext.id && x.part === 'mode'));
  if (c.part !== 'channel') return !!extValues(mode); const omni = m.byKey?.get('10010012');
  return extHasChannel(mode) && !(omni && values(omni)); // with omni on the unit has no channel to choose
}
export const extMode = (m, c, values) => values(m.controls.find((x) => x.ext?.id === c.ext.id && x.part === 'mode'));
