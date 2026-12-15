// Roland TR-8S (OS 3.00): the editor. Research: docs/devices/roland-tr-8s.md; the sample manager's design:
// intdocs/TR8S_SAMPLES.md. The unit shows two USB MIDI ports: "TR-8S CTRL" carries Roland SysEx (RQ1 / DT1 on the
// parameter map and the block commands 50 00 00 cc: every read and every write); "TR-8S" and the DIN sockets carry
// notes, CC, program change and clock. Pages: Kit (the instruments as one table, the kit's settings, effects and each
// instrument's tone and INST FX, every byte named: roland-tr-8s-params.js), Pattern settings, the groove Pattern and
// Mixer pages (roland-tr-8s-pattern.js), System, Panel state, and Samples (roland-tr-8s-ui.js). The memory areas and
// their SysEx / binary forms: roland-tr-8s-mem.js (generated map: roland-tr-8s-map.js).

import * as S from './roland-tr-8s-samples.js';
import * as M from './roland-tr-8s-mem.js';
import * as P from './roland-tr-8s-params.js';
import * as PT from './roland-tr-8s-pattern.js';
import * as J from './roland-tr-8s-jobs.js';
import { Tr8sSim } from './roland-tr-8s-sim.js';
import { kitTranslators, sameFamily } from './roland-tr-8s-translate.js';
import { padLabel } from './drum-pads.js';

const { KIT, PTN, SYS, STP, INSTRUMENTS } = M;
const devOf = (ctx) => ctx?.deviceId ?? S.DEV;

/** What the editor holds besides the objects' data: the kit / pattern edited, names read, the instruments' notes. */
export const unit = { kit: 0, pattern: 0, kitNames: null, ptnNames: null, notes: null, channel: 9 };
const notes = () => unit.notes ?? [...PT.DEFAULT_NOTES, 0];

/** What the open port carries (checked on the unit: SysEx is answered on TR-8S CTRL only). */
export function link({ input, output } = {}) {
  const name = String(output || input || '');
  if (/TR-8S CTRL/i.test(name)) return { key: 'ctrl', label: 'USB (TR-8S CTRL)', short: 'USB CTRL', can: ['sysex', 'notes', 'cc', 'pc'], note: 'Roland SysEx: every read, the parameters and the samples; notes play here too. Checked on the unit.' };
  if (/TR-8S/i.test(name)) return { key: 'usb', label: 'USB (TR-8S)', short: 'USB', can: ['notes', 'cc', 'pc'], note: 'Notes, CC, program change and clock. The unit takes a DT1 here but answers every read on TR-8S CTRL (checked).' };
  return { key: 'din', label: `MIDI (${name || 'DIN'})`, short: 'DIN', can: ['notes', 'cc', 'pc'], note: 'The DIN sockets: notes, CC, program change and clock (the MIDI implementation chart). SysEx over DIN is not checked yet, and every reply would come out on TR-8S CTRL only.' };
}

// ------------------------------------------------------------------ the simulator (demo, tests)
/** Demo samples for the simulator (made up here: short synthetic hits, the unit ID zeroed). */
function demoSim() {
  const sim = new Tr8sSim();
  const hit = (rate, secs, fn) => { const n = Math.round(rate * secs); const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = fn(i / rate); return x; };
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };
  const demo = [
    ['Demo Kick', 1, 44100, [hit(44100, 0.4, (t) => 0.8 * Math.sin(2 * Math.PI * (50 * t + 2 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 8))]],
    ['Demo Snare', 2, 48000, [hit(48000, 0.25, (t) => (0.5 * noise() + 0.3 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t * 18))]],
    ['Demo Hat', 6, 48000, [hit(48000, 0.12, () => 0.4 * noise()).map((v, i) => v * Math.exp(-i / 1500)), hit(48000, 0.12, () => 0.4 * noise()).map((v, i) => v * Math.exp(-i / 1500))]],
    ['Demo Clap', 5, 44100, [hit(44100, 0.3, (t) => 0.5 * noise() * [0, 0.011, 0.022].reduce((a, d) => a + (t >= d ? Math.exp(-(t - d) * 50) : 0), 0))]],
    ['Demo Pad', 15, 48000, [hit(48000, 2, (t) => 0.3 * Math.sin(2 * Math.PI * 220 * t) * Math.min(1, t * 4)), hit(48000, 2, (t) => 0.3 * Math.sin(2 * Math.PI * 330 * t) * Math.min(1, t * 4))]],
  ];
  let addr = S.MEM_START;
  demo.forEach(([name, category, rate, channels], i) => {
    const conv = { rate, channels, frames: channels[0].length };
    const pcm = S.pcmBytes(conv);
    sim.memWrite(addr, pcm);
    const t = S.USER_FIRST + i;
    sim.records[t] = S.encodeRecord({ address: addr, size: conv.frames * 2, start: 0, end: conv.frames - 1, endMax: conv.frames - 1, rate, channels: channels.length, gain: 0, id: new Uint8Array(12), counter: i + 1 });
    sim.headers[t] = S.encodeHeader({ name, category, type: 2 });
    addr += S.blocksOf(pcm.length) * S.BLOCK;
  });
  // kit 001 plays three of them (BD, SD, CH)
  const k = sim.kits[0];
  [[0, S.USER_FIRST], [1, S.USER_FIRST + 1], [7, S.USER_FIRST + 2]].forEach(([inst, tone]) => { k[S.INST_TONE_AT + S.INST_STRIDE * inst] = tone & 255; k[S.INST_TONE_AT + S.INST_STRIDE * inst + 1] = tone >> 8; });
  // pattern 1-01 variation A: a four-on-the-floor with hats and a snare
  const p = M.fromBinary(PTN, sim.pattern(0));
  const m = PT.toModel(p, 0);
  for (let s = 0; s < 16; s++) {
    if (s % 4 === 0) m.events.push({ part: 'TR', tick: s, note: 36, vel: 100 });
    if (s % 8 === 4) m.events.push({ part: 'TR', tick: s, note: 38, vel: 100 });
    if (s % 2 === 0) m.events.push({ part: 'TR', tick: s, note: 42, vel: s % 4 ? 60 : 90 });
  }
  sim.patterns.set(0, M.toBinary(PTN, PT.fromModel(m, p, 0)));
  sim.saveAll();
  sim.saved.kits = sim.kits.map((x) => Uint8Array.from(x));
  sim.saved.patterns = new Map([[0, Uint8Array.from(sim.pattern(0))]]);
  return sim;
}

