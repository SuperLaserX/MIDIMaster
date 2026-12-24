// BOSS SY-1000 guitar synthesizer: the patches of its guitar and bass modes, their variations, the system settings and what
// each block plays now (docs/devices/boss-sy1000.md). Built from Roland's MIDI implementation and reference
// manual, completed from the maker's own editor; the main program of the OS is encrypted, so nothing here comes from it.

import { rq1, dt1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import * as P from './boss-sy1000-params.js';
import { gtEq, FX_TYPES } from './boss-gt-fx.js';
import { toCommon, fromCommon, nameOf, setName, variationToCommon, variationFromCommon, variationName, setVariationName, writeText } from './boss-sy1000-translate.js';

const { MODEL, MODES, PATCH, SYSTEM, PLAY, KINDS, VARI, TEMP, A } = P;
const CHUNK = 128, INST_TYPES = KINDS.map((l) => l.filter((k) => k.inst !== null).map((k) => k.label.slice(6)));
const read = (api, address, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(address), size);

async function fetchParts(api, L, move = 0) {
  const out = new Uint8Array(L.size);
  for (const b of L.parts) out.set(await read(api, b.address + move, b.size), b.offset);
  return out;
}
const write = (dev, address, bytes) => dt1Chunks(MODEL, dev, intToAddr(address), Array.from(bytes), CHUNK);
const writeParts = (L, data, dev, move = 0) => L.parts.flatMap((b) => write(dev, b.address + move, data.slice(b.offset, b.offset + b.size)));
/** Puts a DT1 into an object's data; false when it holds none of it. */
function put(L, p, d, move = 0) {
  const a = addrToInt(p.addr) - move;
  let hit = false;
  for (const b of L.parts) if (a < b.address + b.size && a + p.data.length > b.address) for (let i = 0; i < p.data.length; i++) { const k = a + i - b.address; if (k >= 0 && k < b.size) { d[b.offset + k] = p.data[i]; hit = true; } }
  return hit;
}
const receiver = (L) => (raw, data) => { const p = parseDt1(raw, MODEL), d = Uint8Array.from(data); return p?.ok && put(L, p, d) ? d : null; };

// ------------------------------------------------------------------ what an address holds
const STEP = A(0, 2); // from one user patch to the next
// What the sequencer's step cards do (reference manual, SEQUENCER): each step moves between its MIN and MAX along its curve
const stepNote = (what, target) => `${what} Each step moves between its Min and Max along its curve. Heard when ${target} is assigned to SEQ1 or SEQ2 under the sequencer's targets; steps after Loop length do not play.`;
const stepCard = (what, target, lane) => ({ note: stepNote(what, target), steps: { lanes: { [`${lane} MIN`]: 'Min', [`${lane} MAX`]: 'Max' } } });
const CURVES = { note: 'How each step moves between its Min and Max values: one of 13 curves, numbered as on the unit.', steps: { lanes: { CURVE: 'Curve' } } };
const PITCH_STEPS = stepCard('The pitch of each step in semitones: +7 is seven semitones up, -12 an octave down, 0 the note you play.', 'PITCH', 'PITCH');
const CUTOFF_STEPS = stepCard('The filter cutoff of each step, 0 to 100.', 'CUTOFF', 'FILTER CUTOFF'), LEVEL_STEPS = stepCard('The level of each step, 0 to 100.', 'LEVEL', 'INST LEVEL');
const SEQ_STEPS = {
  'SEQ pitch steps': PITCH_STEPS, 'Pitch steps': PITCH_STEPS, 'SEQ filter cutoff steps': CUTOFF_STEPS, 'Filter cutoff steps': CUTOFF_STEPS,
  'SEQ level steps': LEVEL_STEPS, 'Level steps': LEVEL_STEPS, 'SEQ1 step curves': CURVES, 'SEQ2 step curves': CURVES,
};
const OBJECT = { patch: ['patch', 'patchBass'], system: ['system', 'setup'], variation: ['variation', 'variationBass'] };
/** {key, object, label, m, move, ...} of an address, or null. */
function place(a) {
  const top = Math.floor(a / A(1)), m = [0x10, 0x20, 0x21, 0x22, 0x23].includes(top) ? 0 : 1;
  if (top === 0x10) { const b = a >= TEMP[1] ? 1 : 0; return a < TEMP[1] + STEP ? { key: `t${b}`, object: OBJECT.patch[b], label: `${MODES[b]}: patch being played`, m: b, move: 0 } : null; }
  if ((top >= 0x20 && top < 0x24) || (top >= 0x28 && top < 0x2c)) {
    const n = Math.floor((a - P.userPatch(m, 0)) / STEP);
    return n < P.USER ? { key: `p${m}.${n}`, object: OBJECT.patch[m], label: `${MODES[m]} patch ${P.PATCH_NUMBERS[n]}`, m, move: P.userPatch(m, n) - TEMP[m], slot: n } : null;
  }
  if (top >= 0x30 && top < 0x40) {
    for (const b of [0, 1]) for (let k = 0; k < KINDS[b].length; k++) {
      const v = KINDS[b][k], n = Math.floor((a - v.name(0)) / A(0, 1)), r = a - v.name(0) - n * A(0, 1), s = v.at(0) - v.name(0);
      if (n >= 0 && n < v.count && ((r < 16) || (r >= s && r < s + v.size))) return { key: `v${b}.${k}.${n}`, object: OBJECT.variation[b], label: `${MODES[b]} variation, ${v.label} ${String(n + 1).padStart(2, '0')}`, m: b, kind: k, slot: n, at: r < 16 ? VARI.name + r : VARI.data + r - s };
    }
    return null;
  }
  if (a >= PLAY.parts[0].address && a < A(0, 0x40)) return { key: 'play', object: 'utility', label: 'Variations in use', move: 0 };
  if (a < A(0, 0x20)) { const b = SYSTEM[1].parts.some((q) => a >= q.address && a < q.address + q.size) ? 1 : 0; return { key: `s${b}`, object: OBJECT.system[b], label: `${MODES[b]} system`, m: b, move: 0 }; }
  return null;
}
function fromSyx(L, params, object) {
  return (msgs) => {
    const d = P.defaults(L, params);
    let key = null;
    for (const raw of msgs) {
      const p = parseDt1(raw, MODEL), w = p?.ok ? place(addrToInt(p.addr)) : null;
      if (w?.object === object && (key === null || key === w.key) && put(L, p, d, w.move)) key = w.key;
    }
    return key === null ? null : d;
  };
}
/** Puts a DT1 into a variation, of the kind its address says. */
function putVariation(p, w, d) { if (d[VARI.kind] !== w.kind) { d[VARI.kind] = w.kind; P.fillKind(w.m, d); } d.set(p.data.slice(0, Math.max(0, VARI.size - w.at)), w.at); }
const variationFromSyx = (m) => (msgs) => {
  const d = P.fillKind(m, new Uint8Array(VARI.size));
  let key = null;
  for (const raw of msgs) {
    const p = parseDt1(raw, MODEL), w = p?.ok ? place(addrToInt(p.addr)) : null;
    if (w?.object === OBJECT.variation[m] && (key === null || key === w.key)) { putVariation(p, w, d); key = w.key; }
  }
  return key === null ? null : d;
};
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : 0, w = (p?.ok && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const item = items.get(w.key);
    item.msgs.push(m);
    if (p?.ok && p.data.length >= 16 && ((OBJECT.patch.includes(w.object) && a === TEMP[w.m] + w.move) || w.at === VARI.name)) item.name = nameOf(Uint8Array.from(p.data));
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ choosing patches
const SELECT = [0x7f, 0, 1, 0], MODE = [0x7f, 0, 0, 4], EDITOR = [0x7f, 0, 0, 1];
const numberOf = (bank, i) => (bank ? P.USER + i : i);
const selects = (dev, n) => dt1(MODEL, dev, SELECT, [n >> 7, n & 127]);
const current = async (api, m) => (await read(api, SYSTEM[m].parts.find((q) => q.name === 'common').address, 4)).reduce((v, b) => v * 16 + b, 0);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** Selects a patch and waits until the unit says it is playing it. */
const select = (m) => async (api, bank, i) => {
  const n = numberOf(bank, i), [mode] = await readBlock(api.g.client, MODEL, api.ctx.deviceId, MODE, 1);
  if (mode !== m) throw new Error(`The SY-1000 is in ${MODES[mode] ?? 'another'} mode: set it to ${MODES[m]} mode first`);
  await api.g.client.send(Uint8Array.from(selects(api.ctx.deviceId, n)));
  for (let k = 0; k < 10; k++) { if (await current(api, m) === n) return; await wait(50); }
  throw new Error(`The SY-1000 did not select ${P.PATCH_NUMBERS[n]}`);
};

// ------------------------------------------------------------------ following the panel
const following = (g) => !!g?.ctx?.sy1000Follow;
const follow = (on) => async (api) => {
  await api.g.client.send(Uint8Array.from(dt1(MODEL, api.ctx.deviceId, EDITOR, [on ? 1 : 0])));
  api.g.ctx.sy1000Follow = on;
  api.toast?.(on ? 'The SY-1000 now sends its panel changes here' : 'No longer following the panel');
  api.refresh?.();
};
const FOLLOW_ACTIONS = [
  { label: 'Follow the panel', title: 'The SY-1000 sends what you change on it', run: follow(true), available: (g) => !following(g) },
  { label: 'Stop following', title: 'The SY-1000 stops sending what you change on it', run: follow(false), available: (g) => following(g) },
];

// ------------------------------------------------------------------ the chain as a picture
const SVG = 'http://www.w3.org/2000/svg';
const drawChain = (m) => ({ data }) => {
  const L = PATCH[m], at = L.at('efct'), c = P.readChain(data, at), names = P.chainPlaces(c), IN = ['INST1', 'INST2', 'INST3', 'NORMAL'], H = 36, BOX = 104, LEFT = 204;
  const PER_ROW = 4, W = LEFT + PER_ROW * (BOX + 12), lines = c.lists.map((l) => Math.max(1, Math.ceil(l.length / PER_ROW)));
  const svg = document.createElementNS(SVG, 'svg'), height = lines.reduce((a, b) => a + b, 0) * H + 4;
  svg.setAttribute('viewBox', `0 0 ${W} ${height}`); svg.setAttribute('width', String(W));
  const el = (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); };
  const on = { 0: 'comp', 1: 'dist', 2: 'amp', 3: 'ns', 4: 'fx(1)%fx', 5: 'fx(2)%fx', 6: 'fx(3)%fx', 7: 'eq(1)', 8: 'eq(2)', 9: 'chorus', 10: 'delay(1)', 11: 'delay(2)', 12: 'mstDelay', 13: 'reverb' };
  let line = 0;
  names.forEach((label, r) => {
    const y = 4 + line * H, mid = y + 14, input = /^After input (\d)/.exec(label), x = input ? IN[data[at + 68 + Number(input[1])]] : '';
    const inst = /^INST(\d)/.exec(x), type = inst ? INST_TYPES[m][data[L.at(`inst(${inst[1]})%inst`) + 1]] : '';
    el('text', { x: 4, y: mid + (type ? -1 : 4), 'font-size': 11, fill: 'currentColor' }, input ? label.replace(/^After input \d/, `Input ${input[1]}: ${x}`) : label);
    if (type) el('text', { x: 4, y: mid + 11, 'font-size': 9, fill: 'currentColor', 'fill-opacity': data[L.at(`inst(${inst[1]})%inst`)] ? 0.8 : 0.45 }, `${type}${data[L.at(`inst(${inst[1]})%inst`)] ? '' : ' (off)'}`);
    for (let k = 0; k * PER_ROW < c.lists[r].length; k++) el('line', { x1: LEFT - 10, x2: LEFT + Math.min(PER_ROW, c.lists[r].length - k * PER_ROW) * (BOX + 12) - 12, y1: mid + k * H, y2: mid + k * H, stroke: 'currentColor', 'stroke-opacity': 0.5 });
    c.lists[r].forEach((id, i) => {
      const bx = LEFT + (i % PER_ROW) * (BOX + 12), y = 4 + (line + Math.floor(i / PER_ROW)) * H, base = on[id] ? L.at(on[id]) : null, lit = base === null || data[base], fx = id >= 4 && id <= 6 ? FX_TYPES[data[base + 1]][0] : '', small = fx || !lit;
      el('rect', { x: bx, y, width: BOX, height: 28, rx: 4, fill: 'var(--panel, #222)', stroke: 'currentColor', 'stroke-opacity': lit ? 1 : 0.35 });
      el('text', { x: bx + BOX / 2, y: y + (small ? 12 : 18), 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' }, P.CHAIN_NAMES[id]);
      if (small) el('text', { x: bx + BOX / 2, y: y + 23, 'text-anchor': 'middle', 'font-size': 8, fill: 'currentColor', 'fill-opacity': lit ? 1 : 0.5 }, `${fx}${fx && !lit ? ' ' : ''}${lit ? '' : '(off)'}`);
    });
    line += lines[r];
  });
  return svg;
};
/** Curve settings of a global EQ whose LOW GAIN is byte n of the output settings. */
const outEq = (n) => {
  const k = (i) => `io_${n + i}`;
  return { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: k(0), label: 'Low' }, { type: 'peak', freq: k(2), q: k(3), gain: k(1), label: 'Low-mid' }, { type: 'peak', freq: k(5), q: k(6), gain: k(4), label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: k(7), label: 'High' }] };
};

// ------------------------------------------------------------------ demo unit
function simulate() {
  const init = [0, 1].map((m) => P.defaults(PATCH[m], P.PATCH_PARAMS[m])), named = (m, s) => setName(Uint8Array.from(init[m]), s);
  const temp = [0, 1].map((m) => named(m, `${MODES[m].toUpperCase()} DEMO 1`)), user = [new Map(), new Map()], sys = [0, 1].map((m) => P.defaults(SYSTEM[m], P.SYSTEM_PARAMS[m])), play = P.defaults(PLAY, P.PLAY_PARAMS), vari = new Map();
  const userData = (m, n) => { if (!user[m].has(n)) user[m].set(n, named(m, `${MODES[m].toUpperCase()} DEMO ${n + 1}`)); return user[m].get(n); };
  const variation = (m, k, n) => { const id = `${m}.${k}.${n}`; if (!vari.has(id)) { const d = new Uint8Array(VARI.size); d[0] = k; P.fillKind(m, d); vari.set(id, setVariationName(d, `VARIATION ${n + 1}`)); } return vari.get(id); };
  const state = { mode: 0, follow: 0 };
  const locate = (L) => { const map = new Map(); for (const b of L.parts) for (let i = 0; i < b.size; i++) map.set(b.address + i, b.offset + i); return map; };
  const maps = { patch: PATCH.map(locate), sys: SYSTEM.map(locate), play: locate(PLAY) };
  /** The array and index behind an address. */
  function cell(a) {
    const top = Math.floor(a / A(1));
    if (top === 0x52 || top === 0x53) { const r = a - P.NAMES[top - 0x52], n = r >> 4, m = top - 0x52; return n < 400 ? [n < 200 ? userData(m, n) : writeText(new Uint8Array(16), 0, 16, `PRESET ${n - 199}`), r & 15] : null; }
    const w = place(a);
    if (!w) return null;
    if (w.kind !== undefined) return [variation(w.m, w.kind, w.slot), w.at];
    if (w.key === 'play') { const i = maps.play.get(a); return i === undefined ? null : [play, i]; }
    const patch = OBJECT.patch.includes(w.object), i = (patch ? maps.patch : maps.sys)[w.m].get(a - w.move);
    return i === undefined ? null : [patch ? (w.slot === undefined ? temp[w.m] : userData(w.m, w.slot)) : sys[w.m], i];
  }
  return {
    state, cell,
    handle(d) {
      if (d[0] !== 0xf0) return [];
      if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x69, 3, 0, 0, 0, 0, 0, 0, 0xf7])];
      if (d[1] !== 0x41 || MODEL.some((b, i) => d[3 + i] !== b)) return null;
      if (d[7] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const a = addrToInt(p.addr);
        if (p.addr[0] === 0x7f) {
          if (p.addr.join() === EDITOR.join()) [state.follow] = p.data;
          if (p.addr.join() === SELECT.join()) {
            const n = p.data[0] * 128 + p.data[1], m = state.mode, at = SYSTEM[m].at('common');
            sys[m].set([0, n >> 8, (n >> 4) & 15, n & 15], at);
            temp[m].set(n < 200 ? userData(m, n) : named(m, `PRESET ${n - 199}`));
          }
          return [];
        }
        p.data.forEach((b, i) => { const c = cell(a + i); if (c) c[0][c[1]] = b; });
        return [];
      }
      if (d[7] !== 0x11) return [];
      const addr = Array.from(d.slice(8, 12)), a = addrToInt(addr), size = addrToInt(Array.from(d.slice(12, 16)));
      if (addr.join() === MODE.join()) return [Uint8Array.from(dt1(MODEL, d[2], MODE, [state.mode]))];
      const out = [], bytes = Array.from({ length: size }, (_, i) => { const c = cell(a + i); return c && c[0][c[1]]; });
      for (let i = 0; i < size; i++) {
        if (bytes[i] === null) continue;
        let n = 1; while (i + n < size && bytes[i + n] !== null && n < 241) n++;
        out.push(Uint8Array.from(dt1(MODEL, d[2], intToAddr(a + i), bytes.slice(i, i + n))));
        i += n - 1;
      }
      return out;
    },
  };
}

