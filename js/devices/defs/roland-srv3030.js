// Roland SRV-3030 / SRV-3030D 24 Bit Digital Reverb (1998): the definition. Built from its MIDI Implementation and owner's
// manual alone (roland-srv3030-model.js, docs/devices/roland-srv3030.md); nothing ran in an emulator or on hardware.
import { readParam, formatParam } from '../../core/model/memmap.js';
import { eqGraph } from '../../core/ui/eqgraph.js';
import * as P from './roland-srv3030-model.js';
import { toCommon, fromCommon } from './roland-srv3030-translate.js';

const { upTo, AT, K, T, ADDR } = P, N = 'SRV-3030', UNITS = ['A', 'B'], chan = (ctx) => (ctx?.channel ?? 0) & 15, U8 = (x) => Uint8Array.from(x), pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const LOAD = 'The unit takes this only in BULK LOAD RECEIVE: press SYSTEM, turn NUMBER to BULK LOAD RECEIVE, press ENTER.';
const states = new WeakMap(), none = {};
const stateOf = (ctx) => { const k = ctx && typeof ctx === 'object' ? ctx : none; if (!states.has(k)) states.set(k, { at: null }); return states.get(k); };

// ------------------------------------------------------------------ the settings of a program
const params = [], layout = [], drawn = [];
const card = (group, x) => { if (!layout.some((l) => l.group === group)) layout.push({ group, ...x }); return group; };
/** One setting. o: its byte; u: 0 or 1 for a setting of unit A or B; sends: every byte that changes with it. */
function add(o, key, label, section, group, kind, { u = null, shown = null, after = null, sends = null, dynamic = null, relayout = false, help } = {}) {
  const { pair, ...k } = kind, own = pair ? [o, o + 1] : [o];
  params.push({
    key, label, section, group: card(group), offset: o, size: own.length, ...k, ...(help ? { help } : {}), ...(relayout ? { relayout: true } : {}),
    get: (d) => (pair ? d[o] * pair + d[o + 1] : d[o]),
    set: (d, v) => { if (pair) { d[o] = Math.floor(v / pair); d[o + 1] = v % pair; } else d[o] = v; after?.(d, v); if (u === 0 && P.stereo(d)) for (const x of own) { const t = P.twin(x); if (t !== null) d[t] = d[x]; } return d; },
    sends: (d) => { const l = sends ? sends(d) : own; return u === 0 && P.stereo(d) ? [...l, ...l.map(P.twin).filter((x) => x !== null)] : l; },
    ...(u !== null || shown || dynamic ? { dynamic: (d, ctx) => ({ ...dynamic?.(d, ctx), hidden: (u === 1 && P.stereo(d)) || !!(shown && !shown(d)) }) } : {}),
  });
}
const blockOf = (u) => upTo(P.BLOCK).map((i) => AT.block[u] + i).filter((o) => !P.RESERVED.has(o)), ASSIGNED = P.ASSIGNS.flatMap((a) => upTo(4).map((i) => a.at + i));
const wholeB = [AT.typeB, 47, 49, 51, 53, ...upTo(9).map((i) => AT.eq[1] + i)];
add(AT.structure, 'structure', 'Structure', 'main', 'Structure', { options: [[0, 'Dynamic dual'], [1, 'Series'], [2, 'Individual'], [3, 'Stereo']] }, { relayout: true, help: 'Stereo makes unit B the same as unit A.', after: (d, v) => { if (v === P.STEREO) P.fitAll(P.copyToB(d)); }, sends: (d) => (P.stereo(d) ? [AT.structure, ...wholeB, ...blockOf(1), ...ASSIGNED] : [AT.structure]) });
for (const u of [0, 1]) add(AT.typeA + u, `type${UNITS[u]}`, `Unit ${UNITS[u]}`, 'main', 'Structure', { options: P.TYPES.map((t, i) => [i, t]) }, { u, relayout: true, help: 'A new type starts with settings of this editor.', after: (d, v) => { P.setType(d, u, v); if (u === 0 && P.stereo(d)) P.fitAll(P.copyToB(d)); }, sends: () => [AT.typeA + u, ...blockOf(u), ...ASSIGNED] });
add(AT.mix, 'mix', 'Mix balance', 'main', 'Structure', { ...K.pct, help: '0 is the direct sound only, 100 the reverb only.' });
const ROUTE = { options: [[0, 'Off'], [1, 'Unit A'], [2, 'Unit B'], [3, 'Master']] };
add(AT.fxRoute, 'fxRoute', 'Effect on', 'main', 'Structure', ROUTE); add(AT.rss, 'rss', 'RSS on', 'main', 'Structure', { ...ROUTE, help: 'RSS places the sound in 3D.' });
const sep = (i, key, label, kind, help) => add(AT.sep + i, key, label, 'main', 'Dynamic separator', kind, { help });
sep(0, 'sepType', 'Type', { options: [[0, 'Off'], [1, 'Attack'], [2, 'Loudness'], [3, 'Note density'], [4, 'Drum']] }, 'Splits the input between the units. Works with Dynamic dual.'); sep(1, 'sepTo', 'Send to', K.unit); sep(2, 'sepRate', 'Rate', K.pct, 'A high value is slow and smooth.');
sep(3, 'sepFreq', 'Frequency', K.ds, 'For Attack and Drum.'); sep(4, 'sepSens', 'Sensitivity', K.pct); sep(5, 'sepLow', 'Low sensitivity', K.pct, 'For the bass drum.');
for (const u of [0, 1]) for (const [at, key, label, kind] of [[AT.input, 'input', 'Input level', K.pct], [AT.lpf, 'lpf', 'Low-pass', K.lowPass], [AT.hpf, 'hpf', 'High-pass', K.highPass], [AT.output, 'output', 'Output level', K.pct]]) add(at + u, `${key}${UNITS[u]}`, label, 'main', `Unit ${UNITS[u]}`, kind, { u });
add(AT.category, 'category', 'Category', 'main', 'Program', { options: ['Standard', 'Vocal', 'Instrument', 'Drums / percussion', 'Stereo', 'Special'].map((t, i) => [i, t]) });
add(AT.tone, 'tone', 'Preview sound', 'main', 'Program', { control: 'list', options: ['Voice', 'Piano', 'Mute guitar', 'Sax', 'Snare', 'Bass drum', 'Drums', 'Claves', 'Impulse', ...upTo(20).map((i) => `Card ${i + 1}`)].map((t, i) => [i, t]) }); add(AT.pattern, 'pattern', 'Preview pattern', 'main', 'Program', { options: [[0, 'Standard'], [1, 'Crescendo'], [2, 'Left to right']] });