function simulate() {
  const sim = demoSim();
  return { sim, handle: (bytes) => { const r = sim.handle(Array.from(bytes)); return r.length ? r : null; } };
}

// ------------------------------------------------------------------ reading and writing
/** An io over the device's transport for short reads (not a job: a kit or a pattern is one block, well under a second). */
export function quickIo(g) {
  return S.makeIo({ send: (b) => g.transport.send(Uint8Array.from(b)), on: (fn) => g.transport.on('sysex', fn) });
}
const io = (api) => api.io ?? quickIo(api.g);

/** DT1s for a parameter of an area item (its bytes as the data holds them). */
const paramDt1 = (area, n) => (p, _v, d, ctx) => M.dt1For(area, n(), d, p.offset, p.nibbles || p.size || 1, devOf(ctx));

/** The user samples' names for the tone lists (one block read of the 400 tone headers, 14 KB). */
async function readUserTones(api) {
  const x = io(api);
  const h = await M.serial(() => S.readBlock(x, S.CMD.readHeaders, [...S.n7(S.USER_FIRST), ...S.n7(S.USER_COUNT)], S.USER_COUNT * S.HEADER_SIZE, { dev: devOf(api.ctx) }));
  const user = new Map();
  for (let i = 0; i < S.USER_COUNT; i++) {
    const hd = S.decodeHeader(h.subarray(i * S.HEADER_SIZE, (i + 1) * S.HEADER_SIZE));
    if (hd.name.trim()) user.set(S.USER_FIRST + i, { name: hd.name, category: hd.category });
  }
  M.tones.user = user;
  return user;
}

/**
 * The sample memory for the status bar (queue row 67): the 400 user slots and the unit's own count (21-23), on connect,
 * with the status bar's ↻, and after every read of the Samples page (imports, deletes, restores read again).
 */
async function readSampleMemory(api) {
  const x = io(api);
  const opts = { dev: devOf(api.ctx) };
  const got = await M.serial(async () => ({ slots: await S.readUserSlots(x, opts), unit: await S.readUnitCounts(x, opts).catch(() => null) }));
  S.noteMemory(got.slots, got.unit);
  api.g?.renderStatus?.();
  return S.memoryState.summary;
}
/** The status bar's gauges: samples, free memory, deleted samples (details in their titles), and ↻. */
function status(g) {
  if (!S.memoryState.summary || !(g.connected || g.demo) || !g.can?.('sysex')) return [];
  return [...S.memoryGauges(S.memoryState.summary), {
    icon: '↻', title: 'Read the sample memory again',
    run: (gg) => readSampleMemory({ g: gg, ctx: gg.ctx }).catch((err) => gg.error?.(err, 'Reading the sample memory')),
  }];
}

/** Read every kit once (one block read, ~1.5 s): the names for the kit list; then one kit at a time. */
// The current kit lives in the unit's edit buffer (DT1 edits and the panel go there; it goes back into the kit's memory
// when another kit is selected): the block read gives the kit's memory, RQ1 the edit buffer (checked on the unit). So
// the current kit is read by RQ1, the others by block.
async function currentKit(api) {
  const st = await M.readArea(io(api), STP, 0, { dev: devOf(api.ctx) });
  unit.mute = M.getField(st, 0x0c, 'n4');
  return st[0];
}
async function readKit(api) {
  const x = io(api);
  if (!M.tones.user) await readUserTones(api).catch(() => null);
  const cur = await currentKit(api).catch(() => -1);
  if (!unit.kitNames) {
    const all = await M.readItems(x, KIT, 0, 128, { dev: devOf(api.ctx) });
    if (cur >= 0) all[cur] = await M.readArea(x, KIT, cur, { dev: devOf(api.ctx) });
    unit.kitNames = all.map((d) => kitName(d));
    unit.kitData = all;
    api.g?.emit?.('refresh');
    return all[unit.kit];
  }
  const d = unit.kit === cur ? await M.readArea(x, KIT, cur, { dev: devOf(api.ctx) }) : (await M.readItems(x, KIT, unit.kit, 1, { dev: devOf(api.ctx) }))[0];
  unit.kitNames[unit.kit] = kitName(d);
  return d;
}
async function readPattern(api, n = unit.pattern) {
  const x = io(api);
  unit.ptnNames ??= new Array(128).fill(null);
  // the current pattern as its edit buffer holds it (RQ1), the others by block (as the current kit: see currentKit)
  const st = await M.readArea(x, STP, 0, { dev: devOf(api.ctx) }).catch(() => null);
  const d = st && st[1] === n ? await M.readArea(x, PTN, n, { dev: devOf(api.ctx), timeout: 3000 }) : (await M.readItems(x, PTN, n, 1, { dev: devOf(api.ctx) }))[0];
  unit.ptnNames[n] = PT.patternName(d);
  return d;
}
const kitName = (d) => String.fromCharCode(...d.subarray(0, 16)).trimEnd();
/** The data of a pattern's kit (KIT REFFERENCE): the Kit page's, the kits read before, or read now. */
async function patternKit(api, ptn) {
  const k = PT.ptnField(ptn, 'KIT REFFERENCE') - 1;
  if (k < 0 || k > 127) return null;
  if (k === unit.kit && api.g?.objectData?.kit) return api.g.objectData.kit;
  if (unit.kitData?.[k]) return unit.kitData[k];
  const cur = await currentKit(api);
  return k === cur ? M.readArea(io(api), KIT, k, { dev: devOf(api.ctx) }) : (await M.readItems(io(api), KIT, k, 1, { dev: devOf(api.ctx) }))[0];
}