// ------------------------------------------------------------------ complete dump, block by block as the maker's editor reads
const within = (test) => (raw) => { const p = parseDt1(raw, MODEL), w = p?.ok ? place(addrToInt(p.addr)) : null; return !!w && test(w); };
const count = (size) => (got) => got.reduce((n, x) => n + (parseDt1(x, MODEL)?.data.length ?? 0), 0) >= size;
const PACE = 0.013; // seconds a block takes
const asks = (L, move = 0) => (ctx) => L.parts.map((b) => rq1(MODEL, ctx.deviceId, intToAddr(b.address + move), b.size));
const step = (label, key, L, move, extra) => ({ label, bytes: asks(L, move), accept: within((w) => w.key === key), expect: count(L.size), seconds: Math.round(L.parts.length * PACE * 10) / 10 + 0.5, timeout: 4000, quiet: 1500, ...extra });
const steps = [0, 1].flatMap((m) => [
  step(`${MODES[m]} system`, `s${m}`, SYSTEM[m], 0),
  step(`${MODES[m]}: patch being played`, `t${m}`, PATCH[m], 0),
  ...Array.from({ length: P.USER }, (_, i) => step(`${MODES[m]} patch ${P.PATCH_NUMBERS[i]}`, `p${m}.${i}`, PATCH[m], P.userPatch(m, i) - TEMP[m], { entry: `${MODES[m]} user patches` })),
  ...KINDS[m].map((k, n) => ({
    label: `${MODES[m]} variations, ${k.label}`, entry: `${MODES[m]} variations`, seconds: Math.round(k.count * 2 * PACE * 10) / 10 + 0.5, timeout: 4000, quiet: 1500, expect: count(k.count * (16 + k.size)), accept: within((w) => w.m === m && w.kind === n),
    bytes: (ctx) => Array.from({ length: k.count }, (_, i) => [rq1(MODEL, ctx.deviceId, intToAddr(k.name(i)), 16), rq1(MODEL, ctx.deviceId, intToAddr(k.at(i)), k.size)]).flat(),
  })),
]);