const info = {};
for (const u of [0, 1]) {
  const L = UNITS[u];
  for (const type of upTo(4)) for (const [o, key, label, name, kind] of P.BLOCKS[type]) {
    const tap = typeof name === 'number', at = AT.block[u] + o, x = { u, shown: (d) => P.typeOf(d, u) === type };
    if (key === 'variation' && type < 2) { x.relayout = true; x.after = (d, v) => P.setVariation(d, u, v); x.sends = () => [at, AT.block[u] + P.field(type, 'size')[0], ...ASSIGNED]; }
    if (key === 'size' && type < 2) x.dynamic = (d) => { const [min, max] = P.sizeRange(d, u); return { min, max, format: (v) => String(v - min + 1) }; };
    add(at, `${L}${type}.${key}`, label, tap ? `taps${L}` : `rev${L}`, tap ? `Reflection ${L}${name}` : `${name} ${L}`, kind, x);
  }
  info[`Envelope ${L}`] = { envelope: { times: upTo(4).map((i) => `${L}3.time${i + 1}`), levels: [...upTo(3).map((i) => `${L}3.level${i + 1}`), 0], label: 'Envelope' } }; info[`Damping ${L}`] = { envelope: false }; info[`Gate ${L}`] = { envelope: false }; info[`Compressor ${L}`] = { envelope: false };
  P.EQ.forEach(([o, key, label, kind]) => add(AT.eq[u] + o, `eq${L}.${key}`, label, 'eq', `EQ ${L}`, kind, { u })); drawn.push([`EQ ${L}`, u]);
}
add(AT.fx, 'fxType', 'Type', 'fx', 'Effect', { options: [[0, 'Resonator'], [1, 'Phaser'], [2, 'Flanger / chorus']] }, { help: 'Set "Effect on" of the Structure tab to hear it.' });
for (const [o, key, label, kind] of P.FX) add(o, `fx.${key}`, label, 'fx', /^LFO/.test(label) ? 'LFO' : 'Effect', kind);