/** The pattern names (RQ1 of each pattern's common block: 128 short reads). */
const readPatternNames = (api) => M.serial(() => readPatternNamesNow(api));
async function readPatternNamesNow(api) {
  const x = io(api);
  const names = [];
  for (let n = 0; n < 128; n++) {
    const d = M.areaDefaults(PTN);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => { off(); reject(new Error('the TR-8S did not answer (check that input and output are TR-8S CTRL)')); }, 1500);
      const off = x.on((raw) => { const l = M.locate(raw); if (l?.area === PTN && l.n === n && l.offset === 0) { M.applyDt1(d, PTN, raw); clearTimeout(t); off(); resolve(); } });
      x.send(S.rq1(PTN.address(n, 0), 16, devOf(api.ctx)));
    });
    names.push(PT.patternName(d));
  }
  unit.ptnNames = names;
  api.g?.emit?.('refresh');
  return names;
}

/** Messages of a whole area item from a .syx (any item number: the data goes to the one being edited). */
function fromSyxArea(area, msgs, init = () => M.areaDefaults(area)) {
  const d = init();
  let n = null;
  for (const m of msgs) {
    const l = M.locate(m);
    if (!l || l.area !== area) continue;
    n ??= l.n;
    if (l.n === n) M.applyDt1(d, area, m);
  }
  return n == null ? null : d;
}

/** The instruments' notes from the system data (Inst Note BD ... RC, Trig); defaults when one is OFF or two are equal. */
function notesFromSystem(d) {
  const at = M.structAt(SYS, 'sysMidi').offset;
  const out = [];
  for (let i = 0; i < 12; i++) {
    const v = M.getField(d, at + 4 + 2 * (i < 11 ? i : 22), 'n2');
    out.push(v);
  }
  const inst = out.slice(0, 11);
  const ok = inst.every((v) => v < 128) && new Set(inst).size === 11;
  return ok ? [...inst, out[11] < 128 && !inst.includes(out[11]) ? out[11] : 0] : null;
}

