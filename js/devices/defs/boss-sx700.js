// Boss SX-700 effects processor: patches, system settings and the program map, from its OS 1.02 (docs/devices/boss-sx700.md).
// Changes are heard at once. Memories are written at their address + 100000, which spares the unit its bulk load page.

import { rq1, dt1, parseDt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { eqResponse } from '../../core/ui/eqgraph.js';
import { shownNumber } from '../../core/model/memmap.js';
import * as P from './boss-sx700-params.js';
import { toCommon, fromCommon, nameOf, setName, summary } from './boss-sx700-translate.js';

const { MODEL, SIZE, TEMP, playMessages, patchMessages } = P;
const COUNT = 128, SPAN = 588, QUIET = 0x100000, LIVE = 0x180000, DONE = 0x184080;
/** Address of patch i of bank 0 (user) or 1 (preset), as a number. */
const memory = (bank, i) => 0x200 + bank * 0x40000 + i * 0x800;
const U8 = (m) => Uint8Array.from(m), dev = (ctx) => ctx?.deviceId ?? 0, addr = (n) => intToAddr(n, 3), ask = (ctx, at, n) => rq1(MODEL, dev(ctx), addr(at), addr(n));

// ------------------------------------------------------------------ messages
// of the settings only the first five bytes can be sent: the unit ignores a longer message, its own included
const systemMessages = (d, ctx) => [dt1(MODEL, dev(ctx), addr(QUIET), Array.from(d.slice(0, 5))), ...[0, 1].map((i) => dt1(MODEL, dev(ctx), addr(QUIET + 128 * (i + 1)), Array.from(d.slice(P.SYSTEM + 128 * i, P.SYSTEM + 128 * (i + 1)))))];
const systemDump = (d, ctx) => systemMessages(d, ctx).map((m, i) => dt1(MODEL, dev(ctx), addr(128 * i), i ? m.slice(8, -2) : Array.from(d.slice(0, P.SYSTEM))));

/** What a DT1 is for: {kind: 'patch' | 'live' | 'system' | 'done', key, offset, label}; null when nothing of the unit's. */
function place(p) {
  const n = addrToInt(p.addr), a = n >= QUIET && n < LIVE ? n - QUIET : n;
  if (n === DONE) return { kind: 'done', key: 'temp' };
  if (n >= LIVE) return n < LIVE + SPAN ? { kind: 'live', key: 'live', offset: n - LIVE, label: 'Changes' } : null;
  if (a < P.SYSTEM) return { kind: 'system', key: 'system', offset: a, label: 'System settings' };
  if (a >= 0x80 && a < 0x180) return { kind: 'system', key: 'system', offset: P.SYSTEM + a - 0x80, label: 'System settings' };
  if (a >= TEMP && a < TEMP + SPAN) return { kind: 'patch', key: 'temp', offset: a - TEMP, label: 'Patch being played' };
  const k = a - 0x200, i = Math.floor(k / 0x800), offset = k % 0x800, bank = i < COUNT ? 0 : 1;
  return k >= 0 && i < 2 * COUNT && offset < SPAN ? { kind: 'patch', key: `${bank}:${i % COUNT}`, offset, label: `${bank ? 'Preset' : 'User patch'} ${P.patchLabel(i)}` } : null;
}
const own = (raw) => { const p = parseDt1(raw, MODEL, 3); return p?.ok ? { ...p, at: place(p) } : null; };
/** Byte 16 and the harmonist's scale page are no settings: 0 in the memories, 32 and 1 in the patch being played. */
function unpack(x) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => (i === 16 ? 0 : i < P.SCALE ? x[2 * i] * 16 + (x[2 * i + 1] & 15) : x[P.SCALE + i])), page = P.wordOf(d, 208);
  if (page >= 0) P.put16(d, page, 0);
  return d;
}
/** The data of the first whole object of a kind in messages. */
function gather(msgs, kind, size) {
  const found = new Map(), whole = (x) => x.have.size === size || (kind === 'system' && x.have.size === size - 1 && !x.have.has(5));
  for (const raw of msgs) {
    const p = own(U8(raw)); if (p?.at?.kind !== kind) continue;
    if (!found.has(p.at.key)) found.set(p.at.key, { d: new Uint8Array(size), have: new Set() });
    const x = found.get(p.at.key); p.data.forEach((b, i) => { if (p.at.offset + i < size) { x.d[p.at.offset + i] = b; x.have.add(p.at.offset + i); } });
    if (whole(x)) return kind === 'patch' ? unpack(x.d) : x.d;
  }
  return null;
}
const patchOf = (msgs) => gather(msgs, 'patch', SPAN), systemOf = (msgs) => gather(msgs, 'system', P.SYSTEM_SIZE);
async function fetchPatch(api, at) {
  const got = [], key = place({ addr: addr(at) }).key;
  await api.g.client.request(U8(ask(api.ctx, at, SPAN)), { collect: (m, r) => { const raw = r ?? m.raw; if (own(raw)?.at?.key !== key) return false; got.push(raw); return true; }, complete: () => !!patchOf(got), quiet: 600, resolveOnQuiet: true, timeout: 2500 });
  const d = patchOf(got); if (!d) throw new Error('The SX-700 sent an incomplete patch. Read it again.');
  return d;
}
async function fetchSystem(api) {
  const got = [];
  await api.g.client.request(U8(ask(api.ctx, 0, P.SYSTEM)), { collect: (m, r) => { const raw = r ?? m.raw; if (own(raw)?.at?.kind !== 'system') return false; got.push(raw); return true; }, complete: () => !!systemOf(got), quiet: 600, resolveOnQuiet: true, timeout: 2500 });
  const d = systemOf(got); if (!d) throw new Error('The SX-700 sent incomplete system settings. Read them again.');
  return d;
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
async function sendSystem(api) {
  if (api.confirm && !(await api.confirm('Send to SX-700', 'Replace the settings and the 128 program changes of the SX-700?', 'Send', true))) return;
  const d = Uint8Array.from(api.data), was = await fetchSystem(api); // nothing is written to a unit that does not answer
  for (const m of systemMessages(d, api.ctx)) await api.g.client.send(U8(m));
  d[5] = was[5];
  if (!same(await fetchSystem(api), d)) throw new Error('The SX-700 did not take all settings. Send them again.');
  api.toast?.('The SX-700 has taken the system settings', 'good');
}
const playPatch = async (api, d) => { for (const m of playMessages(d, api.ctx)) await api.g.client.send(U8(m)); };

// ------------------------------------------------------------------ pictures
const SVG = 'http://www.w3.org/2000/svg';
const drawing = (w, h) => { const root = document.createElementNS(SVG, 'svg'); root.setAttribute('viewBox', `0 0 ${w} ${h}`); root.setAttribute('width', String(w)); return { root, el: (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; root.append(e); } }; };
/** The algorithms: the upper row, and what lies below it as [first column, last column, units]. */
const SHAPES = [
  { up: [1, 2, 3, 4, 5], low: [] }, { up: [1, 2, 3, 4], low: [[2, 2, [5]]] }, { up: [1, 2, 3, 4], low: [[2, 3, [5]]] }, { up: [1, 2, 3, 4], low: [[1, 3, [5]]] }, { up: [1, 2, 3, 4], low: [[0, 3, [5]]] }, { up: [1, 2, 3], low: [[0, 2, [4, 5]]] },
  { up: [1, 2, 4], low: [[1, 1, [3]], [2, 2, [5]]] }, { up: [1, 2, 3], low: [[0, 2, [4, 5]]], sides: true }, { up: [1, 2, 5], low: [[0, 1, [3, 4]]], sides: true },
];
const ON = [31, 42, 108, 141, 217], KIND = [null, 'dly', 'rev', 'mod', 'rss'];
function drawChain({ data: d }) {
  const c1 = d[P.ALGORITHM] === 18, shape = c1 ? { up: ['EQ', 'D+M', 'REV'], low: [[2, 2, ['RSS']]] } : SHAPES[d[P.ALGORITHM] % 9], units = P.unitsOf(d), W = 96, G = 26, H = 32, n = shape.up.length, w = n * (W + G) + G + 24, X = (i) => G + 12 + i * (W + G), { root, el } = drawing(w, shape.low.length ? 104 : 50);
  const line = (dd) => el('path', { d: dd, fill: 'none', stroke: 'currentColor' });
  const stateOf = (e) => { const on = P.get16(d, P.wordOf(d, ON[e])); return !on ? 'off' : KIND[e] ? P.TYPES[KIND[e]][P.typeOf(d, KIND[e])] : 'on'; };
  const box = (x, y, u) => { const e = { EQ: 0, REV: 2, RSS: 4 }[u] ?? (u === 'D+M' ? 1 : units[u - 1]), both = u === 'D+M', label = c1 ? (both ? 'Delay + Mod.' : P.EFFECTS[e]) : `${u} ${P.EFFECTS[e]}`, sub = both ? (stateOf(1) === 'off' && stateOf(3) === 'off' ? 'off' : 'on') : stateOf(e); el('rect', { x, y, width: W, height: H, rx: 3, fill: 'none', stroke: 'currentColor', ...(sub === 'off' ? { 'stroke-dasharray': '3 3' } : {}) }); const t = (y2, s, text) => el('text', { x: x + W / 2, y: y2, 'text-anchor': 'middle', 'font-size': s, fill: 'currentColor', ...(text.length * s * 0.56 > W - 8 ? { textLength: W - 8, lengthAdjust: 'spacingAndGlyphs' } : {}) }, text); t(y + 13, 11, label); t(y + 25, 9, sub); };
  const y1 = 8 + H / 2, y2 = 78;
  line(`M4 ${y1} H${X(0)}`); shape.up.forEach((u, i) => { box(X(i), 8, u); line(`M${X(i) + W} ${y1} H${i < n - 1 ? X(i + 1) : w - 4}`); });
  for (const [a, b, us] of shape.low) {
    const from = X(a) - G / 2, to = X(b) + W + G / 2, xs = us.map((_, i) => (from + to) / 2 - W / 2 + (i - (us.length - 1) / 2) * (us.length > 1 ? Math.min((to - from) / 2, W + G) : 0));
    us.forEach((u, i) => box(xs[i], y2 - H / 2, u)); const inner = us.slice(1).map((_, i) => ` M${xs[i] + W} ${y2} H${xs[i + 1]}`).join('');
    const out = xs.at(-1) + W;
    if (shape.sides) line(`M4 ${y2} H${xs[0]}${inner} M${out} ${y2} H${b === n - 1 ? w - 4 : `${to} V${y1}`}`); else line(`M${from} ${y1} V${y2} H${xs[0]}${inner} M${out} ${y2} H${to} V${y1}`);
  }
  if (shape.sides) { el('text', { x: 4, y: y1 - 5, 'font-size': 9, fill: 'currentColor' }, 'L'); el('text', { x: 4, y: y2 - 5, 'font-size': 9, fill: 'currentColor' }, 'R'); }
  return root;
}
const EQ_KEYS = [[33, 34, 35, 'lowshelf'], [36, 37, 38, null], [39, 40, 41, 'highshelf']], K = new Map(P.PARAMS.map((p) => [p.key, p]));
function drawEq({ data: d }) {
  const val = (p) => P.get16(d, P.wordOf(d, p)), hz = (p) => { const s = shownNumber(K.get(`p${p}`).options.find(([v]) => v === val(p))?.[1] ?? '1 kHz'); return s.n * (/k/i.test(s.unit) ? 1000 : 1); }, db = (p) => parseFloat(K.get(`p${p}`).format(val(p)));
  const bands = EQ_KEYS.map(([f, g, q, shelf]) => ({ type: shelf && val(q) === 2 ? shelf : 'peak', f: hz(f), g: db(g), q: shelf && val(q) === 2 ? 0 : val(q) / 10 })), fs = Array.from({ length: 121 }, (_, i) => 20 * 1000 ** (i / 120)), out = eqResponse(bands, fs), { root, el } = drawing(420, 110), x = (f) => 30 + (380 * Math.log10(f / 20)) / 3, y = (v) => 50 - (Math.max(-18, Math.min(18, v)) * 44) / 18;
  for (const v of [-12, 0, 12]) { el('line', { x1: 30, x2: 410, y1: y(v), y2: y(v), stroke: 'currentColor', 'stroke-opacity': 0.25 }); el('text', { x: 26, y: y(v) + 3, 'text-anchor': 'end', 'font-size': 9, fill: 'currentColor' }, `${v > 0 ? '+' : ''}${v}`); }
  for (const [f, t] of [[100, '100 Hz'], [1000, '1 kHz'], [10000, '10 kHz']]) el('text', { x: x(f), y: 107, 'text-anchor': 'middle', 'font-size': 9, fill: 'currentColor' }, t);
  el('path', { d: out.map((v, i) => `${i ? 'L' : 'M'}${x(fs[i]).toFixed(1)} ${y(v).toFixed(1)}`).join(''), fill: 'none', stroke: 'currentColor', 'stroke-width': 2 });
  return root;
}

const nameField = {
  length: P.CHARS, get: nameOf, set: setName, chars: [...Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)), ...Object.values(P.CODES)].join(''), label: 'Name',
  help: 'Letters, digits and signs', send: playMessages, // the unit's own change of a name alone spoils the algorithm
};
const DEMO = ['INIT', 'WIDE CHORUS', 'ECHO HALL', 'FLANGER', 'PLATE', 'HARMONY 3RD', 'ROTARY', 'FOUR VOICES'];
/** Patches of the demo unit, made here. */
function demoPatch(i) {
  const d = P.blank(), on = (...ps) => ps.forEach((p) => P.put16(d, P.wordOf(d, p), 1)), k = i % DEMO.length;
  setName(d, `${DEMO[k]}${i < DEMO.length ? '' : ` ${i + 1}`}`);
  if (k === 1) on(141, 108); else if (k === 2) { P.setType(d, 'dly', 1); P.setType(d, 'rev', 3); on(42, 108); } else if (k === 3) { P.setType(d, 'mod', 1); on(141); } else if (k === 4) { P.setAlgorithm(d, 4); P.setType(d, 'rev', 6); on(108, 31); }
  else if (k === 5) { P.setType(d, 'mod', 3); on(141, 108); } else if (k === 6) { P.setAlgorithm(d, 9); P.setType(d, 'mod', 8); on(141); } else if (k === 7) { P.setAlgorithm(d, 18); on(141, 42, 108); }
  return d;
}