// assignments: the knobs in Play mode, then the pedal and MIDI controllers
function assign(a, key, section, group, blocks, tail, u) {
  const four = () => upTo(4).map((i) => a.at + i), on = (d) => P.targetsOf(d, a).length > 0, now = (d) => P.targetsOf(d, a)[d[a.at + 1]]?.[1];
  add(a.at, `${key}Block`, `Block${tail}`, section, group, { options: blocks }, { relayout: true, after: (d) => { d[a.at + 1] = 0; P.fit(d, a, true); }, sends: four, ...(u === 1 ? { shown: (d) => !P.stereo(d) } : {}) });
  add(a.at + 1, `${key}Target`, `Setting${tail}`, section, group, { control: 'list', options: [[0, 'Off']] }, { relayout: true, after: (d) => P.fit(d, a, true), sends: () => four().slice(1), shown: (d) => on(d) && !(u === 1 && P.stereo(d)), dynamic: (d) => ({ options: P.targetsOf(d, a).map(([t], i) => [i, t]) }) });
  for (const [i, t] of [[2, 'Minimum'], [3, 'Maximum']]) add(a.at + i, `${key}${t.slice(0, 3)}`, `${t}${tail}`, section, group, { min: 0, max: 127 }, { shown: (d) => on(d) && !(u === 1 && P.stereo(d)), dynamic: (d) => { const x = now(d); return x ? { min: P.low(x), max: P.high(x), options: x.options, format: x.format, control: x.options ? 'list' : undefined } : {}; } });
}
for (const n of upTo(3)) { const g = `Knob PARAM ${n + 1}`; add(AT.direct + 11 * n, `knob${n + 1}Link`, 'Move A and B', 'knobs', g, { ...K.onOff, help: 'Off: UNIT A/B on the unit selects which one the knob moves.' }); for (const u of [0, 1]) assign(P.ASSIGNS[2 * n + u], `knob${n + 1}${UNITS[u]}`, 'knobs', g, P.DIRECT_BLOCKS(u), ` ${UNITS[u]}`, u); }
const CC = [...upTo(31).map((i) => i + 1), ...upTo(32).map((i) => i + 64)];
for (const n of upTo(4)) { const g = `Controller ${n + 1}`; add(AT.control + 7 * n + 4, `ctl${n + 1}Source`, 'Controller', 'controls', g, { control: 'list', options: [[0, 'Expression pedal'], [1, 'Pitch bend'], [2, 'Aftertouch'], [3, 'Note number'], [4, 'Velocity'], ...CC.map((c, i) => [i + 5, `CC ${c}`])] }); assign(P.ASSIGNS[6 + n], `ctl${n + 1}`, 'controls', g, P.CONTROL_BLOCKS, '', null); }

const byKey = new Map(params.map((p) => [p.key, p]));
for (const [group, u] of drawn) info[group] = { wide: true, draw: ({ data, prev, set }) => {
  if (u && P.stereo(data)) return null; const k = (x) => `eq${UNITS[u]}.${x}`, get = (key) => { const p = byKey.get(key), v = readParam(data, p); return { v, text: formatParam(p, v), min: p.min, max: p.max }; };
  const band = (w, label, shelf) => ({ type: shelf && !data[AT.eq[u] + (w === 'low' ? 2 : 8)] ? shelf : 'peak', freq: k(`${w}Freq`), gain: k(`${w}Gain`), q: k(`${w}Q`), label });
  return eqGraph({ spec: { bands: [band('low', 'Low', 'lowshelf'), band('mid', 'Mid'), band('high', 'High', 'highshelf')], range: 12 }, get, set, prev });
} };
const live = (d, list, ctx) => [...new Set(list)].map((o) => P.set(ADDR.live + o, [d[o]], ctx));

// ------------------------------------------------------------------ EZ Edit: a page of its own, since it changes the rest
const ezName = ['', '', 'Liveness', 'Room size', 'Wall type', 'Distance', 'Unit output level'];

