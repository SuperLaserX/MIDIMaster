// Roland TR-8S (OS 3.00): the editor. Research: docs/devices/roland-tr-8s.md; the sample manager's design:
// intdocs/TR8S_SAMPLES.md. The unit shows two USB MIDI ports: "TR-8S CTRL" carries Roland SysEx (RQ1 / DT1 on the
// parameter map and the block commands 50 00 00 cc: every read and every write); "TR-8S" and the DIN sockets carry
// notes, CC, program change and clock. Pages: Kit (the instruments as one table, the kit's settings, effects and each
// instrument's tone and INST FX, every byte named: roland-tr-8s-params.js), Pattern settings, the groove Pattern and
// Mixer pages (roland-tr-8s-pattern.js), System, Panel state, and Samples (roland-tr-8s-ui.js). The memory areas and
// their SysEx / binary forms: roland-tr-8s-mem.js (generated map: roland-tr-8s-map.js).

import * as S from './roland-tr-8s-samples.js';
import * as M from './roland-tr-8s-mem.js';
import { makeParams } from './roland-tr-8s-params.js';
import { makePattern } from './roland-tr-8s-pattern.js';
import * as J from './roland-tr-8s-jobs.js';
import { keepOf } from '../generic/groove/keep.js';
import { Tr8sSim } from './roland-tr-8s-sim.js';
import { makeTranslators } from './roland-tr-8s-translate.js';
import * as B from './roland-tr-8s-backup.js';
import { panelDraw } from './roland-tr-8s-panel.js';
import { TR8S } from './roland-tr-models.js';
import { padLabel } from './drum-pads.js';
import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { clockScheduler } from '../../core/ui/transport.js';

const { KIT, PTN, SYS, STP } = M;
const devOf = (ctx) => ctx?.deviceId ?? S.DEV;

/**
 * The editor of a model (roland-tr-models.js): the TR-8S here, the TR-6S in roland-tr-6s.js. Each call makes its own
 * pages, its own copy of what was read and its own transfers. The body is not indented (it is the whole module).
 */
export function makeEditor(model = TR8S) {
const N = model.name;
const INSTRUMENTS = model.instruments;
const tones = model.tones;
const P = makeParams(model);
const PT = makePattern(model);
const { kitTranslators, sameFamily } = makeTranslators(model);

/**
 * The TR-8S's plain USB MIDI output ("TR-8S", not "TR-8S CTRL") among the browser's ports, or null. Its sequencer
 * starts only from MIDI Start with clock there (checked on the unit 2026-12-21 with its USB audio recorded: SEQ_START
 * by DT1 sets the panel state but plays nothing; Start on TR-8S CTRL is ignored; Start without clock waits about a
 * bar; TempoSync INT ignores Start).
 */
function plainPort(g) {
  const outs = g?.transport?.access?.outputs;
  if (!outs) return null;
  for (const p of outs.values()) if (model.port.test(p.name) && !/CTRL/i.test(p.name) && p.state !== 'disconnected') return p;
  return null;
}

/**
 * The Panel state picture's START / STOP: MIDI Start and the clock at `bpm` on the plain "TR-8S" port until Stop, the
 * page left (`shown()` false), the device closed or the connection gone; then Stop. stop() also stops a sequencer the
 * unit's own START started (Rx Start/Stop). The Pattern page's Play stops this first (one clock at a time).
 * `back()` (opt-in) runs after Stop, unless stop(g, { back: false }) (the Pattern page's Play, which sets its own tempo).
 */
const runner = {
  sched: null, timer: null, port: null, back: null,
  start(g, bpm, { shown = () => true, now = () => performance.now(), every = 10, back = null } = {}) {
    const port = plainPort(g);
    if (!port) throw new Error(`START needs the ${N}'s other USB port ("${N}"), which is not there.`);
    this.stop();
    this.port = port;
    this.sched = clockScheduler({ now, send: (b, at) => port.send(Uint8Array.from(b), at), bpm }); // at: each clock on time
    this.sched.start('start');
    this.back = back;
    this.timer = setInterval(() => {
      if (g.destroyed || !g.connected || !shown()) { this.stop(); return; }
      this.sched?.pump();
    }, every);
  },
  stop(g = null, { back = true } = {}) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.sched) this.sched.stop(); // Stop (FC) on the port it started on
    else { const port = g ? plainPort(g) : null; port?.send(Uint8Array.from([0xfc])); }
    const after = this.back;
    this.sched = null; this.port = null; this.back = null;
    if (back) after?.();
  },
  get running() { return !!this.sched; },
};

/** What the editor holds besides the objects' data: the kit / pattern edited, names read, the instruments' notes. */
const unit = { kit: 0, pattern: 0, kitNames: null, ptnNames: null, notes: null, channel: 9 };
const notes = () => unit.notes ?? PT.NOTES;

/** What the open port carries (checked on the unit: SysEx is answered on TR-8S CTRL only). */
function link({ input, output } = {}) {
  const name = String(output || input || '');
  if (model.ctrl.test(name)) return { key: 'ctrl', label: `USB (${N} CTRL)`, short: 'USB CTRL', can: ['sysex', 'notes', 'cc', 'pc'], note: `Roland SysEx: every read, the parameters and the samples; notes play here too. ${model.checked ? 'Checked on the unit.' : 'As on the TR-8S; not checked on a unit.'}` };
  if (model.port.test(name)) return { key: 'usb', label: `USB (${N})`, short: 'USB', can: ['notes', 'cc', 'pc'], note: `Notes, CC, program change and clock. ${model.texts.startNote}` };
  return { key: 'din', label: `MIDI (${name || 'DIN'})`, short: 'DIN', can: ['notes', 'cc', 'pc'], note: `The DIN sockets: notes, CC, program change and clock (the MIDI implementation chart). SysEx over DIN is not checked yet, and every reply would come out on ${N} CTRL only.` };
}