// ------------------------------------------------------------------ objects
const NAME_HELP = 'Sixteen characters: letters, digits, space and signs';
const patchObject = (m) => {
  const L = PATCH[m], params = P.PATCH_PARAMS[m], key = OBJECT.patch[m], what = MODES[m].toLowerCase();
  return {
    key, page: `${MODES[m]} patch`, icon: m ? '◇' : '◆', label: `${MODES[m]} patch`, size: L.size, autoLoad: !m, cols: 3, namesFrom: [key],
    init: () => P.defaults(L, params), fetch: (api) => fetchParts(api, L), params, receive: receiver(L), sections: P.PATCH_SECTIONS,
    name: nameOf, setName, toCommon: toCommon(m), fromCommon: fromCommon(m),
    nameField: { ...byteName({ at: 0, length: 16 }), group: 'Name', help: NAME_HELP, send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(TEMP[m]), Array.from(d.slice(0, 16))) },
    groupInfo: {
      Place: { note: 'Where each effect and output sits.', draw: drawChain(m), wide: true },
      EQUALIZER1: { eq: gtEq('eq1') }, EQUALIZER2: { eq: gtEq('eq2') },
      ...SEQ_STEPS,
    },
    note: `Edits the ${what} patch being played (${what} mode). Store keeps it in a user patch.`,
    actions: FOLLOW_ACTIONS,
    sendAll: { label: 'Send to SY-1000', title: 'Replaces the patch being played, not a memory', build: (data, ctx) => writeParts(L, data, ctx.deviceId) },
    toSyx: (data, ctx) => writeParts(L, data, ctx.deviceId).flatMap((x) => Array.from(x)), fromSyx: fromSyx(L, params, key),
    slots: {
      label: 'Patches', banks: [[0, 'User (U01-1 - U50-4)'], [1, 'Preset (P01-1 - P50-4)']], count: () => 200, slotLabel: (bank, i) => P.PATCH_NUMBERS[numberOf(bank, i)], name: nameOf,
      recall: (bank, i, ctx) => selects(ctx.deviceId, numberOf(bank, i)),
      play: select(m),
      fetch: async (api, bank, i) => { if (!bank) return fetchParts(api, L, P.userPatch(m, i) - TEMP[m]); await select(m)(api, bank, i); return fetchParts(api, L); },
      fetchName: async (api, bank, i) => nameOf(await read(api, P.NAMES[m] + 16 * numberOf(bank, i), 16)),
      store: (bank, i, ctx, data) => writeParts(L, data, ctx.deviceId, P.userPatch(m, i) - TEMP[m]), writable: (bank) => bank === 0,
      note: (bank) => (bank ? 'Loading a preset also selects it on the SY-1000.' : 'Store writes the editor\'s patch into that memory.'),
    },
  };
};
const variationObject = (m) => ({
  groupInfo: SEQ_STEPS,
  key: OBJECT.variation[m], page: `${MODES[m]} variations`, icon: '▤', label: `${MODES[m]} variation`, size: VARI.size, notLive: true, cols: 3,
  init: () => setVariationName(P.fillKind(m, new Uint8Array(VARI.size)), 'INIT'), params: P.VARI_PARAMS[m],
  receive: () => null,
  name: variationName, setName: setVariationName, toCommon: variationToCommon(m), fromCommon: variationFromCommon(m),
  nameField: { ...byteName({ at: VARI.name, length: 16 }), group: 'Name', help: NAME_HELP },
  note: 'Settings of one INST, LFO, sequencer or effect, kept apart from the patches. Edit loads one; select it on the Play page.',
  toSyx: (data, ctx) => storeVariation(m, data[VARI.kind], 0, ctx, data).flatMap((x) => Array.from(x)), fromSyx: variationFromSyx(m),
  slots: {
    label: 'Variations', banks: KINDS[m].map((k, i) => [i, k.label]), count: (bank) => KINDS[m][bank].count, slotLabel: (_b, i) => String(i + 1).padStart(2, '0'), name: variationName,
    fetch: (api, bank, i) => fetchVariation(api, m, bank, i),
    fetchName: async (api, bank, i) => nameOf(await read(api, KINDS[m][bank].name(i), 16)),
    store: (bank, i, ctx, data) => storeVariation(m, bank, i, ctx, data), writable: () => true,
    note: () => 'Only a variation of the kind shown can be stored in its list.',
  },
});
async function fetchVariation(api, m, kind, i) {
  const k = KINDS[m][kind], d = new Uint8Array(VARI.size);
  d[VARI.kind] = kind; d.set(await read(api, k.name(i), 16), VARI.name); d.set(await read(api, k.at(i), k.size), VARI.data);
  return d;
}
function storeVariation(m, kind, i, ctx, data) {
  const k = KINDS[m][kind];
  if (data[VARI.kind] !== kind) throw new Error(`The variation in the editor is of the kind ${KINDS[m][data[VARI.kind]].label}: select that list`);
  return [...write(ctx.deviceId, k.at(i), data.slice(VARI.data, VARI.data + k.size)), dt1(MODEL, ctx.deviceId, intToAddr(k.name(i)), Array.from(data.slice(VARI.name, VARI.name + 16)))];
}
const setNames = (m) => [['gk', 'GK set', 'gkSetting'], ['normal', 'NORMAL set', 'normalSetting']].flatMap(([sect, label, part]) => Array.from({ length: 10 }, (_, i) => {
  const L = SYSTEM[m], at = L.at(`${part}(${i + 1})`), address = L.parts.find((q) => q.offset === at).address;
  return { ...byteName({ at, length: 8 }), label: `${label} ${i + 1}`, section: sect, card: 'Names', keys: Array.from({ length: 8 }, (_x, c) => `${sect === 'gk' ? 'gk' : 'nor'}${i + 1}n_name_${c}`), help: 'Eight characters', send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(address), Array.from(d.slice(at, at + 8))) };
}));
const systemObject = (m) => {
  const L = SYSTEM[m], params = P.SYSTEM_PARAMS[m];
  return {
    key: OBJECT.system[m], mainlib: false, page: `${MODES[m]} system`, icon: '⚙', label: `${MODES[m]} system`, size: L.size, cols: 3, namesFrom: [OBJECT.patch[m]],
    init: () => P.defaults(L, params), fetch: (api) => fetchParts(api, L), params, receive: receiver(L), sections: P.SYSTEM_SECTIONS, nameField: setNames(m),
    groupInfo: { 'MAIN L global EQ': { eq: outEq(2) }, 'MAIN R global EQ': { eq: outEq(12) }, 'SUB L global EQ': { eq: outEq(24) }, 'SUB R global EQ': { eq: outEq(34) } },
    note: `Settings of ${MODES[m].toLowerCase()} mode; kept by the SY-1000 as you change them.`,
    sendAll: { label: 'Send to SY-1000', question: () => `Replace all ${MODES[m].toLowerCase()} system settings of the SY-1000, with its pickup sets and program maps?`, build: (data, ctx) => writeParts({ parts: L.parts.map((q) => (q.name === 'common' ? { ...q, address: q.address + 4, offset: q.offset + 4, size: q.size - 4 } : q)) }, data, ctx.deviceId) },
    toSyx: (data, ctx) => writeParts(L, data, ctx.deviceId).flatMap((x) => Array.from(x)), fromSyx: fromSyx(L, params, OBJECT.system[m]),
  };
};