// ------------------------------------------------------------------ reading
async function read(api, addr, size, whole, what) {
  const g = new P.Gathered(); let any = 0;
  try { await api.g.client.request(U8(P.ask(addr, size, api.ctx)), { collect: (m, r) => { if (!g.add(r ?? m.raw)) return false; any++; return true; }, complete: () => !!whole(g), quiet: 500, resolveOnQuiet: true, timeout: 3000 }); } catch (err) {
    if (!any && /time|answer|respon|reply/i.test(err?.message ?? '')) throw new Error(`No answer. The device ID here must be DEV ID of the ${N} less one (see the Connect page).`); throw err;
  }
  const d = whole(g); if (!d) throw new Error(`The ${N} did not send ${what} completely. Read again.`); return d;
}
const readInUse = (api) => read(api, ADDR.temp, P.SIZE, (g) => g.inUse, 'the program'), readUser = (api, n) => read(api, P.place(n), P.SIZE, (g) => g.program(n), 'the program'), readSystem = (api) => read(api, 0, P.SYSTEM, (g) => g.system, 'its settings');
const recall = (bank, n, ctx) => [[0xb0 | chan(ctx), 0, Number(bank)], [0xc0 | chan(ctx), n]];
async function open(api, bank, i) { for (const m of recall(bank, i, api.ctx)) await api.g.client.send(U8(m)); await pause(api.g.demo ? 5 : 300); stateOf(api.ctx).at = Number(bank) === 1 ? i : null; return readInUse(api); }
const same = (a, b) => a.every((v, i) => v === b[i] || P.RESERVED.has(i));

const STARTS = [['Hall', 0], ['Gate', 1], ['Ambience', 2], ['Non-linear', 3]];
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.SIZE, cols: 3, generator: true, patchKinds: ['effect'], init: () => P.first(), params, layout, groupInfo: info, name: P.nameOf, category: () => 'none',
  sections: [{ key: 'main', label: 'Structure' }, ...UNITS.flatMap((L) => [{ key: `rev${L}`, label: `Reverb ${L}` }, { key: `taps${L}`, label: `Reflections ${L}`, rows: { match: /^Reflection/, title: `Reflections ${L}`, head: 'No.' } }]), { key: 'eq', label: 'EQ' }, { key: 'fx', label: 'Effect' }, { key: 'knobs', label: 'Knobs' }, { key: 'controls', label: 'Control assign' }],
  emptySection: (key, d) => (d && P.stereo(d) && /B$/.test(key) ? 'In Stereo, unit B is the same as unit A.' : 'This reverb type has no single reflections.'),
  nameField: { length: P.NAME, get: P.nameOf, set: P.writeName, chars: String.fromCharCode(...upTo(95).map((i) => i + 32)), label: 'Name', help: 'Up to 14 characters' },
  note: 'You hear a change at once; it is not stored.',
  fetch: readInUse, sendParam: (p, _v, d, ctx) => (p.sends ? live(d, p.sends(d), ctx) : live(d, upTo(P.NAME), ctx)),
  sendAll: { label: `Send to ${N}`, title: 'Play this program; nothing is stored. It takes some seconds.', memory: false, needs: 'sysex', build: (d, ctx) => live(d, P.used(d), ctx) },
  actions: [{ label: 'New…', title: 'Start from a reverb type', sends: false, run: async (api) => {
    const pick = await api.form('New program', [{ key: 'n', label: 'Start from', type: 'select', value: '0', options: STARTS.map(([t], i) => ({ value: String(i), label: t })) }], 'Load'); if (!pick) return false; const [t, type] = STARTS[Number(pick.n)]; api.setData(P.first(t, type)); return false;
  } }],
  toSyx: (d, ctx) => [...P.bulk(ADDR.temp, d, ctx), P.set(ADDR.load, [0], ctx)].flat(), fromSyx: (msgs) => { const g = P.gather(msgs); return g.inUse ?? g.programs[0]?.[1] ?? null; },
  slots: {
    label: 'Programs', banks: P.BANKS, count: P.PROGRAMS, slotLabel: (_b, i) => String(i + 1), name: P.nameOf, writable: (b) => Number(b) === 1, scannable: (b) => Number(b) === 1, storeNeeds: 'sysex',
    recall, fetch: open, fetchName: async (api, _b, i) => P.nameOf(await readUser(api, i)),
    store: (_b, i, ctx, d) => [...P.storeProgram(i, d, ctx), P.save(ctx)],
    storeQuestion: (_b, i, ctx) => { const was = ctx?.names?.program?.get?.(`1:${i}`); return `Replace user program ${i + 1}${was ? ` ("${was}")` : ''}? ${LOAD}`; },
    stored: async (api, _b, i, d) => { await pause(api.g.demo ? 5 : 1000); if (same(await readUser(api, i), d)) return true; api.toast?.(`Not stored. ${LOAD}`, 'warn', 9000); return false; },
    note: (b) => (Number(b) === 1 ? `Store: ${LOAD[0].toLowerCase()}${LOAD.slice(1)}` : Number(b) === 2 ? 'Edit a preset, then store it as a user program.' : 'These need the memory card in the unit.'),
  },
  toCommon, fromCommon,
};