// ------------------------------------------------------------------ the objects
const kitParams = P.kitParams();
// A tone of another kind, or another MASTER FX / INST FX type: on any kit the unit loads the values that kind or type
// last had in this instrument (kept out of sight; their defaults after the kit was loaded), and answers only on the
// current kit (a tone: its tone parameters). A tone of the same kind keeps the values. One DT1 that carries the tone
// or type with its parameter area keeps the message's values (all checked on the unit, session 5). So the page gives
// a new kind or type its defaults and sends them in that one message: the page and the unit agree on every kit.
// The value before a change, for send (writeParam calls set first; the generator gives the sound sent before).
const before = new WeakMap();
function withArea(p, areaEnd, changed, defaults) {
  const form = p.nibbles ? `n${p.nibbles}` : 'b';
  p.set = (d, v) => {
    if (!before.has(d)) before.set(d, new Map());
    before.get(d).set(p.key, M.getField(d, p.offset, form));
    M.setField(d, p.offset, form, v);
  };
  p.send = (v, ctx, d, from) => {
    const was = from ? M.getField(from, p.offset, form) : before.get(d)?.get(p.key);
    before.get(d)?.delete(p.key);
    if (was !== undefined && !changed(was, v)) return M.dt1For(KIT, unit.kit, d, p.offset, p.nibbles || 1, devOf(ctx));
    // the page's own change: the defaults (the generator's sound brings its own values)
    if (!from) for (const [at, x, f] of defaults(v)) M.setField(d, at, f, x);
    return M.dt1For(KIT, unit.kit, d, p.offset, areaEnd - p.offset, devOf(ctx));
  };
}
INSTRUMENTS.forEach((_, i) => {
  const share = M.structAt(KIT, 'instShare', i).offset;
  const kind = (t) => P.toneKind(t, M.tones.user);
  withArea(kitParams.find((x) => x.key === `inst[${i}].INST TONE`), share + P.STRUCTS.instShare.size,
    (a, b) => { const g = P.toneGroup(kind(b)); return g != null && g !== P.toneGroup(kind(a)); },
    (t) => P.shareDefaults(kind(t)).map(([k, x]) => [share + 2 * k, x, 'n2']));
  const fs = M.structAt(KIT, 'instFxShare', i).offset;
  withArea(kitParams.find((x) => x.key === `instFx[${i}].Type`), fs + P.STRUCTS.instFxShare.size, (a, b) => a !== b,
    (t) => P.fxParams('inst', t).filter((x) => x.def !== undefined).map((x) => [fs + (x.index < 0 ? 0 : 2 + 2 * x.index), x.def, 'n2']));
});
{
  const ms = M.structAt(KIT, 'kitMfxShare').offset;
  withArea(kitParams.find((x) => x.key === 'kitMfxCommon.Type'), ms + P.STRUCTS.kitMfxShare.size, (a, b) => a !== b,
    (t) => P.fxParams('mfx', t).filter((x) => x.def !== undefined).map((x) => (x.index < 0 ? [ms, x.def, 'b'] : [ms + 1 + 2 * x.index, x.def, 'n2'])));
}
// the mute of each instrument (the panel state's MUTE bits), for the Mixer: not kit data (get / set / send of its own)
const muteParams = INSTRUMENTS.map((x, i) => ({
  key: `inst[${i}].mute`, label: 'Mute', group: x, section: `i${i}`, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', generator: false, offset: 0, size: 1,
  help: `Mute ${x} (the panel's MUTE: not part of the kit)`,
  get: () => (unit.mute >> i) & 1,
  set: (_d, v) => { unit.mute = v ? (unit.mute | (1 << i)) : (unit.mute & ~(1 << i)); },
  send: (_v, ctx) => S.dt1([0x01, 0, 0, 0x0c], [(unit.mute >> 12) & 15, (unit.mute >> 8) & 15, (unit.mute >> 4) & 15, unit.mute & 15], devOf(ctx)),
}));
unit.mute = 0;
const KIT_TR = kitTranslators(kitParams, notes);
const kitKey = (i, name) => `inst[${i}].${name}`;
const KIT_COLUMNS = [
  ['tone', 'Tone', 'INST TONE'], ['tune', 'Tune', 'INST TUNE'], ['decay', 'Decay', 'INST DECAY'], ['level', 'Level', 'INST LEVEL'],
  ['gain', 'Gain', 'INST GAIN'], ['pan', 'Pan', 'INST PAN'], ['rev', 'Reverb', 'INST REVERB SEND'], ['dly', 'Delay', 'INST DELAY SEND'],
];
const kitNumber = P.kitNumber;
const kitOptions = () => Array.from({ length: 128 }, (_, k) => [k, `${kitNumber(k)}${unit.kitNames?.[k] ? ` ${unit.kitNames[k]}` : ''}`]);
const ptnOptions = () => Array.from({ length: 128 }, (_, n) => [n, `${P.patternLabel(n)}${unit.ptnNames?.[n] ? ` ${unit.ptnNames[n]}` : ''}`]);