export default {
  keyboard: false, // the MIDI chart: note messages are not recognised
  unitSetup: [{ name: 'Device ID', value: '17', where: 'SYSTEM > MIDI > MIDI SETTING > DEVICE ID', need: 'every message of this editor.', required: true, more: 'Device ID 17 is 16 on this page: one less. For another number, set the device ID here to match.' }],
  coverage: 'Edits what Roland documents for the SY-1000: patches of the guitar and bass modes, their variations and the system settings. Its OS is encrypted: undocumented functions may be missing. Not checked on hardware.',
  identity: { family: [0x69, 0x03], model: [0x00, 0x00] },
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 10, // the pause of the maker's own editor
  speedTest: { target: { object: 'patch', label: 'Patch being played' } },
  describe(raw) {
    const p = parseDt1(raw, MODEL), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' ');
    if (p) return `SY-1000 DT1 ${hex(p.addr)} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}`;
    return raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b) && raw[7] === 0x11 ? `SY-1000 RQ1 ${hex(raw.slice(8, 12))} size ${addrToInt(Array.from(raw.slice(12, 16)))}` : null;
  },
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b),
  isRequest: (raw) => raw?.[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b) && raw[7] === 0x11,
  simulate, libraryItems,
  fullDump: steps,
  objects: [
    patchObject(0), patchObject(1), variationObject(0), variationObject(1), systemObject(0), systemObject(1),
    {
      key: 'utility', mainlib: false, page: 'Play', icon: '▶', label: 'Variations in use', size: PLAY.size, cols: 3, sections: P.PLAY_SECTIONS,
      init: () => P.defaults(PLAY, P.PLAY_PARAMS), fetch: (api) => fetchParts(api, PLAY), params: P.PLAY_PARAMS, receive: receiver(PLAY),
      note: 'What each block plays: PATCH is the patch\'s own settings, a number is a stored variation.',
    },
  ],
  requests: [
    { label: 'Guitar system', bytes: asks(SYSTEM[0]) },
    { label: 'Guitar patch being played', bytes: asks(PATCH[0]) },
    { label: 'Bass patch being played', bytes: asks(PATCH[1]) },
  ],
};

export const _test = { place, select, steps, SELECT };