// EZ Edit has the same bytes as the program; its own page keeps them out of a normal Send.
const ezParams = [
  ...UNITS.flatMap((L, u) => [
    { key: `time${L}`, label: 'Reverb time', offset: 2 * u, pair: 14 + 10 * u, min: 0, max: 10099, format: (v) => `${(v / 100).toFixed(2)} s`, help: 'For the types Reverb and Gate reverb.' },
    ...upTo(5).map((i) => ({ key: `ez${i}${L}`, label: ezName[i + 2], offset: 4 + 5 * u + i, byte: (i === 4 ? 21 : 16 + i) + 10 * u, min: 0, max: 100 })),
  ].map((p) => ({ ...p, group: `Unit ${L}` }))),
  { key: 'effect', label: 'Effect', group: 'Both units', offset: 14, byte: 20, min: 0, max: 100, help: 'The amount of the effect.' }, { key: 'balance', label: 'Mix balance', group: 'Both units', offset: 15, byte: 22, min: 0, max: 100 },
].map(({ pair, byte, ...p }) => ({ ...p, size: pair ? 2 : 1, from: pair ? [pair, pair + 1] : [byte], get: (d) => (pair ? d[p.offset] * 100 + d[p.offset + 1] : d[p.offset]), set: (d, v) => { if (pair) { d[p.offset] = Math.floor(v / 100); d[p.offset + 1] = v % 100; } else d[p.offset] = v; return d; } }));
const ezBytes = (d, p) => p.from.map((o, i) => [o, d[p.offset + i]]), ezFrom = (d) => { const e = new Uint8Array(16); for (const p of ezParams) p.from.forEach((o, i) => { e[p.offset + i] = d[o]; }); return e; };
const ez = {
  key: 'ez', page: 'EZ Edit', icon: '◇', label: 'EZ Edit', size: 16, cols: 3, mainlib: false, generator: false, init: () => ezFrom(P.first()), name: () => '', params: ezParams,
  note: 'One setting here makes the unit change many settings of the program. To see them, read the program again on its page.',
  fetch: async (api) => ezFrom(await readInUse(api)), sendParam: (p, _v, d, ctx) => ezBytes(d, p).map(([o, v]) => P.set(ADDR.live + o, [v], ctx)),
};