// ------------------------------------------------------------------ the simulator (demo, tests)
/** Demo samples for the simulator (made up here: short synthetic hits, the unit ID zeroed). */
function demoSim() {
  const sim = new Tr8sSim({ model });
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
  [[0, S.USER_FIRST], [1, S.USER_FIRST + 1], [INSTRUMENTS.indexOf('CH'), S.USER_FIRST + 2]].forEach(([inst, tone]) => { k[S.INST_TONE_AT + S.INST_STRIDE * inst] = tone & 255; k[S.INST_TONE_AT + S.INST_STRIDE * inst + 1] = tone >> 8; });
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
function quickIo(g) {
  return S.makeIo({ model, send: (b) => g.transport.send(Uint8Array.from(b)), on: (fn) => g.transport.on('sysex', fn) });
}
const io = (api) => { claim(api.g); return api.io ?? quickIo(api.g); };
/** The editor's copy (names, kits, patterns) belongs to one connection: another one (or the demo unit) starts without it. */
function claim(g) {
  if (!g?.entry) return;
  const K = keepOf(g);
  unit.keep = K;
  if (unit.owner === K.data) return;
  if (unit.owner) { unit.ptnData = unit.ptnNames = unit.kitNames = unit.kitData = null; Object.assign(ptnRead, { at: 0, done: 0 }); }
  unit.owner = K.data;
}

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
  tones.user = user;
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
  S.noteMemory(got.slots, got.unit, model.memory);
  api.g?.renderStatus?.();
  return model.memory.summary;
}
/** The status bar's gauges: samples, free memory, deleted samples (details in their titles), and ↻; the patterns
 *  being read (Get all) with ✕ to stop. */
function status(g) {
  if (!(g.connected || g.demo) || !g.can?.('sysex')) return [];
  const out = [];
  if (ptnRead.running) {
    out.push({ key: 'patterns', label: 'Patterns', value: `${ptnRead.done}/${ptnRead.total}`, title: 'Reading every pattern into the editor (Get all). The other pages\' reads go between its steps.' },
      { icon: '✕', title: 'Stop reading the patterns', run: () => stopPatternRead() });
  }
  if (model.memory.summary) {
    out.push(...S.memoryGauges(model.memory.summary, model), {
      icon: '↻', title: 'Read the sample memory again',
      run: (gg) => readSampleMemory({ g: gg, ctx: gg.ctx }).catch((err) => gg.error?.(err, 'Reading the sample memory')),
    });
  }
  return out;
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
  if (!tones.user) await readUserTones(api).catch(() => null);
  const cur = await currentKit(api).catch(() => -1);
  if (!unit.kitNames) {
    const all = await readAllKits(api, cur);
    return all[unit.kit];
  }
  const d = unit.kit === cur ? await M.readArea(x, KIT, cur, { dev: devOf(api.ctx) }) : (await M.readItems(x, KIT, unit.kit, 1, { dev: devOf(api.ctx) }))[0];
  unit.kitNames[unit.kit] = kitName(d);
  return d;
}
/** The 128 kits (one block read; the current one by RQ1): their names for every kit list, their data for the patterns. */
async function readAllKits(api, cur = null) {
  const x = io(api);
  if (cur == null) cur = await currentKit(api).catch(() => -1);
  const all = await M.readItems(x, KIT, 0, 128, { dev: devOf(api.ctx) });
  if (cur >= 0) all[cur] = await M.readArea(x, KIT, cur, { dev: devOf(api.ctx) });
  unit.kitNames = all.map((d) => kitName(d));
  unit.kitData = all;
  api.g?.emit?.('refresh');
  return all;
}
async function readPattern(api, n = unit.pattern) {
  const x = io(api);
  unit.ptnNames ??= new Array(128).fill(null);
  // the current pattern as its edit buffer holds it (RQ1), the others by block (as the current kit: see currentKit)
  const st = await M.readArea(x, STP, 0, { dev: devOf(api.ctx) }).catch(() => null);
  const d = st && st[1] === n ? await M.readArea(x, PTN, n, { dev: devOf(api.ctx), timeout: 3000 }) : (await M.readItems(x, PTN, n, 1, { dev: devOf(api.ctx) }))[0];
  keepPattern(n, d);
  return d;
}
/** The editor's copy of the patterns (Get all, Get, the pages' edits): the Pattern page opens a slot from it. */
function keepPattern(n, d) {
  unit.ptnNames ??= new Array(128).fill(null);
  unit.ptnData ??= new Map();
  unit.ptnData.set(n, d);
  unit.keep?.set(`ptn${n}`, true);
  unit.ptnNames[n] = PT.patternName(d);
  ptnRead.touched?.add(n);
}

// ------------------------------------------------------------------ Get all: every pattern into the editor's copy
// Row 69 (the user: "a Get All for patterns, and if we are connected over USB Ctrl, it should auto-get all"). Not a
// job of the device (one job at a time: the Samples page and the complete dump stay free): a task of its own, two
// patterns per block read (49 KB, about half a second), each its own turn of the TR-8S queue (M.serial), so the other
// pages' reads go between them; it waits while a job runs, stops at once with ✕ (status bar) or Stop (Pattern page).
// The kit names come first (the Kit lists of the pattern pages), the current pattern last, as its edit buffer holds it.
const PTN_CHUNK = 2;
const ptnRead = { running: false, done: 0, total: 128, at: 0, stop: null, finished: null, touched: null, error: null };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Start reading every pattern (one run at a time); resolves when it is over. auto: started on connect (no toast). */
function startPatternRead(g, { auto = false } = {}) {
  if (ptnRead.running) return ptnRead.finished;
  if (!g?.transport || !(g.connected || g.demo)) return Promise.resolve(null);
  claim(g);
  const ac = new AbortController();
  const offs = [g.on?.('destroyed', () => ac.abort())];
  Object.assign(ptnRead, { running: true, done: 0, stop: () => ac.abort(), touched: new Set(), error: null });
  const signal = ac.signal;
  const x = S.makeIo({ model, send: (b) => g.transport.send(Uint8Array.from(b)), on: (fn) => g.transport.on('sysex', fn), signal });
  const api = { g, io: x, ctx: g.ctx };
  const dev = devOf(g.ctx);
  const progress = () => { g.renderStatus?.(); g.emit?.('groove-batch'); };
  const gone = () => signal.aborted || g.destroyed || !(g.connected || g.demo);
  // a job (a transfer of the Samples page, the complete dump) has the unit: wait for it
  const free = async () => { while (g.job && !gone()) await sleep(250); return !gone(); };
  const t0 = Date.now();
  progress();
  ptnRead.finished = (async () => {
    try {
      if (!unit.kitNames && await free()) await readAllKits(api).catch(() => null);
      for (let n = 0; n < 128; n += PTN_CHUNK) {
        if (!(await free())) break;
        const count = Math.min(PTN_CHUNK, 128 - n);
        const items = await M.readItems(x, PTN, n, count, { dev });
        // a pattern the pages read or sent while this ran is newer than the memory
        items.forEach((d, k) => { if (!ptnRead.touched.has(n + k)) keepPattern(n + k, d); });
        ptnRead.done = n + count;
        progress();
      }
      if (!gone() && ptnRead.done >= 128 && await free()) {
        // the current pattern as its edit buffer holds it (block reads give the pattern's memory)
        const st = await M.readArea(x, STP, 0, { dev }).catch(() => null);
        if (st) keepPattern(st[1], await M.readArea(x, PTN, st[1], { dev, timeout: 3000 }));
        ptnRead.at = Date.now();
      }
    } catch (err) {
      if (!gone()) { ptnRead.error = err; if (!auto) g.error?.(err, 'Get all patterns'); }
    } finally {
      const all = ptnRead.done >= 128 && !ptnRead.error && !signal.aborted;
      ptnRead.running = false;
      ptnRead.stop = null;
      for (const off of offs) off?.();
      g.renderStatus?.();
      if (!g.destroyed) {
        g.emit?.('refresh');
        g.emit?.('groove-batch', { reload: true });
        if (all) toast(`${g.entry?.model ?? `${N}`}: the 128 patterns read (${Math.round((Date.now() - t0) / 1000)} s)`, 'good', auto ? 3000 : 5000);
        else if (signal.aborted && !auto) toast(`Get all stopped after ${ptnRead.done} patterns`, 'warn');
      }
    }
    return ptnRead.done;
  })();
  return ptnRead.finished;
}
/** Stop Get all (between two of its reads: at most about half a second). */
function stopPatternRead() { ptnRead.stop?.(); }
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
      const t = setTimeout(() => { off(); reject(new Error(`the ${N} did not answer (check that input and output are ${N} CTRL)`)); }, 1500);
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
  const note = (i) => M.getField(d, at + 4 + 2 * i, 'n2');
  const inst = INSTRUMENTS.map((_, i) => note(i));
  const ok = inst.every((v) => v < 128) && new Set(inst).size === inst.length;
  if (!ok) return null;
  const trig = note(22);
  return model.trigger ? [...inst, trig < 128 && !inst.includes(trig) ? trig : 0] : inst;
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
  const kind = (t) => P.toneKind(t, tones.user);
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
/** A kit or pattern list as number + name (the names read; row 69: the Pattern page's Kit list showed numbers only). */
function named(params, key, options, from = 0) {
  const p = params.find((x) => x.key === key);
  if (!p) throw new Error(`${N}: no parameter ${key}`);
  const first = from ? p.options.filter(([v]) => v === 0) : []; // LAST (Start Kit / Start Ptn)
  p.dynamic = () => ({ options: [...first, ...options().map(([v, t]) => [v + from, t])] });
}