// ------------------------------------------------------------------ demo unit: takes and refuses as the OS does
export function simulate() {
  const bank = () => Array.from({ length: COUNT }, (_, i) => demoPatch(i)), pack = (d) => patchMessages(d, {}, 0).flatMap((m) => m.slice(8, -2));
  const st = { user: bank(), preset: bank(), temp: demoPatch(0), next: pack(demoPatch(0)), system: P.initSystem() }, held = (key) => (key === 'temp' ? st.temp : st[key[0] === '1' ? 'preset' : 'user'][Number(key.slice(2))]);
  let bankSelect = 0;
  return {
    state: st,
    handle(raw) {
      if ((raw[0] & 0xf0) === 0xb0) { if (raw[1] === 0) bankSelect = raw[2]; return []; }
      if ((raw[0] & 0xf0) === 0xc0) { const at = P.SYSTEM + 2 * raw[1], n = bankSelect ? (bankSelect - 1) * COUNT + raw[1] : st.system[at] * 16 + st.system[at + 1]; if (st.system[5] && n < 256) st.temp = Uint8Array.from(held(`${n >> 7}:${n & 127}`)); return []; }
      if (raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[3] !== MODEL[0] || raw[2] !== 0) return [];
      if (raw[4] === 0x11) {
        const a = addrToInt(Array.from(raw.slice(5, 8))), at = place({ addr: addr(a) }); if (!at || a >= QUIET) return [];
        if (at.kind === 'system') return systemDump(st.system, {}).map(U8);
        return at.kind === 'patch' ? patchMessages(held(at.key), {}, a - at.offset).map(U8) : [];
      }
      const p = own(raw); if (!p?.at) return [];
      const { kind, key, offset } = p.at, into = (d) => p.data.forEach((b, i) => { if (offset + i < d.length) d[offset + i] = b; });
      if (kind === 'done') st.temp = P.fit(unpack(st.next));
      else if (kind === 'live') { const x = pack(st.temp); into(x); const d = unpack(x), was = st.temp; st.temp = Uint8Array.from(was); for (const b of Object.keys(P.BLOCKS)) { const w = P.BLOCKS[b].type, t = P.get16(d, w); if (t !== P.get16(was, w) && P.allowed(was, b).includes(t)) { P.setType(st.temp, b, t); return []; } } st.temp = P.fit(d); }
      else if (key === 'temp') into(st.next);
      else if (kind === 'system') { if (offset >= P.SYSTEM || offset + p.data.length <= 5) into(st.system); }
      else if (key[0] === '0') { const x = pack(held(key)); into(x); st.user[Number(key.slice(2))] = unpack(x); }
      return [];
    },
  };
}