// ------------------------------------------------------------------ the system
const sys = (offset, key, label, group, x) => ({ key, label, offset, group, ...x }), CCS = { control: 'list', options: [[0, 'Off'], ...CC.map((c, i) => [i + 1, `CC ${c}`])] }, level = { options: [[0, '-20 dBm'], [1, '-10 dBm'], [2, '+4 dBm']] };
const MAPS = [[0, 'Off'], [1, 'Bypass'], [2, 'Preset'], [3, 'User'], ...upTo(10).map((i) => [i + 4, `Card ${'ABCDEFGHIJ'[i]}`])];
const systemParams = [
  sys(0, 'inSwitch', 'Input level', 'Levels', level), sys(1, 'inVolume', 'Input volume', 'Levels', K.volume), sys(2, 'outSwitch', 'Output level', 'Levels', level), sys(3, 'outVolume', 'Output volume', 'Levels', K.volume),
  sys(7, 'dry', 'Dry sound', 'Levels', { ...K.onOff, help: 'Off: only the reverb goes out.' }), sys(8, 'dryA', 'Dry pan A', 'Levels', K.dryPan), sys(9, 'dryB', 'Dry pan B', 'Levels', K.dryPan),
  sys(6, 'clock', 'Master clock', 'Digital (SRV-3030D)', { options: [[0, '44.1 kHz'], [1, '48 kHz'], [2, 'External']] }), sys(4, 'digitalIn', 'Digital input', 'Digital (SRV-3030D)', K.volume), sys(5, 'digitalOut', 'Digital output', 'Digital (SRV-3030D)', K.volume),
  sys(12, 'rssMode', 'RSS for', 'Unit', { options: [[0, 'Speakers'], [1, 'Headphones']] }), sys(10, 'preview', 'PREVIEW button', 'Unit', K.onOff), sys(11, 'repeat', 'Preview repeat', 'Unit', K.onOff), sys(13, 'contrast', 'Display contrast', 'Unit', { min: 0, max: 10 }), sys(14, 'display', 'Display', 'Unit', { options: [[0, 'Structure'], [1, 'Pattern']] }),
  sys(15, 'foot', 'Foot switch', 'Unit', { options: [[0, 'Off'], [1, 'Bypass'], [2, 'Preview']] }), sys(16, 'footType', 'Foot switch type', 'Unit', { options: [[0, 'Momentary'], [1, 'Latch']] }),
  sys(17, 'startMode', 'Start with', 'Power on', { options: [[0, 'The program below'], [1, 'The last program']] }), sys(18, 'startBank', 'Bank', 'Power on', { options: [[0, 'Preset'], [1, 'User']] }), sys(19, 'startNumber', 'Program', 'Power on', { min: 0, max: 99, control: 'list', options: upTo(100).map((i) => [i, String(i + 1)]) }),
  sys(20, 'channel', 'MIDI receive channel', 'MIDI', { control: 'list', options: [...upTo(16).map((i) => [i, String(i + 1)]), [16, 'Omni']] }), sys(22, 'ccPreview', 'Preview', 'MIDI', CCS), sys(23, 'ccBypass', 'Bypass', 'MIDI', CCS), sys(24, 'ccVolume', 'Input volume by', 'MIDI', CCS), sys(25, 'ccMin', 'Volume minimum', 'MIDI', K.volume), sys(26, 'ccMax', 'Volume maximum', 'MIDI', K.volume),
  ...upTo(128).flatMap((i) => { const g = `Program change ${i + 1}`; return [{ ...sys(P.MAP + 2 * i, `pc${i + 1}Bank`, 'Bank', g, { options: MAPS }), section: 'map' }, { ...sys(P.MAP + 2 * i + 1, `pc${i + 1}Number`, 'Program', g, { control: 'list', options: upTo(100).map((n) => [n, String(n + 1)]) }), section: 'map' }]; }),
].map((p) => ({ section: 'main', ...p }));
const firstSystem = () => { const d = new Uint8Array(P.SYSTEM); d.set([2, 0x39, 2, 0x39, 0x39, 0x39, 0, 1, 0, 100, 1, 0, 0, 5, 0, 1, 0, 1, 0, 0, 0]); d[26] = 0x39; for (const i of upTo(128)) { d[P.MAP + 2 * i] = i < 100 ? 3 : 0; d[P.MAP + 2 * i + 1] = i < 100 ? i : 0; } return d; };
const systemBytes = upTo(P.SYSTEM).filter((i) => !P.SYSTEM_RESERVED.has(i));
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: P.SYSTEM, cols: 4, mainlib: false, init: firstSystem, params: systemParams, name: () => '',
  sections: [{ key: 'main', label: 'System' }, { key: 'map', label: 'Program change map', rows: { match: /^Program change/, title: 'Program change map', head: 'No.', note: 'Used after bank select 0.' } }],
  note: 'A change works at once. Send stores all settings in the unit.', fetch: readSystem, sendParam: (p, _v, d, ctx) => P.set(ADDR.liveSystem + p.offset, [d[p.offset]], ctx),
  sendAll: { label: `Send to ${N}`, title: 'Set and store all system settings', memory: true, needs: 'sysex', question: () => `Replace the system settings and the program change map of the ${N}?`, build: (d, ctx) => [...systemBytes.map((o) => P.set(ADDR.liveSystem + o, [d[o]], ctx)), P.save(ctx)] },
  toSyx: (d, ctx) => [...P.bulk(0, d, ctx), P.save(ctx)].flat(), fromSyx: (msgs) => P.gather(msgs).system,
};

