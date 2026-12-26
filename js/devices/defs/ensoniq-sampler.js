// The editor of Ensoniq's disk samplers (EPS, EPS-16 PLUS, ASR-10): wavesamples, layers, instruments, pitch tables, the eight tracks, system and
// sequencer settings, and the bank effect where the unit sends it. The samples go as files of disk images (ensoniq-disk-page.js), not over MIDI; sequences have no SysEx. What a unit has of
// its own comes in U. Notes: docs/devices/ensoniq-asr10.md, ensoniq-eps16plus.md.
import { charRange } from '../generic/namefield.js';
import { svg as s } from '../../core/ui/dom.js';
import { diskSamples } from './ensoniq-disk-page.js';
import { CMD, PAGE, command, dataMessage, param, askParam, parse, isEps, isHeader, taken, answer, paramValue } from './ensoniq-eps-protocol.js';

const chOf = (ctx) => (ctx?.deviceId ?? 0) & 15, WAIT = 1;
/** U: name; P its settings, X its effect records or null, effects { list() } where it takes effects but sends none, T its translator (ensoniq-sampler-*.js); errors by number; harmful(message) => why
 *  or null; makeTable, the way to a new pitch table on the unit; system, first values; loads: parts of the OS come from its disk;
 *  keep: an instrument's changed settings are lost with the next block, unless the instrument is asked for first;
 *  openTable: messages reach only the pitch table open on the unit; patchNote, tracksNote: notes of its own;
 *  floppy: the blocks of its largest floppy, if not 1600; simulate, coverage, unitSetup. */