// ------------------------------------------------------------------ complete dump, descriptions
const patchStep = (bank, i) => ({ label: `${bank ? 'Preset' : 'User patch'} ${P.patchLabel(bank * COUNT + i)}`, entry: bank ? 'Presets P001-P128' : 'User patches U001-U128', bytes: (ctx) => ask(ctx, memory(bank, i), SPAN), accept: (raw) => own(raw)?.at?.key === `${bank}:${i}`, expect: (got) => !!patchOf(got), seconds: 0.3, timeout: 2500, quiet: 600 });
const systemStep = { label: 'System settings', entry: 'System settings', bytes: (ctx) => ask(ctx, 0, P.SYSTEM), accept: (raw) => own(raw)?.at?.kind === 'system', expect: (got) => !!systemOf(got), seconds: 0.2, timeout: 2500, quiet: 600 };
const FULL = [systemStep, ...[0, 1].flatMap((bank) => Array.from({ length: COUNT }, (_, i) => patchStep(bank, i)))];
function describe(raw) {
  const p = own(raw), hex = (a) => a.map((b) => b.toString(16).padStart(2, '0')).join(' ');
  if (p) return p.at ? (p.at.kind === 'done' ? 'SX-700: take the patch sent' : `SX-700 ${p.at.label[0].toLowerCase()}${p.at.label.slice(1)}, ${p.data.length} bytes`) : `SX-700 data at ${hex(p.addr)}`;
  if (raw[1] !== 0x41 || raw[3] !== MODEL[0] || raw[4] !== 0x11) return null;
  const at = place({ addr: Array.from(raw.slice(5, 8)) })?.label; return `SX-700 request${at ? ` ${at[0].toLowerCase()}${at.slice(1)}` : ''}`;
}
function libraryItems(msgs) {
  const items = new Map();
  for (const raw of msgs) {
    const p = own(U8(raw)); if (!p) continue;
    const key = p.at?.key ?? 'other', kind = p.at?.kind;
    if (!items.has(key)) items.set(key, { key, label: p.at?.label ?? 'Other messages', object: kind === 'patch' ? 'patch' : kind === 'system' ? 'system' : null, name: '', msgs: [] });
    const x = items.get(key); x.msgs.push(raw);
    if (kind === 'patch' && p.at.offset === 0 && p.data.length >= 2 * P.CHARS) x.name = nameOf(Array.from({ length: P.CHARS }, (_, i) => p.data[2 * i] * 16 + p.data[2 * i + 1]));
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ objects
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, cols: 3, generator: true, patchKinds: ['effect'],
  init: () => P.blank(), params: P.PARAMS, sections: P.SECTIONS, name: nameOf, setName, nameField, category: () => 'none', toCommon, fromCommon,
  fetch: (api) => fetchPatch(api, TEMP),
  note: 'Changes are heard at once. Store keeps them: they are lost when another patch is selected.',
  groupInfo: {
    Chain: { note: 'Dashed: off.', draw: drawChain, wide: true }, EQ: { draw: drawEq, wide: true },
    ...Object.fromEntries(['Modulation', 'Delay', 'RSS'].map((n) => [n, { note: 'Another type starts with its own settings.' }])),
    Tempo: { note: 'With a source, times can be set in beats.' },
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [`User scale ${n}`, { note: `The note played for each note heard. ${n === 1 ? 'With two voices: voice 1, notes going up.' : n === 2 ? 'With two voices: voice 1, notes going down.' : n === 3 ? 'With two voices: voice 2, notes going up.' : 'With two voices: voice 2, notes going down.'} With four: voice ${n}.` }])),
    ...Object.fromEntries([1, 2, 3].map((n) => [`Control ${n}`, { note: 'A pedal, switch or MIDI message moves one setting between Min and Max.' }])),
  },
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', build: playMessages },
  toSyx: (d, ctx) => playMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = patchOf(msgs); return d && P.fit(d); },
  slots: {
    label: 'Patches', banks: [[0, 'User U001-U128'], [1, 'Presets P001-P128']], count: () => COUNT, slotLabel: (bank, i) => P.patchLabel(bank * COUNT + i), name: nameOf, writable: (bank) => bank === 0,
    note: (bank) => (bank ? 'Edit opens a preset here and plays it.' : 'Edit opens a patch here and plays it.'),
    fetch: async (api, bank, i) => { const d = await fetchPatch(api, memory(bank, i)); await playPatch(api, d); return d; },
    play: async (api, bank, i) => { await playPatch(api, await fetchPatch(api, memory(bank, i))); },
    fetchName: async (api, bank, i) => nameOf(await fetchPatch(api, memory(bank, i))),
    store: (bank, i, ctx, d) => patchMessages(d, ctx, QUIET + memory(bank, i)),
    storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.patch?.get?.(`${bank}:${i}`); return `Write "${nameOf(d)}" into user patch ${P.patchLabel(i)}${now ? `, which holds "${now}"` : ', replacing what it holds'}?`; },
    stored: async (api, bank, i, d) => same(await fetchPatch(api, memory(bank, i)), Uint8Array.from(d)),
  },
};
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: P.SYSTEM_SIZE, autoLoad: true, cols: 4, namesFrom: ['patch'], notLive: true,
  init: P.initSystem, params: P.SYSTEM_PARAMS, sections: P.SYSTEM_SECTIONS, fetch: fetchSystem,
  note: 'Changes stay here until Send to SX-700.',
  groupInfo: { Settings: { note: 'MIDI channel, omni mode and device ID are set on the unit only.' } },
  actions: [{ label: 'Send to SX-700', title: 'Replaces the settings and the program map, and reads them back', run: sendSystem }],
  toSyx: (d, ctx) => systemMessages(d, ctx).flat(), fromSyx: systemOf,
};