// The Mixer's tone lists: the tone's name without its number ("808 Bass2", the user: "0002 808..." was cut off in the
// narrow strip); the number and name are the list's tooltip (optionTitle, groove-mixer.js). A parameter of its own (not
// shown on the Kit page) over the same bytes as Tone: it reads, sets and sends as Tone does.
const mixerToneParams = INSTRUMENTS.map((x, i) => {
  const tone = kitParams.find((p) => p.key === `inst[${i}].INST TONE`);
  return {
    ...tone, key: `inst[${i}].mixerTone`, label: 'Tone (mixer)', hidden: true, generator: false, sendKey: tone.key,
    help: `${x}'s tone, for the Mixer (its name; the number in the tooltip)`,
    dynamic: () => ({ options: P.toneOptions(tones.user).map(([t, l]) => [t, mixerToneLabel(t, l)]) }),
    optionTitle: (t) => `${x}: ${M.toneLabel(t, tones.user)}`,
    set: (d, v) => tone.set(d, v),
    send: (v, ctx, d, from) => tone.send(v, ctx, d, from),
  };
});
const mixerLabels = new Map();
/** "0002 808 Bass2" -> "808 Bass2" (cached: 1024 tones). */
function mixerToneLabel(t, label) {
  let c = mixerLabels.get(label);
  if (!c) {
    const m = /^(\d{4}) (.+)$/.exec(label);
    c = m ? m[2] : label;
    mixerLabels.set(label, c);
  }
  return c;
}

// The Kit's Output card: two buttons (row 69). The unit has MIX OUT, six mono ASSIGN outs (1-6) and three stereo pairs
// (A-C: 1+2, 3+4, 5+6). In order: BD 1, SD 2, the toms 3, RS and HC 4 (the hand percussion), CH and OH 5 (the hats),
// CC and RC 6 (the cymbals); EXT IN stays on MIX.
const ASSIGN_ORDER = [1, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6];
const OUT_KEYS = INSTRUMENTS.map((_, i) => `kitOut.INST${String(i + 1).padStart(2, '0')} OUT`);
const OUT_TITLE = 'With ASSIGN OUT Mode NORMAL or BOOST (System page, ASSIGN OUT 1-6; TRIGGER makes a jack a trigger out). With USB Audio ASGN they also come over USB (IN 1-6).';
function outputButtons({ prev, set }) {
  if (prev) return prev;
  const all = (vals) => { OUT_KEYS.forEach((k, i) => set(k, vals[i])); set('kitOut.EXT IN OUT', 0); };
  return h('div.row', { style: { gap: '6px', marginBottom: '6px' } },
    h('button.btn.small', { title: `Every instrument and EXT IN to MIX OUT. ${OUT_TITLE}`, onclick: () => all(OUT_KEYS.map(() => 0)) }, 'All to MIX'),
    h('button.btn.small', { title: `BD ASSIGN 1, SD 2, LT MT HT 3, RS HC 4, CH OH 5 (the hats), CC RC 6 (the cymbals); EXT IN on MIX. ${OUT_TITLE}`, onclick: () => all(ASSIGN_ORDER) }, 'Assign in order'));
}