export function samplerDef(U) {
const { P, X, harmful } = U, { TR, initWave, initLayer, initInstrument, initTable } = U.T;
const at = P.at;
const EDIT = P.waveParams(), LAYER = P.layerParams(), INST = P.instrumentParams(), TRACKS = P.trackParams(), TABLE = P.tableParams(), SYSTEM = P.systemParams(), EFFECT = X?.effectParams(), READS = X && !U.effects; // READS: the unit sends its effect
const SYSTEM_SIZE = SYSTEM.length;

// ------------------------------------------------------------------ reading: the unit sends a block after our "taken" (def.answer)
const PUT = { [CMD.getInstrument]: CMD.putInstrument, [CMD.getLayer]: CMD.putLayer, [CMD.getWave]: CMD.putWave, [CMD.getTable]: CMD.putTable, [CMD.getEffect]: CMD.effect };
const SIZE = { [CMD.putInstrument]: P.INSTRUMENT_SIZE, [CMD.putLayer]: P.LAYER_SIZE, [CMD.putWave]: P.WAVE_SIZE, [CMD.putTable]: P.TABLE_SIZE };
const MODE = INST.find((p) => p.key === 'patchMode'), ASK = MODE ?? INST.find((p) => p.cmd); // ASK: a setting every instrument has
/** Without a patch select mode (the EPS) the patch that settings reach is the one played now, and controller 70 chooses it: on the base
 *  channel, with MIDI IN MODE on OMNI or POLY and MIDI CONTROLLERS on. */
const PATCH_CC = 70, PATCH_VALUES = [0, 32, 64, 127], choosePatch = (ctx, k) => Uint8Array.of(0xb0 | chOf(ctx), PATCH_CC, PATCH_VALUES[k]);
const ERRORS = U.errors, NAME = U.name;
/** Why the unit refuses, or null. An answer 1 of a unit with parts of its OS on disk (U.loads) says "wait": the real one follows. */
const refusedBy = (p) => { const a = answer(p); return a && !(U.loads && a === WAIT) ? ERRORS[a] ?? `error ${a}` : null; };
/** The unit drops the settings of a layer that the patch playing now leaves out, and of its wavesamples; blocks it takes. So the
 *  patches of each instrument are kept from its last block, and a silent layer's settings go by a block or with patch 00 opened. */
/** U.keep (the EPS): once an instrument's block was written, the unit holds later settings of it apart and forgets them when a layer's or a
 *  wavesample's block comes. Asking for the instrument puts them in place. Kept by what goes out (gapAfter). */
const unsaved = new Set(), saveFirst = (ctx, i) => (U.keep && unsaved.has(i) ? [command(chOf(ctx), CMD.getInstrument, i)] : []);
/** True when a message asks for them: what follows waits until a part of the OS that may be needed for the answer is loaded. */
function noteSettings(p) { if (p.cmd === CMD.param && p.words[3] >> 8 === PAGE.instrument) unsaved.add(p.words[0]); return p.cmd === CMD.getInstrument && unsaved.delete(p.words[0]); }
const patches = new Map(), notePatches = (i, d) => { P.tables.set(i, P.tablesOf(d)); return patches.set(i, Uint8Array.from(d.subarray(0, 0x30))); };
/** Which table each layer plays, as last read (2 + table; 0 STANDARD, 1 NO PITCH). The unit reaches a table only through such a layer. */
const plays = new Map(), notePlays = (i, l, d) => plays.set(`${i}:${l}`, d[0x22]);
const playersOf = (i, t) => (P.tables.get(i)?.includes(t) ? Array.from({ length: P.LAYERS }, (_, l) => l).filter((l) => plays.get(`${i}:${l}`) === t + 2) : []);
function heard(i, l) {
  const d = patches.get(i); if (!d) return true;
  const mode = MODE ? d[MODE.offset] : 0; return (mode >= 1 && mode <= 4 ? [mode - 1] : [0, 1, 2, 3]).every((k) => (d[0x22 + 2 * k] >> l) & 1);
}
function opened(ctx, i, l, msgs) {
  if (heard(i, l) || !msgs.length) return msgs;
  const d = patches.get(i), to = ([page, n], v) => param(chOf(ctx), i, 0, 1, page, n, v), bits = [PAGE.instrument, 0];
  if (!MODE) return [choosePatch(ctx, 0), to(bits, 0xff), ...msgs, to(bits, d[0x22])];
  return [to(MODE.cmd, 1), to(bits, 0xff), ...msgs, to(bits, d[0x22]), to(MODE.cmd, d[MODE.offset])];
}
/** A block, or null when there is none. */
async function block(api, cmd, ...where) {
  const { client, ctx } = api.g;
  const r = await client.request(command(chOf(ctx), cmd, ...where), { match: (_m, raw) => { const p = parse(raw); return !!p?.data || !!refusedBy(p); }, timeout: U.loads ? 20000 : 5000 });
  const p = parse(r.raw ?? r);
  if (p.data && cmd === CMD.getInstrument) notePatches(where[0], p.data);
  if (p.data && cmd === CMD.getLayer) notePlays(where[0], where[1], p.data);
  if (p.data) return SIZE[PUT[cmd]] && p.data.length < SIZE[PUT[cmd]] ? null : p.data.slice(0, SIZE[PUT[cmd]] ?? p.data.length);
  if ([5, 6, 8, ...(U.openTable ? [2] : [])].includes(answer(p))) return null;
  throw new Error(`The ${NAME} says: ${refusedBy(p)}.`);
}
async function value(api, i, p) {
  const { client, ctx } = api.g, [page, n] = p.cmd;
  const r = await client.request(askParam(chOf(ctx), i, 0, 1, page, n), { match: (_m, raw) => { const q = parse(raw); return (q?.cmd === CMD.param && q.words[3] === ((page << 8) | n)) || !!refusedBy(q); }, timeout: 3000 });
  return paramValue(parse(r.raw ?? r), p.listed);
}
/** A wavesample belongs to one layer and is reached through it alone: through another one the unit drops settings, with or without an
 *  error of any number, and gives the block only now and then. A question for a setting is answered with its value only through the right one. */
const owner = new Map(), ownKey = (i, w) => `${i}:${w}`, layerOf = (i, w) => owner.get(ownKey(i, w)) ?? 0;
const OWN = PAGE.filter << 8 | 1; // the question: a setting every wavesample has
const noteOwner = (raw) => { const p = parse(raw); if (p?.cmd === CMD.param && p.words[3] === OWN) owner.set(ownKey(p.words[0], p.words[2]), p.words[1]); };
async function findOwner(api, i, w, layers) {
  if (layers.length === 1) owner.set(ownKey(i, w), layers[0]);
  const known = owner.get(ownKey(i, w)), { client, ctx } = api.g; if (layers.length < 2) return;
  for (const l of [...new Set([known, ...layers])].filter((q) => layers.includes(q))) {
    const r = await client.request(askParam(chOf(ctx), i, l, w, OWN >> 8, OWN & 255), { match: (_m, raw) => parse(raw)?.cmd === CMD.param, timeout: 250 }).catch((err) => { if (err?.cancelled) throw err; return null; });
    owner.delete(ownKey(i, w));
    if (r) { noteOwner(r.raw ?? r); return; }
  }
}
const none = (what) => new Error(`${what} is empty on the ${NAME}.`);

// ------------------------------------------------------------------ parts of the OS on disk (U.loads)
/** The EPS and EPS-16 PLUS keep the code for reading and writing blocks on their OS disk: the first such message is answered "wait" (1) at once
 *  and carried out once that part is loaded, some seconds later, with its real answer. Data sent meanwhile is lost (17h): it goes again
 *  after that answer. Anything else sent meanwhile can stop the unit, so nothing goes out for a while. */
const disk = { loading: 0, warm: false, asked: false, lost: null }, NEEDS = [CMD.getInstrument, CMD.getLayer, CMD.getWave, CMD.getTable, CMD.putInstrument, CMD.putLayer, CMD.putWave, CMD.putTable, CMD.putEffect];
const loadingNow = () => disk.loading && Date.now() - disk.loading < 60000;
/** The pause after a message to a unit that may be loading, or 0 for the usual one. */
function diskPause(b, p) {
  if (p?.data) { disk.lost = loadingNow() ? Uint8Array.from(b) : null; return disk.lost ? 6000 : 0; }
  if (!p || !NEEDS.includes(p.cmd)) return 0;
  disk.asked = true; return !disk.warm || loadingNow() ? 4000 : 0;
}
/** What the unit's answers say of it; the lost data, when it is ready for it. */
function fromDisk(p) {
  const a = answer(p); if (isHeader(p)) { disk.warm = true; return null; }
  if (a === WAIT) { if (!disk.asked) return null; disk.loading = Date.now(); disk.warm = disk.asked = false; return null; }
  if (a === 0 && disk.asked && !loadingNow()) { disk.asked = false; disk.warm = true; return null; }
  if (a === null || a === 0x17 || !loadingNow()) return null;
  const { lost } = disk; disk.loading = 0; disk.lost = null; disk.warm = true; return a ? null : lost;
}

// ------------------------------------------------------------------ writing: one parameter command for each setting
const stored = (d, p) => (p.raw ? p.raw(d) : p.get ? p.get(d) : p.signed && d[p.offset] > 127 ? d[p.offset] - 256 : d[p.offset]);
const one = (ctx, i, l, w, p, d) => param(chOf(ctx), i, l, w, p.cmd[0], p.cmd[1], stored(d, p));
/** Every setting of a list once, positions left out: each wavesample keeps its own. */
const each = (ctx, i, l, w, list, d) => list.filter((p, k) => p.cmd && !p.position && list.findIndex((q) => q.cmd?.[0] === p.cmd[0] && q.cmd?.[1] === p.cmd[1]) === k).map((p) => one(ctx, i, l, w, p, d));
const pair = (ctx, cmd, where, d) => [command(chOf(ctx), cmd, ...where), dataMessage(chOf(ctx), d)];
const waveBlock = (ctx, i, w, d, l = layerOf(i, w)) => pair(ctx, CMD.putWave, [i, l, w], d);
/** The wavesample read last. A block goes only over it and keeps its places: the unit takes places outside the sample without a check
 *  from a block, but refuses them as parameters, so changed ones follow that way. */
let held = null;
const PLACES = [0xe6, 0x10c], hold = (i, w, d) => { held = { i, w, d: Uint8Array.from(d) }; return d; };
const heldHere = () => held?.i === at.wave.i && held?.w === at.wave.w;
function overHeld(ctx, d) {
  if (!heldHere()) return null;
  const o = Uint8Array.from(d); o.set(held.d.subarray(...PLACES), PLACES[0]);
  const places = EDIT.filter((p) => p.position && p.get), end = places.find((p) => p.key === 'end').get(held.d);
  for (const p of places) if (p.key === 'loopFine' || p.get(d) <= end) p.set(o, p.get(d)); // up to its end the sample is there
  const l = layerOf(at.wave.i, at.wave.w), after = places.filter((p) => p.cmd && p.get(d) !== p.get(o)), rest = after.map((p) => one(ctx, at.wave.i, l, at.wave.w, p, d));
  if (after.some((p) => p.key === 'loopEnd')) P.cutFine(d); // as the unit does with it
  return [...saveFirst(ctx, at.wave.i), ...waveBlock(ctx, at.wave.i, at.wave.w, o), ...opened(ctx, at.wave.i, l, rest)];
}
const layerBlock = (ctx, i, l, d) => pair(ctx, CMD.putLayer, [i, l, 0], d);
/** A layer to the unit: a table that the instrument lacks becomes STANDARD (see P.tables). What the layer plays then is read again. */
function layerMsgs(ctx, i, l, d) {
  const o = Uint8Array.from(d); if (o[0x22] > 1 && !P.tables.get(i)?.includes(o[0x22] - 2)) o[0x22] = 0;
  if (plays.get(`${i}:${l}`) !== o[0x22]) plays.delete(`${i}:${l}`);
  return [...saveFirst(ctx, i), ...layerBlock(ctx, i, l, o)];
}
/** A pitch table, through a layer that plays it: exactly its 200 bytes, as the unit writes whatever comes over what follows it in memory. */
const tableMsgs = (ctx, i, t, d) => { const [l] = playersOf(i, t); return l === undefined ? null : pair(ctx, CMD.putTable, [i, l, 0], d.slice(0, P.TABLE_SIZE)); };
const effectBlock = (ctx, d) => { const x = X.packed(d), n = x.length / 2; return pair(ctx, CMD.putEffect, [0, 0, 0, n >> 12, n & 0xfff], x); };
/** A patch's layers: the parameter command reaches the patch that the select mode names, so the mode goes there and back. By controller:
 *  where the unit doesn't follow it, the 00 patch takes them, so its own follow. */
const bitsMsg = (ctx, i, k, d) => param(chOf(ctx), i, 0, 1, PAGE.instrument, 0, d[0x22 + 2 * k]);
const patchMsgs = (ctx, i, k, d) => (!MODE ? [...(k ? [choosePatch(ctx, k), bitsMsg(ctx, i, k, d)] : []), choosePatch(ctx, 0), bitsMsg(ctx, i, 0, d)] : [param(chOf(ctx), i, 0, 1, MODE.cmd[0], MODE.cmd[1], k + 1), param(chOf(ctx), i, 0, 1, PAGE.instrument, 0, d[0x22 + 2 * k]), one(ctx, i, 0, 1, MODE, d)]);
/** Octave and semitone share one place on the unit, each keeping the other's part: semitone 0 first, then both. */
const XPOS = ['octave', 'semi'], xposMsg = (ctx, i, key, v) => { const p = INST.find((q) => q.key === key); return param(chOf(ctx), i, 0, 1, p.cmd[0], p.cmd[1], v); };
const instrumentMsgs = (ctx, i, d) => [...(INST.some((p) => p.key === 'semi') ? [xposMsg(ctx, i, 'semi', 0)] : []), ...each(ctx, i, 0, 1, INST, d), ...P.PATCHES.flatMap((_, k) => patchMsgs(ctx, i, k, d))];
const systemMsgs = (ctx, d) => SYSTEM.filter((p) => !p.readOnly && !p.dynamic?.(d).hidden).map((p) => one(ctx, 0, 0, 1, p, d));

// ------------------------------------------------------------------ the pages
const groups = (list) => [...new Set(list.map((p) => p.group))].map((group) => ({ group }));
const chars = charRange(32, 95), HELP = 'Up to 12 capital letters, digits and signs, as the display shows';
const nameField = (send) => ({ length: P.NAME_LENGTH, get: P.getName, set: P.setName, chars, help: HELP, send });
const instBanks = Array.from({ length: P.INSTRUMENTS }, (_, i) => [i, `Instrument ${i + 1}`]);
const pickBlock = (msgs, cmd) => { for (let k = 0; k + 1 < msgs.length; k++) if (parse(msgs[k])?.cmd === cmd) { const x = parse(msgs[k + 1])?.data; if (x && (!SIZE[cmd] || x.length >= SIZE[cmd])) return SIZE[cmd] ? x.slice(0, SIZE[cmd]) : x; } return null; };
const whereWave = (i, w) => `instrument ${i + 1}, wavesample ${w}`, whereLayer = (i, l) => `instrument ${i + 1}, layer ${l + 1}`;
/** What an instrument has; its layer that wavesamples are reached through. */
async function contents(api, i) { const d = await block(api, CMD.getInstrument, i); return d ? { d, layers: P.layersOf(d), waves: P.wavesOf(d) } : null; }
const waveMsgs = (ctx, i, w, d) => opened(ctx, i, layerOf(i, w), each(ctx, i, layerOf(i, w), w, EDIT, d));
async function waveOf(api, i, w, all) { await findOwner(api, i, w, all.layers); return block(api, CMD.getWave, i, layerOf(i, w), w); }

const wave = {
  key: 'wave', page: 'Wavesample', icon: '≋', label: 'Wavesample', size: P.WAVE_SIZE, init: () => initWave(),
  params: EDIT, cols: 4, layout: groups(EDIT),
  sections: [{ key: 'wave', label: 'Wave' }, { key: 'pitch', label: 'Pitch' }, { key: 'filter', label: 'Filter' }, { key: 'amp', label: 'Amp' }, { key: 'lfo', label: 'LFO' }, ...[1, 2, 3].map((e) => ({ key: `env${e}`, label: `Env ${e}` }))],
  groupInfo: { Playback: { note: 'Places in this wavesample\'s own sample. They stay as they are when settings go to another wavesample.' }, ...Object.fromEntries([1, 2, 3].map((e) => [P.envGroup(e), { wide: true, envelope: false, note: ['Env 1: pitch.', 'Env 2: filters.', 'Env 3: volume.'][e - 1] }])) },
  name: P.getName, setName: P.setName, nameField: nameField((d, ctx) => overHeld(ctx, d)),
  warning: () => (heldHere() ? null : 'Get from device first to change the name or the loop end fraction.'),
  sendParam: (p, _v, d, ctx) => { const { i, w } = at.wave, l = layerOf(i, w); return p.whole || (!heard(i, l) && heldHere()) ? overHeld(ctx, d) : opened(ctx, i, l, [one(ctx, i, l, w, p, d)]); },
  note: 'Changes are heard from the next note. The samples themselves stay in the unit.',
  target: { label: 'Edits', options: (ctx) => Array.from({ length: P.WAVES }, (_, k) => k + 1).filter((w) => w === at.wave.w || P.waveName(ctx, at.wave.i, w)).map((w) => [w, `Instrument ${at.wave.i + 1}: ${w} ${P.waveName(ctx, at.wave.i, w)}`.trim()]), value: () => at.wave.w, set: (v) => { at.wave.w = Number(v); } },
  async fetch(api) {
    const all = await contents(api, at.wave.i); if (!all?.waves.length) throw none(`Instrument ${at.wave.i + 1}`);
    if (!all.waves.includes(at.wave.w)) at.wave.w = all.waves[0];
    const d = await waveOf(api, at.wave.i, at.wave.w, all); if (!d) throw none(whereWave(at.wave.i, at.wave.w));
    api.g.setSlotName?.('wave', at.wave.i, at.wave.w - 1, P.getName(d));
    return hold(at.wave.i, at.wave.w, d);
  },
  sendAll: { label: 'Send', title: 'Send every setting to the wavesample selected; its own sample and loop places stay', question: (_d, ctx) => `Replace the settings of ${whereWave(at.wave.i, at.wave.w)} ${P.waveName(ctx, at.wave.i, at.wave.w)}?`.replace(' ?', '?'), build: (d, ctx) => waveMsgs(ctx, at.wave.i, at.wave.w, d) },
  actions: [{ label: 'Init', title: 'Plain settings: the sample as it is', run: (api) => { const o = initWave(P.getName(api.data)); o.set(api.data.subarray(0xe4, 0x106), 0xe4); o[0xa0] = api.data[0xa0]; o[0xac] = api.data[0xac]; api.setData(o); } }],
  slots: {
    label: 'Wavesamples', banks: instBanks, count: P.WAVES, slotLabel: (_b, i) => String(i + 1), name: P.getName, namesOnOpen: false,
    async scanBank(api, b, onName, stop) {
      const all = await contents(api, b);
      for (let w = 1; w <= P.WAVES && !stop?.(); w++) { const d = all?.waves.includes(w) ? await waveOf(api, b, w, all) : null; onName(w - 1, d ? P.getName(d) || '(no name)' : ''); }
    },
    async fetch(api, b, i) { const all = await contents(api, b), d = all?.waves.includes(i + 1) ? await waveOf(api, b, i + 1, all) : null; if (!d) throw none(whereWave(b, i + 1)); at.wave = { i: b, w: i + 1 }; return hold(b, i + 1, d); },
    writable: () => true, store: (b, i, ctx, d) => waveMsgs(ctx, b, i + 1, d),
    async stored(api, b, i, d) { const all = await contents(api, b), u = all?.waves.includes(i + 1) ? await waveOf(api, b, i + 1, all) : null; if (!u) return false; return EDIT.every((p) => !p.cmd || p.position || stored(u, p) === stored(d, p)); },
    storeQuestion: (b, i, ctx) => `Replace the settings of ${whereWave(b, i + 1)} ${P.waveName(ctx, b, i + 1)}? Its sample, loop and name stay. An empty place takes nothing.`,
    note: 'Storing replaces settings only: samples, their loops and names stay.',
  },
  toSyx: (d, ctx) => waveBlock(ctx, at.wave.i, at.wave.w, d), fromSyx: (msgs) => pickBlock(msgs, CMD.putWave), toCommon: TR.waveToCommon, fromCommon: TR.waveFromCommon,
};
const layer = {
  key: 'layer', page: 'Layer', icon: '☷', label: 'Layer', size: P.LAYER_SIZE, init: () => initLayer(),
  params: LAYER, cols: 4, layout: groups(LAYER), namesFrom: ['wave', 'table'],
  sections: [{ key: 'layer', label: 'Layer' }, { key: 'keys', label: 'Keys' }],
  groupInfo: { Keys: { wide: true, note: 'Each zone plays one wavesample from the key after the zone before it, A0 to C8.' } },
  name: P.getName, setName: P.setName, nameField: nameField((d, ctx) => layerMsgs(ctx, at.layer.i, at.layer.l, d)),
  sendParam: (p, _v, d, ctx) => (p.whole || (p.key === 'delay' && p.get(d) > 4095) || !heard(at.layer.i, at.layer.l) ? layerMsgs(ctx, at.layer.i, at.layer.l, d) : one(ctx, at.layer.i, at.layer.l, 1, p, d)),
  note: 'Changes are heard from the next note.',
  target: { label: 'Edits', options: () => Array.from({ length: P.LAYERS }, (_, l) => [l, `Instrument ${at.layer.i + 1}, layer ${l + 1}`]), value: () => at.layer.l, set: (v) => { at.layer.l = Number(v); } },
  async fetch(api) { const all = await contents(api, at.layer.i); if (!all?.layers.length) throw none(`Instrument ${at.layer.i + 1}`); if (!all.layers.includes(at.layer.l)) at.layer.l = all.layers[0]; return (await block(api, CMD.getLayer, at.layer.i, at.layer.l)) ?? initLayer(); },
  sendAll: { label: 'Send', title: 'Send the whole layer', question: () => `Replace ${whereLayer(at.layer.i, at.layer.l)}?`, build: (d, ctx) => layerMsgs(ctx, at.layer.i, at.layer.l, d) },
  actions: [
    { label: 'Init', title: 'Wavesample 1 on every key', run: (api) => api.setData(initLayer()) },
    { label: 'Split zone…', title: 'Give part of a zone to another wavesample', run: async (api) => {
      const l = P.zones(api.data), f = await api.form('Split zone', [{ key: 'z', label: 'Zone', type: 'select', value: 0, options: l.map(([a, b, w], i) => ({ value: i, label: `${i + 1}: ${P.keyName(P.FIRST_KEY + a)}-${P.keyName(P.FIRST_KEY + b)}, wavesample ${w}` })) }, { key: 'k', label: 'From key', type: 'select', value: 39, options: Array.from({ length: P.KEYS }, (_, k) => ({ value: k, label: P.keyName(P.FIRST_KEY + k) })) }, { key: 'w', label: 'Wavesample', type: 'select', value: 1, options: Array.from({ length: P.WAVES }, (_, w) => ({ value: w + 1, label: `${w + 1} ${P.waveName(api.g.ctx, at.layer.i, w + 1)}`.trim() })) }], 'Split', 'The keys from there to the end of the zone play the other wavesample.');
      if (!f) return;
      const [a, b] = l[Number(f.z)], k = Math.max(a, Math.min(b, Number(f.k))), d = Uint8Array.from(api.data);
      for (let n = k; n <= b; n++) d[P.MAP + 2 * n] = Number(f.w);
      api.setData(d); api.toast('Split. Press Send to put it into the unit.', 'good', 3000);
    } },
  ],
  slots: {
    label: 'Layers', banks: instBanks, count: P.LAYERS, slotLabel: (_b, i) => `Layer ${i + 1}`, name: P.getName, namesOnOpen: false,
    async scanBank(api, b, onName, stop) { const all = await contents(api, b); for (let l = 0; l < P.LAYERS && !stop?.(); l++) { const d = all?.layers.includes(l) ? await block(api, CMD.getLayer, b, l) : null; onName(l, d ? P.getName(d) || '(no name)' : ''); } },
    async fetch(api, b, i) { await contents(api, b); const d = await block(api, CMD.getLayer, b, i); if (!d) throw none(whereLayer(b, i)); at.layer = { i: b, l: i }; return d; },
    writable: () => true, store: (b, i, ctx, d) => layerMsgs(ctx, b, i, d), storeQuestion: (b, i) => `Replace ${whereLayer(b, i)}? Its keys then play the wavesamples of these numbers. An empty place takes nothing.`,
    note: 'Create layers on the unit: an empty place takes nothing.',
  },
  toSyx: (d, ctx) => layerBlock(ctx, at.layer.i, at.layer.l, d), fromSyx: (msgs) => pickBlock(msgs, CMD.putLayer), generator: false, toCommon: TR.layerToCommon, fromCommon: TR.layerFromCommon,
};
/** What the table's page needs: the tables of the instrument and the layers that play them. */
async function tableHome(api, i) { const all = await contents(api, i); for (const l of all?.layers ?? []) await block(api, CMD.getLayer, i, l); return all; }
const readTable = (api, i, t) => { const [l] = playersOf(i, t); return l === undefined ? null : block(api, CMD.getTable, i, l); };
const whereTable = (i, t) => `instrument ${i + 1}, pitch table ${t + 1}`, MAKE = `make one on the unit: ${U.makeTable}`;
const noTable = (i, t) => new Error(!P.tables.get(i)?.length ? `Instrument ${i + 1} has no pitch table: ${MAKE}.` : !P.tables.get(i).includes(t) ? `Instrument ${i + 1} has no pitch table ${t + 1}.` : `No layer plays pitch table ${t + 1}: select it on the Layer page (Pitch tbl), then read it.`);
/** How far each key of an octave is from its usual pitch. */
function drawTable(keys, d) {
  const off = keys.map((k) => ((P.pitchOf(d, k) - ((P.FIRST_KEY + k) << 9)) * 100) / 512), top = Math.max(10, ...off.map(Math.abs)), W = 24, H = 36, y = (v) => (H - (v / top) * H).toFixed(1);
  return s('svg', { viewBox: `0 0 ${W * keys.length + 60} ${2 * H + 14}`, width: W * keys.length + 60, height: 2 * H + 14, role: 'img', 'aria-label': 'Distance from the usual pitch in cents' },
    s('line', { x1: 0, x2: W * keys.length, y1: H, y2: H, stroke: 'currentColor', 'stroke-opacity': 0.4 }),
    ...off.map((v, n) => s('rect', { x: n * W + 4, width: W - 8, y: Math.min(H, +y(v)) - (v ? 0 : 0.5), height: Math.max(1, Math.abs(+y(v) - H)), fill: 'var(--accent)' }, s('title', {}, `${P.keyName(P.FIRST_KEY + keys[n])}: ${v < 0 ? '' : '+'}${v.toFixed(1)} cents`))),
    ...keys.map((k, n) => s('text', { x: n * W + W / 2, y: 2 * H + 11, 'text-anchor': 'middle', 'font-size': 10, fill: 'currentColor' }, P.keyName(P.FIRST_KEY + k).replace(' ', ''))),
    s('text', { x: W * keys.length + 4, y: 10, 'font-size': 10, fill: 'currentColor' }, `+${Math.round(top)} ct`), s('text', { x: W * keys.length + 4, y: 2 * H, 'font-size': 10, fill: 'currentColor' }, `-${Math.round(top)} ct`));
}
const keyChoices = Array.from({ length: P.KEYS }, (_, k) => ({ value: k, label: P.keyName(P.FIRST_KEY + k) }));
const table = {
  key: 'table', page: 'Pitch table', icon: '♯', label: 'Pitch table', size: P.TABLE_SIZE, mainlib: false, init: () => initTable(), params: TABLE, cols: 4,
  layout: P.TABLE_OCTAVES.map(({ group, keys }) => ({ group, rows: keys.map((k) => ({ label: P.keyName(P.FIRST_KEY + k).replace(' ', ''), keys: [`k${k}note`, `k${k}cents`] })) })),
  sections: P.TABLE_SECTIONS.map(([key, label]) => ({ key, label })),
  groupInfo: Object.fromEntries(P.TABLE_OCTAVES.map(({ group, keys }) => [group, { note: 'What each key plays. Bars: cents from its usual pitch.', draw: ({ data }) => drawTable(keys, data) }])),
  name: P.getName, setName: P.setName, nameField: { ...nameField(undefined), help: `${HELP}. "Send" writes it.` }, namesFrom: ['instrument'],
  warning: () => { const l = playersOf(at.table.i, at.table.t); return l.length ? null : 'Get from device first: a table is reached through a layer that plays it.'; },
  sendParam: (_p, _v, d, ctx) => tableMsgs(ctx, at.table.i, at.table.t, d),
  note: `Changes are heard from the next note, in every layer that plays the table. Select a layer's table on the Layer page; ${MAKE}.`,
  target: { label: 'Edits', options: (ctx) => instBanks.flatMap(([i, name]) => (P.tables.get(i) ?? []).concat(i === at.table.i && !P.tables.get(i)?.includes(at.table.t) ? [at.table.t] : []).map((t) => [i * P.TABLES + t, `${name}: table ${t + 1} ${P.tableName(ctx, i, t)}`.trim()])), value: () => at.table.i * P.TABLES + at.table.t, set: (v) => { at.table = { i: Math.floor(Number(v) / P.TABLES), t: Number(v) % P.TABLES }; } },
  async fetch(api) {
    const { i } = at.table; if (!await tableHome(api, i)) throw none(`Instrument ${i + 1}`);
    if (!P.tables.get(i).includes(at.table.t)) at.table.t = P.tables.get(i).find((t) => playersOf(i, t).length) ?? P.tables.get(i)[0] ?? 0;
    const d = await readTable(api, i, at.table.t); if (!d) throw noTable(i, at.table.t);
    api.g.setSlotName?.('table', i, at.table.t, P.getName(d)); return d;
  },
  sendAll: { label: 'Send', title: 'Send the whole table with its name', question: (_d, ctx) => `Replace ${whereTable(at.table.i, at.table.t)} ${P.tableName(ctx, at.table.i, at.table.t)}?`.replace(' ?', '?'), build: (d, ctx) => tableMsgs(ctx, at.table.i, at.table.t, d) },
  actions: [
    { label: 'Init', title: 'Every key at its usual pitch', run: (api) => api.setData(initTable(P.getName(api.data))) },
    { label: 'Even steps…', title: 'Fill keys with a constant distance', run: async (api) => {
      const f = await api.form('Even steps', [{ key: 'a', label: 'From key', type: 'select', value: 0, options: keyChoices }, { key: 'b', label: 'To key', type: 'select', value: P.KEYS - 1, options: keyChoices }, { key: 'c', label: 'Key that keeps its pitch', type: 'select', value: 39, options: keyChoices }, { key: 's', label: 'Cents from key to key', type: 'number', value: 100, min: -1200, max: 1200 }], 'Fill', '100: the usual semitones. 50: quarter tones.');
      if (f) { api.setData(evenSteps(api.data, Number(f.a), Number(f.b), Number(f.c), Number(f.s))); api.toast('Filled. Press Send to put it into the unit.', 'good', 3000); }
    } },
  ],
  slots: {
    label: 'Pitch tables', banks: instBanks, count: P.TABLES, slotLabel: (_b, i) => `Table ${i + 1}`, name: P.getName, namesOnOpen: false,
    async scanBank(api, b, onName, stop) { const all = await tableHome(api, b); for (let t = 0; t < P.TABLES && !stop?.(); t++) { const d = all ? await readTable(api, b, t) : null; onName(t, d ? P.getName(d) || '(no name)' : all && P.tables.get(b).includes(t) ? '(no layer plays it)' : ''); } },
    async fetch(api, b, i) { if (!await tableHome(api, b)) throw none(`Instrument ${b + 1}`); const d = await readTable(api, b, i); if (!d) throw noTable(b, i); at.table = { i: b, t: i }; return d; },
    writable: () => true, store: (b, i, ctx, d) => tableMsgs(ctx, b, i, d),
    async stored(api, b, i, d) { await tableHome(api, b); const u = await readTable(api, b, i); return !!u && u.every((v, k) => v === d[k]); },
    storeQuestion: (b, i, ctx) => (playersOf(b, i).length ? `Replace ${whereTable(b, i)} ${P.tableName(ctx, b, i)}?`.replace(' ?', '?') : `${noTable(b, i).message} Read names first. Store now does nothing.`),
    note: 'Read names first. Only tables that a layer plays can be read and stored.',
  },
  toSyx: (d, ctx) => pair(ctx, CMD.putTable, [at.table.i, playersOf(at.table.i, at.table.t)[0] ?? 0, 0], d.slice(0, P.TABLE_SIZE)), fromSyx: (msgs) => pickBlock(msgs, CMD.putTable), generator: false,
};
/** U.openTable (the EPS and EPS-16 PLUS): messages reach only the table opened last on the unit's own page, whatever layer they name. Where the
 *  instrument lacks a table of that number, the unit gives the head of the instrument instead, and would write over it. So a table is sent
 *  only after a look that it is still the one read here. */
let heldTable = null;
const alike = (a, b, n = P.TABLE_SIZE) => !!a && !!b && a.subarray(0, n).every((v, k) => v === b[k]);
async function openedTable(api, i) {
  const all = await contents(api, i); if (!all) throw none(`Instrument ${i + 1}`);
  const d = P.tables.get(i).length ? await block(api, CMD.getTable, i, all.layers[0] ?? 0) : null;
  if (!d || alike(d, all.d)) throw new Error(P.tables.get(i).length ? `Open the pitch table of instrument ${i + 1} on the unit first: ${U.makeTable}.` : `Instrument ${i + 1} has no pitch table: ${MAKE}.`);
  return d;
}
async function sendOpened(api) {
  const { i } = at.table, d = api.data.slice(0, P.TABLE_SIZE), now = heldTable?.i === i ? await openedTable(api, i) : null;
  if (!now || !alike(now, heldTable.d)) throw new Error('Get the table from the unit first: it is not the one open on the unit now.');
  api.send(pair(api.g.ctx, CMD.putTable, [i, 0, 0], d)); heldTable = { i, d }; api.toast('Pitch table sent.', 'good', 2500);
}
if (U.openTable) {
  for (const k of ['slots', 'sendAll', 'sendParam', 'warning', 'namesFrom']) delete table[k];
  Object.assign(table, {
    notLive: true, note: `The table opened last on the unit: ${U.makeTable}. Changes go with Send.`,
    target: { label: 'Table of', options: (ctx) => instBanks.map(([i, t]) => [i, `${t} ${ctx?.names?.instrument?.get?.(`0:${i}`) ?? ''}`.trim()]), value: () => at.table.i, set: (v) => { at.table = { i: Number(v), t: 0 }; } },
    async fetch(api) { const { i } = at.table, d = await openedTable(api, i); heldTable = { i, d: d.slice() }; return d; },
    actions: [{ label: 'Send', title: 'Send the whole table with its name to the one open on the unit', needs: 'reply', run: sendOpened }, ...table.actions],
    toSyx: (d, ctx) => pair(ctx, CMD.putTable, [at.table.i, 0, 0], d.slice(0, P.TABLE_SIZE)),
  });
}
/** Keys a to b, `cents` apart, key c at its usual pitch; what falls outside the unit's range stays at its end. */
function evenSteps(d, a, b, c, cents) {
  const o = Uint8Array.from(d); for (let k = Math.min(a, b); k <= Math.max(a, b); k++) P.setPitch(o, k, Math.max(P.PITCH_RANGE[0] << 9, Math.min((P.PITCH_RANGE[1] << 9) | 0x1fc, ((P.FIRST_KEY + c) << 9) + 4 * Math.round(((k - c) * cents * 128) / 100)))); return o;
}
const instrument = {
  key: 'instrument', page: 'Instrument', icon: '◆', label: 'Instrument', size: P.INSTRUMENT_SIZE, init: () => initInstrument(),
  params: INST, cols: 4, layout: groups(INST), sections: [{ key: 'instrument', label: 'Instrument' }, { key: 'patches', label: 'Patches' }],
  groupInfo: { ...Object.fromEntries(P.PATCHES.map((p, i) => [`${p} patch`, { note: ['Neither patch select button', 'The left button', 'The right button', 'Both buttons'][i] }])), 'Keydown layers': { note: 'Layers that start with a key' }, 'Keyup layers': { note: 'Layers that start when a key is let go' } },
  name: P.getName, setName: P.setName, nameField: { ...nameField(undefined), help: `${HELP}. "Write name" sends it.` },
  sendParam: (p, v, d, ctx) => { patches.get(at.instrument)?.set(d.subarray(0x22, 0x30), 0x22); return XPOS.includes(p.key) ? xposMsg(ctx, at.instrument, p.key, v) : p.fresh ? patchMsgs(ctx, at.instrument, (p.offset - 0x22) / 2, d) : one(ctx, at.instrument, 0, 1, p, d); },
  note: `Changes are heard at once.${U.patchNote ? ` ${U.patchNote}` : ''}`,
  target: { label: 'Edits', options: (ctx) => instBanks.map(([i, t]) => [i, `${t} ${ctx?.names?.instrument?.get?.(`0:${i}`) ?? ''}`.trim()]), value: () => at.instrument, set: (v) => { at.instrument = Number(v); } },
  async fetch(api) { const d = await block(api, CMD.getInstrument, at.instrument); if (!d) throw none(`Instrument ${at.instrument + 1}`); return d; },
  sendAll: { label: 'Send', title: 'Send every setting but the name', question: () => `Replace the settings of instrument ${at.instrument + 1}? Its layers and samples stay.`, build: (d, ctx) => instrumentMsgs(ctx, at.instrument, d) },
  actions: [{ label: 'Write name', title: 'Read the instrument, change its name, send it back', needs: 'reply', run: async (api) => {
    // the block also says where the layers are: only one read this moment goes back
    const i = at.instrument, d = await block(api, CMD.getInstrument, i); if (!d) throw none(`Instrument ${i + 1}`);
    api.send(pair(api.g.ctx, CMD.putInstrument, [i], P.setName(d, P.getName(api.data)))); api.toast('Name written.', 'good', 2500);
  } }],
  slots: {
    label: 'Instruments', banks: [[0, 'Instrument-track buttons']], count: P.INSTRUMENTS, slotLabel: (_b, i) => String(i + 1), name: P.getName,
    async scanBank(api, _b, onName, stop) { for (let i = 0; i < P.INSTRUMENTS && !stop?.(); i++) { const d = await block(api, CMD.getInstrument, i); onName(i, d ? P.getName(d) || '(no name)' : ''); } },
    async fetch(api, _b, i) { const d = await block(api, CMD.getInstrument, i); if (!d) throw none(`Instrument ${i + 1}`); at.instrument = i; return d; },
    writable: () => true, store: (_b, i, ctx, d) => instrumentMsgs(ctx, i, d), storeQuestion: (_b, i) => `Replace the settings of instrument ${i + 1}? Its layers, samples and name stay.`,
    note: 'Load, save and delete instruments on the unit: SysEx cannot.',
  },
  toSyx: (d, ctx) => instrumentMsgs(ctx, at.instrument, d), fromSyx: (msgs) => pickBlock(msgs, CMD.putInstrument) ?? fromParams(msgs, INST, initInstrument(), true), generator: false, toCommon: TR.instrumentToCommon, fromCommon: TR.instrumentFromCommon,
};
/** Settings from parameter messages (our own, or the unit's answers); null when there are none. */
function fromParams(msgs, list, d, patches = false) {
  let hit = false, mode = 0, last = null, by = 0;
  for (const m of msgs) {
    if (!MODE && m[0] >> 4 === 0xb && m[1] === PATCH_CC) by = Math.max(0, PATCH_VALUES.indexOf(m[2]));
    const p = parse(m); if (p?.cmd !== CMD.param || p.words.length < 6) continue;
    const n = p.words[3], page = n >> 8, num = n & 255, raw = p.words[4] * 4096 + p.words[5];
    if (patches && page === PAGE.instrument && num === 0) { if (!MODE) { d[0x22 + 2 * by] = raw; hit = true; } else if (mode) { d[0x22 + 2 * (mode - 1)] = raw; mode = 0; hit = true; } continue; }
    const q = list.find((x) => x.cmd?.[0] === page && x.cmd[1] === num); if (!q) continue;
    const v = q.listed ? (raw >= 0x8000 ? raw >> 15 : raw) : raw;
    if (patches && MODE && q === MODE) { mode = v; last = v; }
    if (q.raw) d[q.offset] = v; else if (q.set && q.cmd) q.set(d, v & 0x8000 ? v - 0x10000 : v); else d[q.offset] = v;
    hit = true;
  }
  if (last !== null) d[MODE.offset] = last;
  return hit ? d : null;
}
const initEffect = () => new Uint8Array(X.EFFECT_MAX);
const known = (d) => X.isEffect(d);
const effect = !X ? null : {
  key: 'effect', page: 'Effect', icon: '✧', label: 'Bank effect', size: X.EFFECT_MAX, init: initEffect, params: EFFECT, cols: 4, layout: [{ group: 'Effect' }],
  groupInfo: { Effect: { wide: true, note: 'SRC moves the parameter named by DST between MIN and MAX. The variations hold values of their own.' } },
  name: (d) => (known(d) ? X.effectName(d) : ''),
  note: 'The effect of the bank, with its four variations. To edit another one, copy it to the bank on the unit, then Get from device.',
  notLive: false, sendParam: (_p, _v, d, ctx) => (known(d) ? effectBlock(ctx, d) : null),
  async fetch(api) { const d = await block(api, CMD.getEffect); if (!d) throw none('The bank effect'); const o = X.held8(d); if (!known(o)) throw new Error('The unit sent an effect of an unknown form.'); return o; },
  sendAll: { label: 'Send', title: 'Send it to the bank effect; the unit plays it', question: (d) => (known(d) ? `Replace the bank effect with ${X.effectName(d)}?` : null), build: (d, ctx) => (known(d) ? effectBlock(ctx, d) : null) },
  toSyx: (d, ctx) => (known(d) ? effectBlock(ctx, d) : []), fromSyx: (msgs) => { const a = pickBlock(msgs, CMD.effect), b = a ? null : pickBlock(msgs, CMD.putEffect), d = a ? X.held8(a) : b ? X.unpacked(b) : null; return d && known(d) ? d : null; },
  generator: false, toCommon: TR.effectToCommon, fromCommon: TR.effectFromCommon,
};
/** U.effects (the EPS-16 PLUS): the unit takes an effect and never sends one. The effects come from the user's own ROM image. */
if (U.effects) {
  const { list } = U.effects, rom = (d) => (known(d) ? list().findIndex((x) => X.effectName(x) === X.effectName(d)) : -1), first = () => list()[0]?.slice() ?? initEffect();
  const which = {
    key: 'which', label: 'Effect', group: 'Effect', offset: 0, whole: true, min: -1, max: 12, options: [[-1, 'Choose']], get: rom, set: (d, v) => { const x = list()[v]; if (x) d.set(x); },
    dynamic: (d) => ({ hidden: !list().length && !known(d), options: [...(rom(d) < 0 ? [[-1, X.effectName(d) || 'Choose']] : []), ...list().map((x, i) => [i, `ROM-${String(i + 1).padStart(2, '0')} ${X.effectName(x)}`])] }),
  };
  /** On its effect pages the unit reads the old record while a new one comes in, and can stop (ERROR 049). Reading an instrument that is
   *  there takes it to that instrument's page first; without any instrument it stays, so nothing goes out then. */
  const send = async (api) => {
    const d = api.data; if (!known(d)) throw new Error('Select an effect first.');
    if (!await api.confirm('Send', `Replace the bank effect of the ${NAME} with ${X.effectName(d)}? The unit changes to FX=BANK and plays it. The old bank effect is lost if it is not on a disk.`, 'Send')) return;
    let there = false; for (let i = 0; i < P.INSTRUMENTS && !there; i++) there = !!await block(api, CMD.getInstrument, i);
    if (!there) throw new Error(`Load an instrument on the ${NAME} first: without one an effect can stop it.`);
    await new Promise((r) => setTimeout(r, 500)); api.send(effectBlock(api.g.ctx, d)); api.toast('Effect sent.', 'good', 2500);
  };
  delete effect.fetch; delete effect.sendParam; delete effect.sendAll;
  Object.assign(effect, {
    label: 'Effect', init: first, params: [which, ...EFFECT], notLive: true,
    groupInfo: { Effect: { wide: true, note: 'The variations hold values of their own.' } },
    note: `The ${NAME} takes an effect but never sends one: this page cannot show what plays there now. Changes go with Send.`,
    warning: () => (list().length ? null : `Load the effects from your ${NAME}'s ROM image first.`),
    actions: [{ label: 'Send', title: 'Send it as the bank effect; the unit plays it', needs: 'reply', run: send },
      { label: 'ROM values', title: 'Every setting as the ROM has it', run: (api) => { const x = list()[rom(api.data)]; if (x) api.setData(x.slice()); else api.toast('No such effect in the ROM.', 'warn', 2500); } }],
  });
}
const collect = async (api, list, size) => { const d = new Uint8Array(size); for (const p of list) { const v = await value(api, 0, p); if (v === null && p.dynamic) continue; if (v === null) throw new Error(`The ${NAME} did not answer for ${p.label}.`); d[p.offset] = v; } return d; };
/** The unit takes a track's settings for the instrument chosen last. A question about an instrument's setting chooses it, if it is there. */
const TRACK_SIZE = P.INSTRUMENTS * P.TRACK, choose = (ctx, i) => askParam(chOf(ctx), i, 0, 1, ...ASK.cmd);
let present = null; // the instruments found at the last fetch: a message for one that is missing would change another track
const TPAN = TRACKS[1].options ? 0 : 128, CHANNELS = TRACKS.some((p) => p.key === 't1channel'); // the wavesample's own pan; a channel for each track
const initTracks = () => Uint8Array.from({ length: TRACK_SIZE }, (_, k) => [127, TPAN, 0, 0, CHANNELS ? Math.floor(k / P.TRACK) : 0, 1][k % P.TRACK]);
const trackHere = (d, t) => !!d[t * P.TRACK + 5] && (!present || present.has(t));
const trackMsgs = (ctx, d) => instBanks.flatMap(([t]) => (trackHere(d, t) ? [choose(ctx, t), ...TRACKS.filter((p) => p.track === t).map((p) => one(ctx, t, 0, 1, p, d))] : []));
const tracks = {
  key: 'tracks', page: 'Tracks', icon: '☰', label: 'Tracks', size: TRACK_SIZE, init: initTracks, params: TRACKS, cols: 4, layout: groups(TRACKS), namesFrom: ['instrument'],
  sections: Array.from({ length: P.INSTRUMENTS }, (_, t) => ({ key: `track${t + 1}`, label: `Track ${t + 1}` })),
  name: () => 'Track mix', note: 'The mix of the sequence selected now, a track for each instrument that is loaded. Changes are heard at once; the unit goes to the instrument.' + (U.tracksNote ? ` ${U.tracksNote}` : ''),
  async fetch(api) {
    const d = initTracks(), found = new Set();
    for (const [t] of instBanks) {
      if (!await block(api, CMD.getInstrument, t)) { d[t * P.TRACK + 5] = 0; continue; }
      found.add(t); await value(api, t, ASK); for (const p of TRACKS.filter((q) => q.track === t)) d[p.offset] = (await value(api, t, p)) ?? d[p.offset];
    }
    present = found; return d;
  },
  sendParam: (p, _v, d, ctx) => (trackHere(d, p.track) ? [choose(ctx, p.track), one(ctx, p.track, 0, 1, p, d)] : null),
  sendAll: { memory: true, label: 'Send', title: 'Send the tracks of all instruments that are loaded', build: (d, ctx) => { const m = trackMsgs(ctx, d); return m.length ? m : null; } }, actions: [{ label: 'Init', title: CHANNELS ? 'Full mix, each track on its own channel' : 'Full mix, each wavesample at its own pan', run: (api) => { const o = initTracks(); for (let t = 0; t < P.INSTRUMENTS; t++) o[t * P.TRACK + 5] = api.data[t * P.TRACK + 5]; api.setData(o); } }],
  ...(!CHANNELS ? {} : { multi: {
    page: 'MIDI channels', label: 'Tracks', count: P.INSTRUMENTS, section: (i) => `track${i + 1}`, partLabel: (i) => `Track ${i + 1}`,
    columns: [{ label: 'MIDI channel', params: ['Multi-in MIDI chan'], role: 'channel' }, { label: 'Mix', params: ['Mix'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Out', params: ['Out'] }], note: 'The channels count when MIDI in mode is MULTI (System page). Only tracks of loaded instruments.',
  } }),
  toSyx: (d, ctx) => TRACKS.filter((p) => d[p.track * P.TRACK + 5]).map((p) => one(ctx, p.track, 0, 1, p, d)), fromSyx: (msgs) => fromTracks(msgs), generator: false, toCommon: TR.tracksToCommon, fromCommon: TR.tracksFromCommon,
};
function fromTracks(msgs) {
  const d = initTracks(); let hit = false; for (let t = 0; t < P.INSTRUMENTS; t++) d[t * P.TRACK + 5] = 0;
  for (const m of msgs) { const p = parse(m); if (p?.cmd !== CMD.param || p.words.length < 6 || p.words[3] >> 8 !== PAGE.track) continue; const q = TRACKS.find((x) => x.track === p.words[0] && x.cmd[1] === (p.words[3] & 255)); if (!q) continue; const v = p.words[4] * 4096 + p.words[5]; d[q.offset] = q.listed && v >= 0x8000 ? v >> 15 : v; d[q.track * P.TRACK + 5] = 1; hit = true; }
  return hit ? d : null;
}
const initSystem = () => { const d = new Uint8Array(SYSTEM_SIZE); for (const [k, v] of Object.entries({ bend: 2, touch: 5, sysex: 1, progChange: 1, tempo: 120, seqLoop: 1, clickNotes: 2, clickVolume: 100, ...U.system })) { const p = SYSTEM.find((q) => q.key === k); if (p) d[p.offset] = v; } return d; };
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System and sequencer', size: SYSTEM_SIZE, init: initSystem, autoLoad: false, params: SYSTEM, cols: 4, layout: groups(SYSTEM),
  sections: [{ key: 'system', label: 'System' }, { key: 'midi', label: 'MIDI' }, { key: 'seq', label: 'Sequencer' }], name: () => '', note: 'Changes work at once. Save them to disk on the unit to keep them.',
  fetch: (api) => collect(api, SYSTEM, SYSTEM_SIZE), sendParam: (p, _v, d, ctx) => (p.readOnly ? null : one(ctx, 0, 0, 1, p, d)), sendAll: { label: 'Send', title: 'Send every setting', build: (d, ctx) => systemMsgs(ctx, d) },
  toSyx: (d, ctx) => systemMsgs(ctx, d), fromSyx: (msgs) => fromParams(msgs, SYSTEM, initSystem()), generator: false,
};

// ------------------------------------------------------------------ the complete dump: only what each instrument says it has
const has = new Map(); // instrument -> its contents, from the dump's own first step
const nothing = [Uint8Array.of(0xfe)];
const blockStep = (label, entry, group, cmd, where, there, seconds) => ({
  label, entry, group, seconds, silentOk: true, expect: 2,
  bytes: (ctx) => (there() ? command(chOf(ctx), cmd, ...where()) : nothing), get timeout() { return !there() ? 1 : U.loads ? 20000 : 4000; },
  accept: (raw) => { const p = parse(raw); if (cmd === CMD.getInstrument && p?.data?.length >= P.INSTRUMENT_SIZE) notePatches(where()[0], p.data) && has.set(where()[0], { layers: P.layersOf(p.data), waves: P.wavesOf(p.data) }); if (cmd === CMD.getLayer && p?.data?.length >= P.LAYER_SIZE) notePlays(...where(), p.data); return p?.cmd === PUT[cmd] || !!p?.data; },
  end: (raw) => !!refusedBy(parse(raw)),
});
/** The table open on the unit, where it is one of this instrument; the head of the instrument itself ends the step. */
const openStep = (name, i) => { const s = blockStep(`${name}, pitch table open`, name, name, CMD.getTable, () => [i, 0], () => has.has(i) && !!P.tables.get(i)?.length, 0.15), over = s.end; return Object.assign(s, { end: (raw) => { const d = parse(raw)?.data; return over(raw) || (!!d && alike(d, patches.get(i), 0x30)); } }); };
/** Which wavesamples belong to a layer: asked of each, where there is more than one layer. */
const ownStep = (name, i, l) => {
  const ask = () => { const h = has.get(i); return h?.layers.includes(l) && h.layers.length > 1 ? h.waves : []; };
  return { label: `${name}: whose wavesamples ${l + 1}`, entry: name, group: name, seconds: 0.1, silentOk: true, get expect() { return Math.max(1, ask().length); }, get quiet() { return 300 + 42 * ask().length; }, bytes: (ctx) => (ask().length ? ask().map((w) => askParam(chOf(ctx), i, l, w, OWN >> 8, OWN & 255)) : nothing), get timeout() { return ask().length ? 300 + 42 * ask().length : 1; }, accept: (raw) => { noteOwner(raw); return parse(raw)?.cmd === CMD.param; } };
};
const trackStep = (name, i) => {
  const mine = TRACKS.filter((p) => p.track === i), all = [ASK, ...mine], here = () => has.has(i);
  return { label: `${name}: track`, entry: 'System and tracks', group: name, seconds: 0.3, silentOk: true, expect: all.length, get timeout() { return here() ? 1500 : 1; }, bytes: (ctx) => (here() ? all.map((p) => askParam(chOf(ctx), i, 0, 1, ...p.cmd)) : nothing), accept: (raw) => parse(raw)?.cmd === CMD.param };
};
const paramStep = (label, group, list) => ({ label, entry: label, group, seconds: list.length * 0.05, timeout: 3000, expect: list.length, bytes: (ctx) => list.map((p) => askParam(chOf(ctx), 0, 0, 1, ...p.cmd)), accept: (raw) => { const p = parse(raw); return p?.cmd === CMD.param || !!refusedBy(p); } });
const fullDump = [
  paramStep('System and sequencer', 'System and tracks', SYSTEM), ...(READS ? [blockStep('Bank effect', 'Bank effect', 'Bank effect', CMD.getEffect, () => [], () => true, 1.5)] : []),
  ...instBanks.flatMap(([i, name]) => [
    blockStep(name, name, name, CMD.getInstrument, () => [i], () => { has.delete(i); for (let l = 0; l < P.LAYERS; l++) plays.delete(`${i}:${l}`); return true; }, 0.6),
    ...Array.from({ length: P.LAYERS }, (_, l) => blockStep(`${name}, layer ${l + 1}`, name, name, CMD.getLayer, () => [i, l], () => !!has.get(i)?.layers.includes(l), 0.1)),
    ...(U.openTable ? [openStep(name, i)] : Array.from({ length: P.TABLES }, (_, t) => blockStep(`${name}, pitch table ${t + 1}`, name, name, CMD.getTable, () => [i, playersOf(i, t)[0]], () => has.has(i) && playersOf(i, t).length > 0, 0.15))),
    trackStep(name, i),
    ...Array.from({ length: P.LAYERS }, (_, l) => ownStep(name, i, l)),
    ...Array.from({ length: P.WAVES }, (_, k) => blockStep(`${name}, wavesample ${k + 1}`, name, name, CMD.getWave, () => [i, owner.get(ownKey(i, k + 1)) ?? has.get(i)?.layers[0] ?? 0, k + 1], () => !!has.get(i)?.waves.includes(k + 1), 0.05)),
  ]),
];

let skipData = null; // what a header left out: its data goes with it
const skipOnSend = (b) => {
  const p = parse(b); if (!p) return null;
  if (p.data) { const why = skipData; skipData = null; return why; }
  skipData = null;
  const why = harmful(b) ?? (p.cmd === CMD.putInstrument || p.cmd === CMD.putWave ? 'instruments and wavesamples: open them on their pages, so that they fit the samples in the unit' : p.cmd === CMD.effect || (U.effects && p.cmd === CMD.putEffect) ? 'effects: open them on the Effect page' : p.cmd === CMD.putTable ? 'pitch tables: open them on their page, which finds the layer that plays them' : [CMD.answer, CMD.getInstrument, CMD.getLayer, CMD.getWave, CMD.getTable, CMD.getParam, CMD.getEffect].includes(p.cmd) ? 'requests and answers' : null);
  if (why && (isHeader(p) || p.cmd === CMD.putEffect)) skipData = why;
  return why;
};
const WHAT = { [CMD.putInstrument]: 'instrument', [CMD.putLayer]: 'layer', [CMD.putWave]: 'wavesample', [CMD.putTable]: 'pitch table', [CMD.getTable]: 'request: pitch table', [CMD.effect]: 'bank effect', [CMD.putEffect]: 'bank effect', [CMD.getInstrument]: 'request: instrument', [CMD.getLayer]: 'request: layer', [CMD.getWave]: 'request: wavesample', [CMD.getEffect]: 'request: bank effect' };
const placeText = (p) => (p.cmd === CMD.effect || p.cmd === CMD.putEffect || p.cmd === CMD.getEffect ? '' : ` ${p.words[0] + 1}${[CMD.putLayer, CMD.getLayer, CMD.putTable, CMD.getTable].includes(p.cmd) ? `, layer ${p.words[1] + 1}` : [CMD.putWave, CMD.getWave].includes(p.cmd) ? `, number ${p.words[2]}` : ''}`);
const def = {
  simulate: U.simulate,
  coverage: U.coverage, unitSetup: U.unitSetup,
  sysex: { manufacturer: [0x0f], deviceIdDefault: 0 }, sds: false, identity: false,
  minGap: 2,
  // it must finish a setting before the next message, and answers a header before it takes the data
  gapAfter: (b) => { const p = parse(b), w = U.loads ? diskPause(b, p) : 0; if (U.keep && p?.words && noteSettings(p)) return 4000; if (w) return w; return !p ? (b[0] >> 4 === 0xb ? 20 : 0) : p.data ? (p.data.length > 700 ? 500 : 150) : p.cmd === CMD.param ? (p.words[3] >> 8 === PAGE.wave ? 100 : 40) : isHeader(p) || p.cmd === CMD.putEffect ? 60 : p.cmd === CMD.answer ? 0 : p.cmd === CMD.getParam ? (p.words[3] >> 8 === PAGE.instrument ? 80 : 35) : 20; },
  answer: (raw, ctx) => { const p = parse(raw), again = U.loads ? fromDisk(p) : null; return again ?? (isHeader(p) ? taken(p.ch ?? chOf(ctx)) : null); }, // not after the data: a later block of ours would then be refused (23)
  recognise: (raw) => isEps(raw),
  neverSend: harmful, skipOnSend,
  describe(raw) {
    const p = parse(raw); if (!p) return null;
    if (p.data) return `Ensoniq ${NAME} data${[P.INSTRUMENT_SIZE, P.LAYER_SIZE, P.WAVE_SIZE, P.TABLE_SIZE].includes(p.data.length) ? ` "${P.getName(p.data)}"` : ''}`;
    if (WHAT[p.cmd]) return `Ensoniq ${NAME} ${WHAT[p.cmd]}${placeText(p)}`;
    const e = answer(p); if (e !== null) return `Ensoniq ${NAME} answer: ${e ? ERRORS[e] ?? `error ${e}` : 'taken'}`;
    return `Ensoniq ${NAME} ${p.cmd === CMD.param ? 'setting' : p.cmd === CMD.getParam ? 'request: setting' : harmful(raw) ? `command that ${harmful(raw)}` : `command ${p.cmd}`}`;
  },
  objects: [instrument, layer, table, wave, effect, tracks, system].filter(Boolean), pages: [diskSamples({ name: NAME, P, T: U.T, floppy: U.floppy })],
  libraryItems(msgs) {
    const out = [], ctx = {}; msgs.forEach(noteOwner);
    msgs.forEach((m, k) => {
      const p = parse(m), x = p && !p.data && msgs[k + 1] ? parse(msgs[k + 1])?.data : null; if (!x) return;
      const [i, l, w] = p.words, full = SIZE[p.cmd] && x.length >= SIZE[p.cmd] ? x.slice(0, SIZE[p.cmd]) : null;
      if (p.cmd === CMD.putInstrument && full) out.push({ key: `m${k}`, label: `Instrument ${i + 1}`, name: P.getName(full), object: 'instrument', data: full, msgs: instrumentMsgs(ctx, i, full) });
      if (p.cmd === CMD.putLayer && full) out.push({ key: `m${k}`, label: `Instrument ${i + 1}, layer ${l + 1}`, name: P.getName(full), object: 'layer', data: full, msgs: layerMsgs(ctx, i, l, full) });
      // sent from its page only, which first looks which layer plays it
      if (p.cmd === CMD.putTable && full) out.push({ key: `m${k}`, label: U.openTable ? `Instrument ${i + 1}, pitch table` : `Instrument ${i + 1}, pitch table of layer ${l + 1}`, name: P.getName(full), object: 'table', data: full, msgs: [] });
      if (p.cmd === CMD.putWave && full) out.push({ key: `m${k}`, label: `Instrument ${i + 1}, wavesample ${w}`, name: P.getName(full), object: 'wave', data: full, msgs: waveMsgs(ctx, i, w, full) });
      if (X && (p.cmd === CMD.effect || p.cmd === CMD.putEffect)) { const d = p.cmd === CMD.effect ? X.held8(x) : X.unpacked(x); if (known(d)) out.push({ key: `m${k}`, label: 'Bank effect', name: X.effectName(d), object: 'effect', data: d, msgs: U.effects ? [] : effectBlock(ctx, d) }); }
    });
    const settings = msgs.filter((m) => parse(m)?.cmd === CMD.param), on = (pages) => settings.filter((m) => pages.includes(parse(m).words[3] >> 8));
    for (const [o, pages, least] of [[tracks, [PAGE.track], TRACKS.length / P.INSTRUMENTS], [system, [...new Set(SYSTEM.map((p) => p.cmd[0]))], 5]]) { const l = on(pages), d = l.length >= least ? o.fromSyx(l) : null; if (d) out.push({ key: o.key, label: o.label, name: '', object: o.key, data: d, msgs: o.toSyx(d, ctx) }); }
    return out;
  },
  fullDump,
  requests: [...(READS ? [{ label: 'Bank effect', bytes: (ctx) => command(chOf(ctx), CMD.getEffect) }] : []), { label: 'Instrument 1', bytes: (ctx) => command(chOf(ctx), CMD.getInstrument, 0) }],
  midiNotes: ['Notes on the base channel play the instruments selected on the unit (MIDI IN MODE POLY); in MULTI each track has a channel of its own.'],
  _test: { disk, openedTable, sendOpened, at, has, patches, owner, hold, each, one, block, value, fromParams, instrumentMsgs, playersOf, plays, evenSteps, tableMsgs, TABLE, EDIT, LAYER, INST, TRACKS, SYSTEM },
};
return def;
}