export default {
  keyboard: false, // an effects unit: notes only move a control assigned to them
  identity: false,
  unitSetup: [{ name: 'MIDI DEVICE ID', value: '1', where: 'UTILITY, then PARAMETER > to MIDI DEVICE ID', need: 'every message of this editor.', required: true, more: '1 from the factory: SysEx device ID 0 on this page. For another number, set one less here.' }],
  coverage: 'Edits every setting the SX-700 (OS 1.02) stores: the 19 algorithms, five effects with all their types, harmonist scales, three controls, the system settings and the program map. Reads the presets. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 },
  speedTest: { target: { object: 'patch', label: 'Patch being played' } },
  describe, libraryItems, simulate,
  recognise: (raw) => { const k = own(raw)?.at?.kind; return !!k && k !== 'live' && k !== 'done'; },
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && (raw[4] === 0x11 || raw[4] === 0x12),
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === 0x11,
  fullDump: FULL,
  objects: [patch, system],
  requests: [{ label: 'Patch being played', bytes: (ctx) => ask(ctx, TEMP, SPAN) }, { label: 'System settings', bytes: systemStep.bytes }],
};

export const _test = { patch, system, patchMessages, systemMessages, systemDump, patchOf, systemOf, own, memory, fetchPatch, fetchSystem, sendSystem, demoPatch, summary };
export { playMessages };