const kitObject = {
  key: 'kit', page: 'Kit', icon: '◫', label: 'Kit', size: KIT.size, needs: 'sysex', cols: 3,
  init: () => M.areaDefaults(KIT),
  params: [...kitParams, ...muteParams, ...mixerToneParams],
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
    ...(model.outputs ? [['Output', { draw: outputButtons }]] : []),
    ...(model.extIn ? [] : [['EXT IN', { note: `The ${N} has no EXT IN jacks. Its kits keep these values, and the maker's editor shows them.` }]]),
    ['Reserved', { table: true, note: 'Reserved by the OS: kept as read.' }],
    ['MASTER FX: unused bytes', { table: true }],
    ...INSTRUMENTS.flatMap((x) => [[`${x}: unused tone bytes`, { table: true, note: 'Bytes of the tone parameter area the current tone does not use (the unit keeps them).' }], [`${x} INST FX: unused bytes`, { table: true }], [`${x}: reserved`, { table: true }]]),
  ]),
  layout: [
    ...['Kit', ...(model.outputs ? ['Output'] : []), 'Mute', 'CTRL', 'Instrument groups', 'Color', 'EXT IN', 'LFO', 'Reverb', 'Delay', 'MASTER FX', 'MASTER FX: unused bytes'].map((group) => ({ group })),
    ...INSTRUMENTS.flatMap((x) => [x, `${x} LFO`, `${x} tone`, `${x} INST FX`, `${x}: unused tone bytes`, `${x} INST FX: unused bytes`, `${x}: reserved`].map((group) => ({ group, wide: /unused|reserved/.test(group) }))),
    { group: 'Reserved', wide: true },
  ],
  kit: {
    section: 'inst', label: 'Instruments', keepOrder: true,
    maps: (d) => [{
      key: 'kit', label: `Kit ${kitNumber(unit.kit)}`, title: 'The kit this page edits',
      kit: {
        label: kitName(d), title: `The ${INSTRUMENTS.length} instruments: their tone and settings (each instrument's own tab has its tone parameters and INST FX)`,
        notes: INSTRUMENTS.map((x, i) => {
          const t = P.instTone(d, i);
          const k = P.toneKind(t, tones.user);
          const lbl = padLabel(x, '', M.toneInfo(t, tones.user).name || M.toneLabel(t, tones.user));
          return { note: notes()[i], label: lbl.label, title: `${x}: tone ${M.toneLabel(t, tones.user)} (${k.label})` };
        }),
      },
    }],
    columns: [...KIT_COLUMNS.map(([key, label]) => ({ key, label })), { key: 'fx', label: 'INST FX' }, ...(model.outputs ? [{ key: 'out', label: 'Output' }] : []), { key: 'mute', label: 'Mute' }],
    param: (_m, col, note) => {
      const i = notes().indexOf(note);
      if (i < 0 || i >= INSTRUMENTS.length) return null;
      const c = KIT_COLUMNS.find(([k]) => k === col);
      if (c) return kitParams.find((p) => p.key === kitKey(i, c[2]));
      if (col === 'fx') return kitParams.find((p) => p.key === `instFx[${i}].Type`);
      if (col === 'out') return kitParams.find((p) => p.key === `kitOut.INST${String(i + 1).padStart(2, '0')} OUT`);
      if (col === 'mute') return kitParams.find((p) => p.key === `kitRef.KIT REF${i + 1 < 10 ? ' ' : ''}${i + 1}`);
      return null;
    },
    channel: () => unit.channel,
    playTitle: `Play an instrument on the ${N} when its name is clicked (its note on the Pattern channel)`,
    note: `Edits go to the ${N} at once (its working memory). Write kit saves the kit; until then the unit keeps them until it is turned off.`,
  },
  multi: {
    page: false, label: 'Instruments', count: INSTRUMENTS.length, section: (i) => `i${i}`, partLabel: (i) => INSTRUMENTS[i],
    columns: [
      { label: 'Tone', params: ['Tone (mixer)'], role: 'patch' }, { label: 'Tune', params: ['Tune'] }, { label: 'Decay', params: ['Decay'] },
      { label: 'Reverb', params: ['ReverbSend'], role: 'send' }, { label: 'Delay', params: ['DelaySend'], role: 'send' },
      { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Mute', params: ['Mute'], role: 'mute' },
    ],
  },
  actions: [
    { label: 'Write kit', needs: 'sysex', title: `Save the kit on the ${N} (WRITE: what the page edited stays after power off). The current kit and pattern stay as they were`, run: (api) => writeKit(api, unit.kit) },
    { label: `Select on the ${N}`, needs: 'sysex', title: 'Make this kit the current kit on the unit (the pads and the sequencer play it)', run: (api) => api.send(J.selectKit(unit.kit, devOf(api.ctx))) },
  ],
  sendAll: { memory: false, label: 'Send kit', needs: 'sysex', title: 'Send the whole kit into the kit selected above (working memory: Write kit saves it)', build: (d, ctx) => M.areaDt1s(KIT, unit.kit, d, devOf(ctx)) },
  toSyx: (d, ctx) => M.areaDt1s(KIT, unit.kit, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(KIT, msgs),
  toCommon: KIT_TR.toCommon,
  fromCommon: KIT_TR.fromCommon,
  note: 'A kit: the instruments as one table, then the kit\'s own settings, the effects and each instrument\'s tone parameters and INST FX. The tone parameters follow the tone (sample, ACB, FM or model); the bytes a tone does not use are listed under it.',
};

const ptnParams = P.patternParams();
named(ptnParams, 'ptn.KIT REFFERENCE', kitOptions, 1);
// the Pattern settings cards: the scatter's 16 depths as sliders, 1-8 and 9-16 side by side (a wide card's two
// columns), its Type and Depth under them (row 69); the steps are not shown
const PTN_GROUPS = ['Pattern', 'Per instrument', 'Scatter', 'Fill in', 'Reserved'];
const scatterDepths = ptnParams.filter((p) => /^ptn\.SCATTER DEPTH STEP/.test(p.key)).map((p) => p.key);
const ptnLayout = PTN_GROUPS.map((group) => (group === 'Scatter'
  ? { group, wide: true, rows: [{ label: 'Depth 1-8', keys: scatterDepths.slice(0, 8) }, { label: 'Depth 9-16', keys: scatterDepths.slice(8) }, { label: '', keys: ['ptn.SCATTER TYPE', 'ptn.SCATTER DEPTH'] }] }
  : { group, wide: group === 'Reserved' }));
const patternObject = {
  key: 'pattern', page: 'Pattern settings', icon: '▤', label: 'Pattern', size: PTN.size, needs: 'sysex', cols: 3,
  init: () => M.areaDefaults(PTN),
  params: ptnParams,
  fetch: async (api) => {
    // the kit names for the Kit list (once: one block read, about 1.5 s)
    if (!unit.kitNames) await readAllKits(api).catch(() => null);
    return readPattern(api);
  },
  // the page's edits go into the editor's copy too (the Pattern page opens the slot from it)
  sendParam: (p, v, d, ctx) => { if (unit.ptnData?.has(unit.pattern)) keepPattern(unit.pattern, Uint8Array.from(d)); return M.dt1For(PTN, unit.pattern, d, p.offset, p.nibbles || p.size || 1, devOf(ctx)); },
  nameField: P.nameFieldAt(0, 'Name', (offset, n, d, ctx) => M.dt1For(PTN, unit.pattern, d, offset, n, devOf(ctx))),
  name: PT.patternName,
  target: { label: 'Pattern', title: 'Which of the 128 patterns the page edits', options: ptnOptions, value: () => unit.pattern, set: (v) => { unit.pattern = Number(v); } },
  groupInfo: { Reserved: { table: true } },
  layout: ptnLayout,
  actions: [
    { label: 'Write pattern', needs: 'sysex', title: `Save the pattern on the ${N} (WRITE: what the pages edited stays after power off). The unit saves the current pattern, so the editor selects it for the moment and puts the current pattern and kit back`, run: (api) => writePattern(api, unit.pattern) },
    { label: 'Get all patterns', needs: 'sysex', title: 'Read every pattern into the editor (names for the lists; the Pattern page opens them without Get). About 30 s in the background; ✕ on the status bar stops it', run: (api) => { startPatternRead(api.g); } },
  ],
  sendAll: { memory: false, label: 'Send pattern', needs: 'sysex', title: 'Send the whole pattern (settings and steps) into the pattern selected above (working memory: Write pattern saves it)', build: (d, ctx) => M.areaDt1s(PTN, unit.pattern, d, devOf(ctx)) },
  toSyx: (d, ctx) => M.areaDt1s(PTN, unit.pattern, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(PTN, msgs),
  ...sameFamily('pattern', 'Pattern', () => M.areaDefaults(PTN)),
  note: 'The pattern\'s settings (tempo, kit, scale, shuffle, last steps, scatter, fill-in). Its steps are on the Pattern page.',
};

/** WRITE pattern n (roland-tr-8s-jobs.js writePattern: selected for the moment; the current pattern and kit put back). */
async function writePattern(api, n) {
  await M.serial(() => J.writePattern(io(api), n, { dev: devOf(api.ctx) }));
  api.toast(`Pattern ${P.patternLabel(n)} written on the ${N}`, 'good');
}
/** WRITE kit k; the current kit and the current pattern's kit are put back (WRITE kit changes both). */
async function writeKit(api, k) {
  await M.serial(() => J.writeKit(io(api), k, { dev: devOf(api.ctx) }));
  api.toast(`Kit ${kitNumber(k)} written on the ${N}`, 'good');
}

const sysParams = P.systemParams();
named(sysParams, 'sysGeneral.Start Kit', kitOptions, 1);
named(sysParams, 'sysGeneral.Start Ptn', ptnOptions, 1);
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
  groupInfo: { Reserved: { table: true }, [P.HIDDEN_GROUP]: { note: model.texts.hiddenNote } },
  toSyx: (d, ctx) => M.areaDt1s(SYS, 0, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(SYS, msgs),
  note: model.texts.saveSystem,
};

const stateParams = P.stateParams();
named(stateParams, 'stp.KIT_NUM', kitOptions);
named(stateParams, 'stp.PTN_NUM', ptnOptions);
named(stateParams, 'stp.NEXT_PTN_NUM', ptnOptions);
const stateObject = {
  key: 'state', page: 'Panel state', icon: '◉', label: 'Panel state', size: STP.size, needs: 'sysex', cols: 4,
  init: () => M.areaDefaults(STP),
  params: stateParams,
  // the panel drawn from the data (row 69): kit, pattern, tempo, knobs, mutes, steps; the values stay below as controls
  groupInfo: { 'Panel state': { draw: (a) => panelDraw({ ...a, unit, model, kitName: (k) => unit.kitNames?.[k] ?? '', ptnName: (n) => unit.ptnNames?.[n] ?? '', run: (on) => runFromPanel(a.g, on) }), wide: true } },
  fetch: async (api) => {
    const d = await M.readArea(io(api), STP, 0, { dev: devOf(api.ctx) });
    unit.mute = M.getField(d, 0x0c, 'n4');
    // the kit names for the picture's screen and the kit lists (once)
    if (!unit.kitNames) await readAllKits(api).catch(() => null);
    return d;
  },
  sendParam: paramDt1(STP, () => 0),
  actions: [{ label: 'Live', needs: 'sysex', title: 'Read the panel state every second, so the picture follows the unit (press again to stop; it stops when you leave the page)', run: (api) => toggleLive(api.g) }],
  toSyx: (d, ctx) => M.areaDt1s(STP, 0, d, devOf(ctx)).flat(),
  fromSyx: (msgs) => fromSyxArea(STP, msgs),
  ...sameFamily('state', 'Panel state', () => M.areaDefaults(STP)),
  note: 'What the panel is doing now: the current kit and pattern, mutes, tempo, the knobs. Most values are the unit\'s own working state (not settings); the editor uses Kit, Pattern, Mute, Solo and the tempo.',
};

/** Live (Panel state page): the panel state read every second while the page shows it; the page redraws on a change. */
const panelShown = () => typeof document === 'undefined' || !!document.querySelector?.('.tr8s-panel');

/** The panel state read once; the page redraws on a change. */
async function readPanelOnce(g) {
  if (g.destroyed || !g.connected || g.job) return;
  try {
    const d = await M.readArea(quickIo(g), STP, 0, { dev: devOf(g.ctx) });
    unit.mute = M.getField(d, 0x0c, 'n4');
    const was = g.objectData?.state;
    if (!was || was.length !== d.length || was.some((x, i) => x !== d[i])) g.setObjectData?.('state', d);
  } catch { /* no answer this time */ }
}

const CUR_TEMPO = 57; // the panel state's CUR TEMPO (n4, tenths of a BPM)

/** CUR TEMPO written to the unit (after a run: with the clock the unit takes the tempo it measured as its own). */
function tempoBack(g, tenths, wait = 150) {
  setTimeout(() => {
    if (g.destroyed || !g.connected) return;
    const d = new Uint8Array(STP.size);
    M.setField(d, CUR_TEMPO, 'n4', tenths);
    for (const m of M.dt1For(STP, 0, d, CUR_TEMPO, 4, devOf(g.ctx))) g.client.send(Uint8Array.from(m)).catch?.(() => {});
  }, wait);
}

/**
 * The picture's START / STOP (runner: MIDI Start and clock on the "TR-8S" port), then the panel state read again.
 * START reads the unit's tempo first (the picture may show data not read yet: CUR TEMPO's default is 40.0, and a
 * START at it was heard on the unit 2026-12-21) and plays at it; after Stop that tempo is written back, as the unit
 * keeps the tempo it measured from the clock (139.9 for 140.0, read on the unit), so START / STOP leave it as it was.
 */
async function runFromPanel(g, on) {
  if (!g?.connected) { toast(`Connect the ${N} first.`, 'warn'); return; }
  try {
    if (on) {
      const d = await M.readArea(quickIo(g), STP, 0, { dev: devOf(g.ctx) });
      const tenths = M.getField(d, CUR_TEMPO, 'n4');
      runner.start(g, tenths / 10, { shown: panelShown, back: () => tempoBack(g, tenths) });
    } else runner.stop(g);
  } catch (err) { toast(`START: ${err.message}`, 'warn', 6000); return; }
  setTimeout(() => readPanelOnce(g), 300);
}

function toggleLive(g) {
  if (unit.live) { clearInterval(unit.live); unit.live = null; g.emit?.('object', 'state'); return; }
  let busy = false;
  const tick = async () => {
    if (g.destroyed || !g.connected || !panelShown()) { clearInterval(unit.live); unit.live = null; return; }
    if (busy || g.job) return;
    busy = true;
    try { await readPanelOnce(g); } finally { busy = false; }
  };
  unit.live = setInterval(tick, 1000);
  g.emit?.('object', 'state');
  tick();
}

// ------------------------------------------------------------------ the groove pages: patterns, mixer, transport
const PATTERN_BANKS = M.VARIATIONS.map((x, v) => [v, `Variation ${x}`]);
let turn = 0; // (the pattern chosen last)
/** The unit goes to pattern i. The one it has stays as it is: with Ptn Lock on, a new selection would load the saved one. */
async function showOnUnit(api, i) {
  const mine = ++turn;
  let st = null;
  try { st = await M.readArea(io(api), STP, 0, { dev: devOf(api.ctx) }); } catch (err) { if (err?.cancelled) throw err; } // (no answer: selected in any case)
  if (mine === turn && st?.[1] !== i) await api.g.client.send(Uint8Array.from(J.selectPattern(i, devOf(api.ctx))));
}
const groove = {
  pages: ['pattern', 'mixer'],
  ppq: 4,
  parts: [{ key: 'TR', label: `${N}`, kind: 'drum', channel: 9 }],
  // the rows: the instruments at their notes (system Inst Note) and TRIGGER, named by the tones of the kit the Kit
  // page holds
  kits: async (_kit, api) => {
    const d = api?.g?.objectData?.kit ?? null;
    return {
      key: 'current', label: d ? `Kit ${kitNumber(unit.kit)} ${kitName(d)}` : 'The current kit',
      map: PT.TRACKS.map((x, i) => {
        const sound = i < INSTRUMENTS.length && d ? M.toneInfo(P.instTone(d, i), tones.user).name : '';
        return { note: notes()[i], pad: x, sound, label: padLabel(x, '', sound).label };
      }),
    };
  },
  patterns: {
    label: 'Pattern', banks: PATTERN_BANKS, count: 128,
    slotLabel: (_bank, i) => `${P.patternLabel(i)}${unit.ptnNames?.[i] ? ` ${unit.ptnNames[i]}` : ''}`,
    read: async (api, bank, i) => {
      const d = await readPattern(api, i);
      return PT.toModel(d, bank, { notes: notes(), channel: unit.channel });
    },
    // the page opens on the pattern that the unit has, and reads one that the copy does not have yet (a read changes nothing)
    autoRead: 'tr8s-pattern', autoKey: (_bank, i) => i,
    current: async (api) => ({ index: (await M.readArea(io(api), STP, 0, { dev: devOf(api.ctx) }))[1] }),
    age: (api, _bank, i) => { claim(api.g); return keepOf(api.g).age(`ptn${i}`); },
    play: async (api, _bank, i, { start = false, playing = false } = {}) => {
      if (start || !playing) return; // (Start selects it: transport.ready)
      await showOnUnit(api, i);
    },
    // a slot opens from the editor's copy (Get all, Get, the pages' edits); Get reads it again
    open: (api, bank, i) => { claim(api?.g); const d = unit.ptnData?.get(i); return d ? PT.toModel(d, bank, { notes: notes(), channel: unit.channel }) : null; },
    write: async (api, bank, i, pattern) => {
      const base = unit.ptnData?.get(i) ?? (await readPattern(api, i));
      // a new CTRL / DELAY TIME / MASTER FX DEPTH point takes its mark from the pattern's kit (read only then)
      const fresh = pattern.events.some((e) => /^m\d+\.2$/.test(e.ctl ?? '') && !(e.asg >= 1));
      const kit = fresh ? await patternKit(api, base).catch(() => null) : null;
      const d = PT.fromModel(pattern, base, bank, { notes: notes(), motionTargets: kit ? PT.motionTargets(kit) : null });
      keepPattern(i, d);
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
    note: () => `Send puts the variation into the ${N}'s working memory; Write pattern (Pattern settings page) saves it.`,
  },
  // Get all (row 69): every pattern into the editor's copy, in the background (startPatternRead); on connect over
  // TR-8S CTRL it starts by itself. Edits are not kept here: the page's Send sends a pattern as before.
  batch: {
    refresh: (api) => { if (ptnRead.running) stopPatternRead(); else startPatternRead(api.g); },
    get refreshLabel() { return ptnRead.running ? `Stop (${ptnRead.done}/128)` : 'Get all'; },
    get refreshTitle() { return ptnRead.running ? 'Stop reading the patterns' : 'Read every pattern into the editor (about 30 s, in the background): a slot then opens without Get'; },
    age: () => (ptnRead.at && !ptnRead.running ? { text: `All read ${new Date(ptnRead.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${[...(unit.keep?.items.values() ?? [])].some((x) => x.old) ? ', may be out of date' : ''}`, title: 'The editor holds every pattern as read then (and your sends since). Get reads the slot shown again.' } : null),
    empty: () => (ptnRead.running ? `Reading the patterns ${ptnRead.done}/128` : ptnRead.at ? '' : unit.ptnData?.size ? `${unit.ptnData.size} of 128 patterns read` : 'Patterns not read yet'),
  },
  mixer: { object: 'kit', label: (i) => INSTRUMENTS[i] },
  transport: {
    tempo: { min: 40, max: 300, step: 0.1 }, needs: 'sysex',
    // Start / Stop and the clock go on the plain "TR-8S" port (plainPort); the scheduler sends them with every Play
    port: (g) => plainPort(g),
    ready: async (api) => {
      if (!plainPort(api.g)) throw new Error(`Play needs the ${N}'s other USB port ("${N}"), which is not there.`);
      if (runner.running) runner.stop(api.g, { back: false }); // the Panel state's START left running: one clock at a time (Play sets its own tempo)
      // every Start of a groove page: the pattern the page shows is selected first (PTN_NUM over TR-8S CTRL)
      const st = api.g.grooveState?.pattern;
      if (st?.index != null) await showOnUnit(api, st.index & 127);
      return true;
    },
    clock: 'always',
    note: `Play starts the ${N} on this pattern at the tempo here: MIDI Start and clock on its "${N}" port. Keep its TempoSync on AUTO.`,
  },
  // perStep (row 66, automation.js): a step without motion plays the knob's own value; repeats on steps are kept
  motion: { perStep: true, controls: [{ key: 'accent', label: 'Accent', min: 0, max: 2, format: (v) => ['---', 'weak', 'ACCENT'][v] ?? String(v) }, ...PT.motionControls()] },
  // row 66 (groove-record.js): live recording of the pads, TR-REC with the ACCENT track, the tracker with step entry
  record: { live: true, trRec: { accent: { ctl: 'accent', label: 'ACCENT', levels: [[1, 'weak'], [2, 'ACCENT']] } }, tracker: true },
};

// ------------------------------------------------------------------ complete dump, Head Library
const bytesOf = (got, area, n) => got.reduce((t, m) => { const l = M.locate(m); return t + (l?.area === area && l.n === n ? l.data.length : 0); }, 0);
const baseFullDump = [
  { label: 'System', bytes: (ctx) => M.areaRequest(SYS, 0, devOf(ctx)), expect: (got) => bytesOf(got, SYS, 0) >= M.areaBytes(SYS), timeout: 2000, quiet: 400, seconds: 0.3, accept: (raw) => M.locate(raw)?.area === SYS },
  ...Array.from({ length: 128 }, (_, k) => ({ label: `Kit ${kitNumber(k)}`, group: 'the 128 kits', entry: 'Kits 001-128', bytes: (ctx) => M.areaRequest(KIT, k, devOf(ctx)), expect: (got) => bytesOf(got, KIT, k) >= M.areaBytes(KIT), timeout: 2000, quiet: 400, seconds: 0.15, accept: (raw) => { const l = M.locate(raw); return l?.area === KIT && l.n === k; } })),
  ...Array.from({ length: 128 }, (_, n) => ({ label: `Pattern ${P.patternLabel(n)}`, group: 'the 128 patterns', entry: 'Patterns 1-01 - 8-16', bytes: (ctx) => M.areaRequest(PTN, n, devOf(ctx)), expect: (got) => bytesOf(got, PTN, n) >= M.areaBytes(PTN), timeout: 3000, quiet: 600, seconds: 0.55, accept: (raw) => { const l = M.locate(raw); return l?.area === PTN && l.n === n; } })),
  // the current pattern and kit, selected again at the end when the dump is sent back (afterFullDump)
  { label: 'Current pattern and kit', bytes: (ctx) => M.areaRequest(STP, 0, devOf(ctx)), expect: (got) => bytesOf(got, STP, 0) >= M.areaBytes(STP), timeout: 2000, quiet: 400, seconds: 0.1, accept: (raw) => M.locate(raw)?.area === STP },
];
/** The complete dump: system, kits, patterns, the current pattern and kit, then the user samples' audio (row 69; one
 *  checkbox, read as the sample memory was last read: the Complete dump button reads it first). */
const fullDumpSteps = () => [...baseFullDump, ...B.sampleSteps(model.memory.slots, devOf)];
const fullDumpPace = `Kits take about 19 s, patterns about 71 s (each pattern is 49 KB of SysEx), the samples about 10 s a MiB. The samples become an entry of their own (User samples: a ZIP of WAVs and their settings), which Send to the ${N} puts back.`;

/**
 * Complete dump (librarian.js def.completeDump): needs TR-8S CTRL; stops Get all, reads the sample memory (the dialog
 * offers the samples with their count and size), runs the usual dump and saves the samples it read as one entry next
 * to the dump's (same time), when the dump was saved.
 */
let samplesRead = null;
async function completeDump(g, { standard }) {
  if (!g.connected && !g.demo) { toast('Select the MIDI ports on the Connect page first.', 'warn'); return; }
  if (!g.can?.('sysex')) { toast(g.cannot?.('sysex') || `The complete dump needs ${N} CTRL (USB) as input and output.`, 'warn', 6000); return; }
  stopPatternRead();
  await ptnRead.finished?.catch?.(() => null);
  await readSampleMemory({ g, ctx: g.ctx }).catch((err) => toast(`The sample list could not be read (${err.message}): the dump goes without the samples.`, 'warn', 8000));
  samplesRead = null;
  const t0 = Date.now();
  await standard();
  const job = g.job;
  if (job?.kind !== 'dump') return; // the dialog was cancelled
  await job.finished;
  const got = samplesRead;
  samplesRead = null;
  if (!got?.list.length || g.destroyed) return;
  try {
    const lib = g.host.library;
    const dumped = (await lib.list(g.entry.id)).filter((e) => e.kind !== B.KIND && e.created >= t0);
    if (!dumped.length) return; // cancelled: nothing saved
    const e = B.samplesEntry(got.list, { model: g.entry.model, when: new Date(dumped[0].created).toLocaleString() });
    await lib.put({ device: g.entry.id, created: Math.min(...dumped.map((x) => x.created)), name: e.name, bytes: e.bytes, kind: B.KIND, notes: e.notes });
    toast(`${g.entry.model}: ${e.count} sample${e.count === 1 ? '' : 's'} saved with the dump (${(e.size / 1048576).toFixed(1)} MiB)${got.missing ? `; ${got.missing} could not be read` : ''}.`, got.missing ? 'warn' : 'good', 8000);
    g.emit('library');
  } catch (err) { g.error?.(err, 'Saving the samples'); }
}

/** "Send to the TR-8S" on a samples entry: what is not on the unit goes back (its own slot when free), as a job. */
async function sendSamplesEntry(api, entry) {
  const g = api.g;
  const list = await B.readEntry(entry.bytes);
  const x = quickIo(g);
  const dev = devOf(g.ctx);
  const slots = await M.serial(() => S.readUserSlots(x, { dev }));
  const count = model.checked ? null : await M.serial(() => S.readUnitCounts(x, { dev })).catch(() => null);
  const why = S.layoutProblem(slots, count, model);
  if (why) { toast(why, 'bad', 10000); return; }
  const rp = B.restorePlan(list, slots);
  const bad = rp.rows.filter((r) => r.row.problem);
  const n = rp.plan.count;
  const lines = [
    `${n} sample${n === 1 ? '' : 's'} to put on the ${N} (${(rp.plan.bytes / 1048576).toFixed(1)} MiB, about ${Math.max(1, Math.round(rp.plan.bytes / 60000))} s).`,
    rp.skipped.length ? `${rp.skipped.length} already there (skipped).` : '',
    rp.moved.length ? `Their own slot is taken, so these go elsewhere (kits that used them play another sound): ${rp.moved.map((m) => `${m.sample.number} ${m.sample.name} -> ${S.toneLabel(m.tone)}`).join(', ')}.` : '',
    bad.length ? `Left out: ${bad.map((r) => `${r.sample.number} ${r.sample.name} (${r.row.problem})`).join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  if (!n) { toast(rp.skipped.length ? `Every sample of this backup is on the ${N} already.` : lines, rp.skipped.length ? 'good' : 'warn', 8000); return; }
  if (!(await confirmDialog('Send the samples', lines, 'Send'))) return;
  const { startTransfer } = await import('../generic/dumpjob.js');
  stopPatternRead();
  const done = await M.serial(() => startTransfer(g, { title: 'Putting the samples back', run: (jio) => B.restore(S.ioForJob(g, jio, model), rp, slots, { dev }) }));
  if (!done) return;
  await readSampleMemory({ g, ctx: g.ctx }).catch(() => null);
  tones.user = null; // the tone lists read the names again
  g.emit?.('refresh');
  toast(`${done.length} sample${done.length === 1 ? '' : 's'} put back on the ${N}${rp.moved.length ? ` (${rp.moved.length} in other slots)` : ''}.`, 'good', 8000);
}
const files = [{
  kind: B.KIND, label: `${N} samples`, accept: '.zip', ext: '.zip',
  identify: (bytes, fileName) => (B.looksLikeBackup(bytes) ? { name: String(fileName || '').replace(/\.zip$/i, '') || 'User samples', notes: `${N} user samples (imported from ${fileName})` } : null),
  actions: [{ label: `Send to the ${N}...`, needs: 'sysex', title: `Put the samples on the ${N} (each into its own slot when free; the ones already there are skipped)`, run: sendSamplesEntry }],
}];

/**
 * After a complete dump, so that sending it back saves everything: a WRITE after each kit (WRITE kit selects the kit it
 * saves); each pattern selected before its data (it then goes into the edit buffer, which WRITE pattern saves) and a
 * WRITE after it; at the end the pattern and kit that were current when the dump was made are selected again (not the
 * rest of the panel state: tempo, mutes, knobs). WRITE kit also makes the saved kit the current pattern's kit (in its
 * working copy): the patterns sent after the kits, or a later selection of a pattern, set that right again.
 */
function afterFullDump({ results, ctx }) {
  const dev = devOf(ctx);
  // the samples' audio: one entry of their own (completeDump saves it), not SysEx to send back
  const list = [];
  let missing = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    const s = results[i].step?.sample;
    if (!s) continue;
    const audio = B.audioOf(results[i].messages, S.audioBytes(s.record));
    if (audio) list.unshift({ slot: s, audio }); else missing++;
    results.splice(i, 1);
  }
  samplesRead = { list, missing };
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
    else add('other', isOwn(m) ? `Other ${N} messages (tones, commands)` : 'Other messages', null, m);
  });
  for (const it of items) {
    const d = it.object === 'kit' ? fromSyxArea(KIT, it.msgs) : it.object === 'pattern' ? fromSyxArea(PTN, it.msgs) : null;
    if (d) it.name = (it.object === 'kit' ? kitName(d) : PT.patternName(d)).trim();
  }
  return items;
}

const isOwn = (raw) => !!S.parse(raw);

const def = {
  coverage: model.coverage,
  credits: 'With ideas and concepts adopted from Roland\'s TR Editor. Thanks to Roland.',
  sysex: { manufacturer: [0x41], model: S.MODEL, deviceIdDefault: S.DEV },
  ...(model.identity ? { identity: model.identity } : {}),
  // only "TR-8S CTRL" answers SysEx; "TR-8S" is the plain MIDI port
  ports: { input: model.ctrl, output: model.ctrl },
  link,
  linkNeeds: { sysex: `the USB connection ${N} CTRL (choose it as input and output)` },
  sds: false,
  isOwn,
  recognise: (raw) => !!M.locate(raw),
  // only the TR-8S's own messages (F0 41 dev 00 00 00 45 ...): an RQ1, or a command (50 00 00 cc); byte 7 alone is the
  // address of a model with a shorter ID (a JP-8080 DT1 has 03 11 there)
  isRequest: (raw) => { const p = S.parse(raw); return !!p && (p.cmd === 0x11 || (p.addr[0] === 0x50 && p.addr[2] === 0)); },
  simulate,
  objects: [kitObject, patternObject, systemObject, stateObject],
  // the sample memory on the status bar, as the K2000 shows its RAM (the unit's own count, commands 21-23)
  connectTasks: [
    { label: 'Reading the sample memory', needs: 'sysex', run: readSampleMemory },
    // Get all over TR-8S CTRL (row 69): started here, it runs on in the background
    { label: 'Reading the patterns', needs: 'sysex', enabled: (ctx) => ctx.link?.key === 'ctrl', run: (api) => { claim(api.g); if (!(ptnRead.at && unit.ptnData?.size === 128)) startPatternRead(api.g, { auto: true }); } }, // (kept since the last time: Get all reads them again)
  ],
  status,
  groove,
  get fullDump() { return fullDumpSteps(); },
  fullDumpPace, afterFullDump, rewriteOnSend, awaitOnSend,
  beforeMissing: async () => { stopPatternRead(); await ptnRead.finished?.catch?.(() => null); }, completeDump, completeDumpTitle: `Read everything into the Branch Library: system, kits, patterns and the user samples (their own entry: a ZIP of WAVs and settings). Needs ${N} CTRL`,
  files,
  libraryItems,
  pages: [{
    key: 'samples', label: 'Samples', icon: '∿',
    view: (root, g) => {
      let v = null;
      let gone = false;
      import('./roland-tr-8s-ui.js').then((m) => { if (!gone) v = m.samplesPage(root, g, model); }).catch((err) => g.error(err, 'Samples page'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  requests: [],
};

const _test = { link, demoSim, simulate, unit, readSampleMemory, status, readKit, readPattern, readPatternNames, fromSyxArea, notesFromSystem, writePattern, writeKit, afterFullDump, rewriteOnSend, awaitOnSend, libraryItems, fullDump: baseFullDump, fullDumpSteps, completeDump, sendSamplesEntry, startPatternRead, stopPatternRead, ptnRead, mixerToneParams, outputButtons, toggleLive, keepPattern, kitObject, patternObject, systemObject, stateObject, groove, muteParams, readUserTones };

return { def, _test, plainPort, runner, unit, link, quickIo, startPatternRead, stopPatternRead, ASSIGN_ORDER };
}

const editor = makeEditor(TR8S);
export const { _test, plainPort, runner, unit, link, quickIo, startPatternRead, stopPatternRead, ASSIGN_ORDER } = editor;
export default editor.def;