// ------------------------------------------------------------------ files, dumps, demo mode
const what = (m) => {
  const { addr: a } = m; if (a === ADDR.load) return 'load the program sent'; if (a === ADDR.save) return 'store what was sent'; if (a >= ADDR.live) return 'a change of the program in use'; if (a >= ADDR.liveSystem) return 'a change of the system';
  if (a >= ADDR.temp) return 'the program in use'; if (a < 512) return 'system settings'; const n = (a >> 9) - 1; return n < P.PROGRAMS ? `user program ${n + 1}` : 'data';
};
const of = (msgs, from, to) => msgs.filter((r) => { const m = P.parse(r); return m && !m.ask && m.addr >= from && m.addr < to; });
function libraryItems(msgs) {
  const g = P.gather(msgs), items = g.programs.map(([n, d]) => ({ key: `p${n}`, label: `User program ${n + 1}`, name: P.nameOf(d), object: 'program', data: d, msgs: [...of(msgs, P.place(n), P.place(n + 1)), U8(P.save())] }));
  if (g.inUse) items.push({ key: 'now', label: 'Program in use', name: P.nameOf(g.inUse), object: 'program', data: g.inUse, msgs: [...of(msgs, ADDR.temp, ADDR.load), U8(P.set(ADDR.load, [0]))] });
  if (g.system) items.push({ key: 'system', label: 'System', name: 'System', object: 'system', data: g.system, msgs: [...of(msgs, 0, 512), U8(P.save())] }); return items;
}
const step = (label, entry, addr, size, whole) => ({ label, entry, bytes: (ctx) => P.ask(addr, size, ctx), accept: (r) => { const m = P.parse(r); return !!m && !m.ask && m.addr >= addr && m.addr < addr + 512; }, expect: (got) => !!whole(P.gather(got)), seconds: 0.2, timeout: 3000, quiet: 500, retry: 1 });

function simulate({ bulk = true } = {}) {
  const st = { bulk, saved: 0 }, users = upTo(P.PROGRAMS).map((n) => { const [t, type] = STARTS[n % 4], d = P.first(n < 4 ? t : `${t} ${(n >> 2) + 1}`, type); d[AT.mix] = 30 + n % 40; return d; }), presets = upTo(P.PROGRAMS).map((n) => P.first(`Demo preset ${n + 1}`, n % 4));
  st.users = users; st.system = firstSystem(); st.now = users[0].slice(); st.wait = users[0].slice(); let bank = 0;
  const out = (addr, d, id) => P.bulk(addr, d, { deviceId: id }).map(U8);
  st.handle = (r) => {
    if ((r[0] & 0xf0) === 0xb0 && r[1] === 0) { bank = r[2]; return []; }
    if ((r[0] & 0xf0) === 0xc0) { const map = [st.system[P.MAP + 2 * r[1]], st.system[P.MAP + 2 * r[1] + 1]], [b, n] = bank ? [bank, r[1]] : [map[0] === 3 ? 1 : map[0] === 2 ? 2 : 0, map[1]], d = b === 1 ? users[n] : b === 2 ? presets[n] : null; if (d) st.now = d.slice(); return []; }
    const m = P.parse(r); if (!m) return []; const { addr: a, data } = m;
    if (m.ask) { if (a >= ADDR.load) return []; if (a >= ADDR.temp) return out(ADDR.temp, st.now, m.dev); if (a < 512) return out(0, st.system, m.dev); const n = (a >> 9) - 1; return users[n] ? out(P.place(n), users[n], m.dev) : []; }
    if (a === ADDR.save) { st.saved++; return []; } if (a === ADDR.load) { if (st.bulk) st.now = st.wait.slice(); return []; }
    if (a >= ADDR.live) { st.now[a - ADDR.live] = data[0]; return []; } if (a >= ADDR.liveSystem) { st.system[a - ADDR.liveSystem] = data[0]; return []; }
    if (!st.bulk) return []; const to = a >= ADDR.temp ? [st.wait, a - ADDR.temp] : a < 512 ? [st.system, a] : [users[(a >> 9) - 1], a & 511]; data.forEach((v, i) => { if (to[0] && to[1] + i < to[0].length) to[0][to[1] + i] = v; }); return [];
  };
  return st;
}