const kitObject = {
  key: 'kit', page: 'Kit', icon: '◫', label: 'Kit', size: KIT.size, needs: 'sysex', cols: 3,
  init: () => M.areaDefaults(KIT),
  params: [...kitParams, ...muteParams],
  sections: P.KIT_SECTIONS, sectionLabel: 'Kit section',
  fetch: readKit,
  sendParam: paramDt1(KIT, () => unit.kit),
  // the unit answers a new tone with the instrument's reset tone parameters
  receive: (raw, d) => { const l = M.locate(raw); if (l?.area !== KIT || l.n !== unit.kit) return null; const x = Uint8Array.from(d); M.applyDt1(x, KIT, raw); return x; },
  nameField: P.nameFieldAt(0, 'Name', (offset, n, d, ctx) => M.dt1For(KIT, unit.kit, d, offset, n, devOf(ctx))),
  name: kitName,
  target: {
    label: 'Kit', title: 'Which of the 128 kits the page edits (the unit\'s working memory; Write kit saves it)',
    options: kitOptions, value: () => unit.kit, set: (v) => { unit.kit = Number(v); },
  },
  groupInfo: Object.fromEntries([
    ['Reserved', { table: true, note: 'Reserved by the OS: kept as read.' }],
    ['MASTER FX: unused bytes', { table: true }],
    ...INSTRUMENTS.flatMap((x) => [[`${x}: unused tone bytes`, { table: true, note: 'Bytes of the tone parameter area the current tone does not use (the unit keeps them).' }], [`${x} INST FX: unused bytes`, { table: true }], [`${x}: reserved`, { table: true }]]),
  ]),
  layout: [
    ...['Kit', 'Output', 'Mute', 'CTRL', 'Instrument groups', 'Color', 'EXT IN', 'LFO', 'Reverb', 'Delay', 'MASTER FX', 'MASTER FX: unused bytes'].map((group) => ({ group })),
    ...INSTRUMENTS.flatMap((x) => [x, `${x} LFO`, `${x} tone`, `${x} INST FX`, `${x}: unused tone bytes`, `${x} INST FX: unused bytes`, `${x}: reserved`].map((group) => ({ group, wide: /unused|reserved/.test(group) }))),
    { group: 'Reserved', wide: true },
  ],
  kit: {
    section: 'inst', label: 'Instruments', keepOrder: true,
    maps: (d) => [{
      key: 'kit', label: `Kit ${kitNumber(unit.kit)}`, title: 'The kit this page edits',
      kit: {
        label: kitName(d), title: 'The 11 instruments: their tone and settings (each instrument\'s own tab has its tone parameters and INST FX)',
        notes: INSTRUMENTS.map((x, i) => {
          const t = P.instTone(d, i);
          const k = P.toneKind(t, M.tones.user);
          const lbl = padLabel(x, '', M.toneInfo(t, M.tones.user).name || M.toneLabel(t, M.tones.user));
          return { note: notes()[i], label: lbl.label, title: `${x}: tone ${M.toneLabel(t, M.tones.user)} (${k.label})` };
        }),
      },
    }],
    columns: [...KIT_COLUMNS.map(([key, label]) => ({ key, label })), { key: 'fx', label: 'INST FX' }, { key: 'out', label: 'Output' }, { key: 'mute', label: 'Mute' }],
    param: (_m, col, note) => {
      const i = notes().indexOf(note);
      if (i < 0 || i > 10) return null;
      const c = KIT_COLUMNS.find(([k]) => k === col);
      if (c) return kitParams.find((p) => p.key === kitKey(i, c[2]));
      if (col === 'fx') return kitParams.find((p) => p.key === `instFx[${i}].Type`);
      if (col === 'out') return kitParams.find((p) => p.key === `kitOut.INST${String(i + 1).padStart(2, '0')} OUT`);
      if (col === 'mute') return kitParams.find((p) => p.key === `kitRef.KIT REF${i + 1 < 10 ? ' ' : ''}${i + 1}`);
      return null;
    },
    channel: () => unit.channel,
    playTitle: 'Play an instrument on the TR-8S when its name is clicked (its note on the Pattern channel)',
    note: 'Edits go to the TR-8S at once (its working memory). Write kit saves the kit; until then the unit keeps them until it is turned off.',
  },
  multi: {
    page: false, label: 'Instruments', count: 11, section: (i) => `i${i}`, partLabel: (i) => INSTRUMENTS[i],
    columns: [
      { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Tune', params: ['Tune'] }, { label: 'Decay', params: ['Decay'] },
      { label: 'Reverb', params: ['ReverbSend'], role: 'send' }, { label: 'Delay', params: ['DelaySend'], role: 'send' },
      { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Mute', params: ['Mute'], role: 'mute' },
    ],
  },
  actions: [
    { label: 'Write kit', needs: 'sysex', title: 'Save the kit on the TR-8S (WRITE: what the page edited stays after power off). The current kit and pattern stay as they were', run: (api) => writeKit(api, unit.kit) },
    { label: 'Select on the TR-8S', needs: 'sysex', title: 'Make this kit the current kit on the unit (the pads and the sequencer play it)', run: (api) => api.send(J.selectKit(unit.kit, devOf(api.ctx))) },
  ],
  sendAll: { label: 'Send kit', needs: 'sysex', title: 'Send the whole kit into the kit chosen above (working memory: Write kit saves it)', build: (d, ctx) => M.areaDt1s(KIT, unit.kit, d, devOf(ctx)) },
  toSyx: (d, ctx) => M.areaDt1s(KIT, unit.kit, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(KIT, msgs),
  toCommon: KIT_TR.toCommon,
  fromCommon: KIT_TR.fromCommon,
  note: 'A kit: the instruments as one table, then the kit\'s own settings, the effects and each instrument\'s tone parameters and INST FX. The tone parameters follow the tone (sample, ACB, FM or model); the bytes a tone does not use are listed under it.',
};

const ptnParams = P.patternParams();
const patternObject = {
  key: 'pattern', page: 'Pattern settings', icon: '▤', label: 'Pattern', size: PTN.size, needs: 'sysex', cols: 3,
  init: () => M.areaDefaults(PTN),
  params: ptnParams,
  fetch: (api) => readPattern(api),
  sendParam: paramDt1(PTN, () => unit.pattern),
  nameField: P.nameFieldAt(0, 'Name', (offset, n, d, ctx) => M.dt1For(PTN, unit.pattern, d, offset, n, devOf(ctx))),
  name: PT.patternName,
  target: { label: 'Pattern', title: 'Which of the 128 patterns the page edits', options: ptnOptions, value: () => unit.pattern, set: (v) => { unit.pattern = Number(v); } },
  groupInfo: { Reserved: { table: true } },
  actions: [
    { label: 'Write pattern', needs: 'sysex', title: 'Save the pattern on the TR-8S (WRITE: what the pages edited stays after power off). The unit saves the current pattern, so the editor selects it for the moment and puts the current pattern and kit back', run: (api) => writePattern(api, unit.pattern) },
    { label: 'Read all names', needs: 'sysex', title: 'Read the 128 pattern names for the pattern list (a few seconds)', run: (api) => readPatternNames(api) },
  ],
  sendAll: { label: 'Send pattern', needs: 'sysex', title: 'Send the whole pattern (settings and steps) into the pattern chosen above (working memory: Write pattern saves it)', build: (d, ctx) => M.areaDt1s(PTN, unit.pattern, d, devOf(ctx)) },
  toSyx: (d, ctx) => M.areaDt1s(PTN, unit.pattern, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(PTN, msgs),
  ...sameFamily('pattern', 'Pattern', () => M.areaDefaults(PTN)),
  note: 'The pattern\'s settings (tempo, kit, scale, shuffle, last steps, scatter, fill-in). Its steps are on the Pattern page.',
};

/** WRITE pattern n (roland-tr-8s-jobs.js writePattern: selected for the moment; the current pattern and kit put back). */
async function writePattern(api, n) {
  await M.serial(() => J.writePattern(io(api), n, { dev: devOf(api.ctx) }));
  api.toast(`Pattern ${P.patternLabel(n)} written on the TR-8S`, 'good');
}
/** WRITE kit k; the current kit and the current pattern's kit are put back (WRITE kit changes both). */
async function writeKit(api, k) {
  await M.serial(() => J.writeKit(io(api), k, { dev: devOf(api.ctx) }));
  api.toast(`Kit ${kitNumber(k)} written on the TR-8S`, 'good');
}

const sysParams = P.systemParams();
const systemObject = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYS.size, needs: 'sysex', cols: 3, autoLoad: true,
  init: () => M.areaDefaults(SYS),
  params: sysParams,
  sections: P.SYS_SECTIONS.filter((s) => s.key !== 'names'),
  fetch: async (api) => {
    const [d] = await M.readItems(io(api), SYS, 0, 1, { dev: devOf(api.ctx) });
    unit.notes = notesFromSystem(d);
    unit.channel = d[M.structAt(SYS, 'sysMidi').offset + 2] & 15;
    return d;
  },
  sendParam: (p, v, d, ctx) => {
    if (p.key.startsWith('sysMidi.')) { unit.notes = notesFromSystem(d); unit.channel = d[M.structAt(SYS, 'sysMidi').offset + 2] & 15; }
    return M.dt1For(SYS, 0, d, p.offset, p.nibbles || p.size || 1, devOf(ctx));
  },
  groupInfo: { Reserved: { table: true }, [P.HIDDEN_GROUP]: { note: 'Settings no OS 3.00 screen shows: kept as the unit has them.' } },
  toSyx: (d, ctx) => M.areaDt1s(SYS, 0, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(SYS, msgs),
  note: 'Changes are lost at power off until saved on the TR-8S: [WRITE], [VALUE] to System, [ENTER], OK, [ENTER]. No MIDI message saves the system settings (checked on the unit, session 5; with UTILITY Auto Save ON the unit saves them when turned off). The category names (USER01-32, edited on the Samples page) are saved the same way. Reference manual p. 18.',
};

const stateObject = {
  key: 'state', page: 'Panel state', icon: '◉', label: 'Panel state', size: STP.size, needs: 'sysex', cols: 4,
  init: () => M.areaDefaults(STP),
  params: P.stateParams(),
  fetch: async (api) => {
    const d = await M.readArea(io(api), STP, 0, { dev: devOf(api.ctx) });
    unit.mute = M.getField(d, 0x0c, 'n4');
    return d;
  },
  sendParam: paramDt1(STP, () => 0),
  toSyx: (d, ctx) => M.areaDt1s(STP, 0, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(STP, msgs),
  ...sameFamily('state', 'Panel state', () => M.areaDefaults(STP)),
  note: 'What the panel is doing now: the current kit and pattern, mutes, tempo, the knobs. Most values are the unit\'s own working state (not settings); the editor uses Kit, Pattern, Mute, Solo and the tempo.',
};

// ------------------------------------------------------------------ the groove pages: patterns, mixer, transport
const PATTERN_BANKS = M.VARIATIONS.map((x, v) => [v, `Variation ${x}`]);
const groove = {
  pages: ['pattern', 'mixer'],
  ppq: 4,
  parts: [{ key: 'TR', label: 'TR-8S', kind: 'drum', channel: 9 }],
  // the rows: the 11 instruments at their notes (system Inst Note) and TRIGGER, named by the tones of the kit the Kit
  // page holds
  kits: async (_kit, api) => {
    const d = api?.g?.objectData?.kit ?? null;
    return {
      key: 'current', label: d ? `Kit ${kitNumber(unit.kit)} ${kitName(d)}` : 'The current kit',
      map: [...INSTRUMENTS, 'TRIGGER'].map((x, i) => {
        const sound = i < 11 && d ? M.toneInfo(P.instTone(d, i), M.tones.user).name : '';
        return { note: notes()[i], pad: x, sound, label: padLabel(x, '', sound).label };
      }),
    };
  },
  patterns: {
    label: 'Pattern', banks: PATTERN_BANKS, count: 128,
    slotLabel: (_bank, i) => `${P.patternLabel(i)}${unit.ptnNames?.[i] ? ` ${unit.ptnNames[i]}` : ''}`,
    read: async (api, bank, i) => {
      const d = await readPattern(api, i);
      unit.ptnData ??= new Map();
      unit.ptnData.set(i, d);
      return PT.toModel(d, bank, { notes: notes(), channel: unit.channel });
    },
    write: async (api, bank, i, pattern) => {
      const base = unit.ptnData?.get(i) ?? (await readPattern(api, i));
      // a new CTRL / DELAY TIME / MASTER FX DEPTH point takes its mark from the pattern's kit (read only then)
      const fresh = pattern.events.some((e) => /^m\d+\.2$/.test(e.ctl ?? '') && !(e.asg >= 1));
      const kit = fresh ? await patternKit(api, base).catch(() => null) : null;
      const d = PT.fromModel(pattern, base, bank, { notes: notes(), motionTargets: kit ? PT.motionTargets(kit) : null });
      unit.ptnData ??= new Map();
      unit.ptnData.set(i, d);
      // the variation's tracks and the common block (its last steps), as DT1s into the working memory
      const v = PT.varOffsets(bank);
      api.send([...M.dt1For(PTN, i, d, 0, P.STRUCTS.ptnCmn.size, devOf(api.ctx), 240), ...M.dt1For(PTN, i, d, v.accent, M.VAR_SIZE, devOf(api.ctx), 240)]);
      if (unit.pattern === i) api.g.setObjectData?.('pattern', d);
    },
    writable: () => true,
    empty: (bank, i) => PT.toModel(M.areaDefaults(PTN), bank, { notes: notes(), channel: unit.channel, label: P.patternLabel(i) }),
    grids: [[1, 'Step']],
    lengths: Array.from({ length: 16 }, (_, k) => [k + 1, `${k + 1} step${k ? 's' : ''}`]), lengthTicks: true,
    limits: { grid: 1, length: 16, velocity: [1, 127] },
    noteFields: PT.NOTE_FIELDS,
    note: () => 'Send puts the variation into the TR-8S\'s working memory; Write pattern (Pattern settings page) saves it.',
  },
  mixer: { object: 'kit', label: (i) => INSTRUMENTS[i] },
  transport: {
    tempo: { min: 40, max: 300, step: 0.1 }, needs: 'sysex',
    ready: async (api) => {
      // the unit plays the pattern the page shows: select it first (PTN_NUM)
      const st = api.g.grooveState?.pattern;
      if (st?.index != null) api.send(S.dt1([0x01, 0, 0, 1], [st.index & 127], devOf(api.ctx)));
      return true;
    },
    start: (ctx) => S.dt1([0x01, 0, 0, 8], [1], devOf(ctx)),
    stop: (ctx) => S.dt1([0x01, 0, 0, 8], [0], devOf(ctx)),
    clock: 'none',
    note: 'Play and Stop start and stop the TR-8S\'s own sequencer (its panel state SEQ_START) on the pattern this page shows.',
  },
  // perStep (row 66, automation.js): a step without motion plays the knob's own value; repeats on steps are kept
  motion: { perStep: true, controls: [{ key: 'accent', label: 'Accent', min: 0, max: 2, format: (v) => ['---', 'weak', 'ACCENT'][v] ?? String(v) }, ...PT.motionControls()] },
  // row 66 (groove-record.js): live recording of the pads, TR-REC with the ACCENT track, the tracker with step entry
  record: { live: true, trRec: { accent: { ctl: 'accent', label: 'ACCENT', levels: [[1, 'weak'], [2, 'ACCENT']] } }, tracker: true },
};

// ------------------------------------------------------------------ complete dump, Head Library
const bytesOf = (got, area, n) => got.reduce((t, m) => { const l = M.locate(m); return t + (l?.area === area && l.n === n ? l.data.length : 0); }, 0);
const fullDump = [
  { label: 'System', bytes: (ctx) => M.areaRequest(SYS, 0, devOf(ctx)), expect: (got) => bytesOf(got, SYS, 0) >= M.areaBytes(SYS), timeout: 2000, quiet: 400, seconds: 0.3, accept: (raw) => M.locate(raw)?.area === SYS },
  ...Array.from({ length: 128 }, (_, k) => ({ label: `Kit ${kitNumber(k)}`, group: 'the 128 kits', entry: 'Kits 001-128', bytes: (ctx) => M.areaRequest(KIT, k, devOf(ctx)), expect: (got) => bytesOf(got, KIT, k) >= M.areaBytes(KIT), timeout: 2000, quiet: 400, seconds: 0.15, accept: (raw) => { const l = M.locate(raw); return l?.area === KIT && l.n === k; } })),
  ...Array.from({ length: 128 }, (_, n) => ({ label: `Pattern ${P.patternLabel(n)}`, group: 'the 128 patterns', entry: 'Patterns 1-01 - 8-16', bytes: (ctx) => M.areaRequest(PTN, n, devOf(ctx)), expect: (got) => bytesOf(got, PTN, n) >= M.areaBytes(PTN), timeout: 3000, quiet: 600, seconds: 0.55, accept: (raw) => { const l = M.locate(raw); return l?.area === PTN && l.n === n; } })),
  // the current pattern and kit, selected again at the end when the dump is sent back (afterFullDump)
  { label: 'Current pattern and kit', bytes: (ctx) => M.areaRequest(STP, 0, devOf(ctx)), expect: (got) => bytesOf(got, STP, 0) >= M.areaBytes(STP), timeout: 2000, quiet: 400, seconds: 0.1, accept: (raw) => M.locate(raw)?.area === STP },
];
const fullDumpPace = 'Kits take about 19 s, patterns about 71 s (each pattern is 49 KB of SysEx). The sample audio is not part of it: export it on the Samples page.';

/**
 * After a complete dump, so that sending it back saves everything: a WRITE after each kit (WRITE kit selects the kit it
 * saves); each pattern selected before its data (it then goes into the edit buffer, which WRITE pattern saves) and a
 * WRITE after it; at the end the pattern and kit that were current when the dump was made are selected again (not the
 * rest of the panel state: tempo, mutes, knobs). WRITE kit also makes the saved kit the current pattern's kit (in its
 * working copy): the patterns sent after the kits, or a later selection of a pattern, set that right again.
 */
function afterFullDump({ results, ctx }) {
  const dev = devOf(ctx);
  for (const r of results) {
    const first = r.messages?.find?.((m) => M.locate(m));
    const l = first ? M.locate(first) : null;
    if (!l) continue;
    if (l.area === KIT) r.messages.push(Uint8Array.from(M.writeCommand(KIT, l.n, dev)));
    if (l.area === PTN) {
      r.messages.unshift(Uint8Array.from(J.selectPattern(l.n, dev)));
      r.messages.push(Uint8Array.from(M.writeCommand(PTN, l.n, dev)));
    }
    if (l.area === STP && l.offset === 0) {
      const st = M.areaDefaults(STP);
      for (const m of r.messages) M.applyDt1(st, STP, m);
      r.messages = [Uint8Array.from(J.selectPattern(st[1], dev)), Uint8Array.from(J.selectKit(st[0], dev))];
    }
    r.count = r.messages.length;
  }
}

/**
 * Sending back (Branch Library): a WRITE and a selection are each followed by a read of the panel state, and the next
 * message waits for its answer, so nothing reaches the unit while it saves or loads (awaitOnSend).
 */
const isStateRequest = (raw) => { const p = S.parse(raw); return !!p && p.cmd === 0x11 && p.addr[0] === 0x01; };
function rewriteOnSend(raw, ctx) {
  if (!J.writeOf(raw) && !J.selection(raw)) return null;
  return [Array.from(raw), M.areaRequest(STP, 0, devOf(ctx))];
}
function awaitOnSend(raw) {
  if (!isStateRequest(raw)) return null;
  return { answer: (r) => M.locate(r)?.area === STP, ok: () => true, timeout: 5000 };
}

/**
 * A set of messages as Head Library items: each kit, each pattern, the system, the panel state. The messages a
 * complete dump adds go with their kit or pattern: WRITE kit k with kit k; a pattern's selection before it and WRITE
 * pattern after it with the pattern; other selections are "Select pattern and kit".
 */
function libraryItems(msgs) {
  const items = [];
  const by = new Map();
  const add = (key, label, object, m) => {
    let it = by.get(key);
    if (!it) { it = { key, label, object, name: '', msgs: [] }; by.set(key, it); items.push(it); }
    it.msgs.push(m);
  };
  const kitItem = (n, m) => add(`kit${n}`, `Kit ${kitNumber(n)}`, 'kit', m);
  const ptnItem = (n, m) => add(`ptn${n}`, `Pattern ${P.patternLabel(n)}`, 'pattern', m);
  msgs.forEach((m, i) => {
    const l = M.locate(m);
    const sel = J.selection(m);
    const wr = J.writeOf(m);
    const next = msgs[i + 1];
    if (wr) { if (wr.what === 'kit') kitItem(wr.n, m); else ptnItem(wr.n, m); return; }
    if (sel?.what === 'pattern' && next && M.locate(next)?.area === PTN && M.locate(next).n === sel.n) { ptnItem(sel.n, m); return; }
    if (sel) { add('select', 'Select pattern and kit', null, m); return; }
    if (l?.area === KIT) kitItem(l.n, m);
    else if (l?.area === PTN) ptnItem(l.n, m);
    else if (l?.area === SYS) add('sys', 'System', 'system', m);
    else if (l?.area === STP) add('stp', 'Panel state', 'state', m);
    else add('other', isOwn(m) ? 'Other TR-8S messages (tones, commands)' : 'Other messages', null, m);
  });
  for (const it of items) {
    const d = it.object === 'kit' ? fromSyxArea(KIT, it.msgs) : it.object === 'pattern' ? fromSyxArea(PTN, it.msgs) : null;
    if (d) it.name = (it.object === 'kit' ? kitName(d) : PT.patternName(d)).trim();
  }
  return items;
}

const isOwn = (raw) => !!S.parse(raw);

export default {
  coverage: 'Kits (every parameter of the 11 instruments, their tones and INST FX, the kit\'s reverb, delay, MASTER FX, EXT IN, LFO, CTRL, outputs and mutes), pattern settings and steps (the groove Pattern page: velocity, sub steps, probability, ALT, accent, last steps; motion kept and shown as lanes), the system (UTILITY) and the panel state, the Mixer, Play / Stop, the complete dump, Head Library items and a kit translator; Samples: the 400 user sample slots over USB (list, play, edit, export, delete, import of many files at once, put on a kit).',
  credits: 'With ideas and concepts adopted from Roland\'s TR Editor. Thanks to Roland.',
  sysex: { manufacturer: [0x41], model: S.MODEL, deviceIdDefault: S.DEV },
  identity: { family: [0x45, 0x03] },
  // only "TR-8S CTRL" answers SysEx; "TR-8S" is the plain MIDI port
  ports: { input: /TR-8S CTRL/i, output: /TR-8S CTRL/i },
  link,
  linkNeeds: { sysex: 'the USB connection TR-8S CTRL (choose it as input and output)' },
  sds: false,
  isOwn,
  recognise: (raw) => !!M.locate(raw),
  // only the TR-8S's own messages (F0 41 dev 00 00 00 45 ...): an RQ1, or a command (50 00 00 cc); byte 7 alone is the
  // address of a model with a shorter ID (a JP-8080 DT1 has 03 11 there)
  isRequest: (raw) => { const p = S.parse(raw); return !!p && (p.cmd === 0x11 || (p.addr[0] === 0x50 && p.addr[2] === 0)); },
  simulate,
  objects: [kitObject, patternObject, systemObject, stateObject],
  // the sample memory on the status bar, as the K2000 shows its RAM (the unit's own count, commands 21-23)
  connectTasks: [{ label: 'Reading the sample memory', needs: 'sysex', run: readSampleMemory }],
  status,
  groove,
  fullDump, fullDumpPace, afterFullDump, rewriteOnSend, awaitOnSend,
  libraryItems,
  pages: [{
    key: 'samples', label: 'Samples', icon: '∿',
    view: (root, g) => {
      let v = null;
      let gone = false;
      import('./roland-tr-8s-ui.js').then((m) => { if (!gone) v = m.samplesPage(root, g); }).catch((err) => g.error(err, 'Samples page'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  requests: [],
};

export const _test = { link, demoSim, simulate, unit, readSampleMemory, status, readKit, readPattern, readPatternNames, fromSyxArea, notesFromSystem, writePattern, writeKit, afterFullDump, rewriteOnSend, awaitOnSend, libraryItems, fullDump, kitObject, patternObject, systemObject, stateObject, groove, muteParams, readUserTones };