export const def = {
  simulate, fromDocs: true,
  coverage: `Edits all settings of a program and of the system as they sound, reads and stores the 100 user programs, and plays the presets and card programs. Built from Roland's manuals, not checked on a unit.`,
  sysex: { manufacturer: [0x41], model: [0, 0x12], deviceIdDefault: 0 }, identity: false, keyboard: false,
  gapAfter: (b) => { if ((b[0] & 0xf0) === 0xc0) return 300; const m = b[0] === 0xf0 ? P.parse(b) : null; if (!m || m.ask) return 0; const o = m.addr - ADDR.live; return m.addr === ADDR.save ? 1000 : m.addr === ADDR.load ? 300 : [AT.typeA, AT.typeB, AT.structure].includes(o) ? 200 : AT.block.includes(o) ? 100 : m.data.length > 1 ? 40 : 20; },
  unitSetup: [
    { name: 'MIDI DEVICE ID', value: '1 (device ID 0 here)', where: 'Press SYSTEM, turn NUMBER to DEV ID.', need: 'every SysEx message.', required: true, more: 'The device ID here is the number on the unit less one.' },
    { name: 'BULK LOAD', value: 'BULK LOAD RECEIVE, then ENTER', where: 'Press SYSTEM, turn NUMBER to BULK LOAD RECEIVE.', need: 'storing programs.', when: 'You store or send back a dump.', more: 'ENTER again ends it, then press SYSTEM. The buttons do nothing else meanwhile.' },
    { name: 'MIDI RX CHANNEL', value: 'The MIDI channel selected here', where: 'Press SYSTEM, turn NUMBER to RX CH.', need: 'choosing programs.' },
  ],
  isOwn: P.isOwn, isRequest: (r) => P.isOwn(r) && r[5] === 0x11, recognise: (r) => { const m = P.parse(r); return !!m && !m.ask; },
  describe: (r) => { if (!P.isOwn(r)) return null; const m = P.parse(r); return m ? `${N} ${m.ask ? 'request: ' : ''}${what(m)}` : `${N} message with a wrong checksum`; },
  libraryItems, fullDump: [step('System', 'System', 0, P.SYSTEM, (g) => g.system), ...upTo(P.PROGRAMS).map((n) => step(`User program ${n + 1}`, 'User programs', P.place(n), P.SIZE, (g) => g.program(n)))],
  sendQuestion: (msgs) => { const g = P.gather(msgs), l = [...(g.programs.length ? [g.programs.length === 1 ? `user program ${g.programs[0][0] + 1}` : `${g.programs.length} user programs`] : []), ...(g.system ? ['the system settings'] : [])]; return l.length ? `This replaces ${l.join(' and ')} in the ${N}. ${LOAD}` : null; },
  /** Bulk data takes effect with one message more: a dump goes back with it. */
  tidySend: (msgs, ctx) => {
    const own = msgs.filter((r) => { const m = P.parse(r); return m && !m.ask; }), has = (a) => own.some((r) => P.parse(r).addr === a), g = P.gather(own), rest = msgs.filter((r) => !P.isOwn(r));
    const out = own.map((r) => { const m = P.parse(r); return U8(P.set(m.addr, m.data, ctx)); }); if ([...g.n.keys()].some((a) => a >= ADDR.temp && a < ADDR.load) && !has(ADDR.load)) out.push(U8(P.set(ADDR.load, [0], ctx))); if ([...g.n.keys()].some((a) => a < ADDR.temp) && !has(ADDR.save)) out.push(U8(P.save(ctx))); return [...rest, ...out];
  },
  requests: [{ label: 'Program in use', bytes: (ctx) => P.ask(ADDR.temp, P.SIZE, ctx) }, { label: 'System settings', bytes: (ctx) => P.ask(0, P.SYSTEM, ctx) }, { label: 'User program 1', bytes: (ctx) => P.ask(P.place(0), P.SIZE, ctx) }],
  objects: [program, ez, system],
  midiNotes: [
    'Bank select (CC 0) 0 uses the program change map, 1 the user programs, 2 the presets, 3 to 12 the card banks A to J. Then program changes 1 to 100 choose the program.', 'MIDI THRU/OUT is a THRU. It becomes an OUT only while the unit answers.',
    'Changes of one setting work at any time. Whole programs for a memory place work only in BULK LOAD RECEIVE.',
  ],
};
export default def;
export const _test = { P, stateOf, program, ez, system, byKey, open, read, readInUse, live };
