// Korg Wavestation family pages (Wavestation, EX, A/D, SR): performance, patch, wave sequence, multiset, scales, performance map,
// global; and the editor definition made of them. Checked against the units' own programs (docs/devices/korg-wavestation.md).
//
// What shapes the messages:
//   a request gives what is stored; the edit buffers cannot be read. A stored sound is read and chosen on the unit too, and the first
//   change to one that is not known to be there takes the whole sound along;
//   single changes (41) need "Parameters" set to RECOGNIZE, which a system dump can set (ready());
//   wave sequences, multisets, scales and the map have no edit buffer: they are changed in the unit's memory;
//   storing a patch while the part it plays in has none damages the memory of the units with a store message: the part gets the place
//   first. The SR asks "ARE YOU SURE?" on its display for a store and hears nothing until a key is pressed: its banks are read, changed
//   and written back whole.

import { toast } from '../../core/ui/dom.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import * as C from './korg-ws-codec.js';
import * as P from './korg-ws-params.js';
import * as Q from './korg-ws-seq.js';
import { seqParams, stepsDraw } from './korg-ws-seq-view.js';
import { mixEnvelopeDraw } from './sequential-prophet-vs-ui.js';
import { translators } from './korg-ws-translate.js';
import { simulate } from './korg-ws-sim.js';

const { FN, SIZE, COUNT, M } = C;
const now = () => globalThis.performance?.now?.() ?? Date.now();
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const two = (n) => String(n).padStart(2, '0');
const PARAMETERS = 10; // the byte of the system block
const NAME = 'Letters, digits, spaces and punctuation';
/** Wire time of a reply (3125 bytes a second, two bytes for one) and the time the unit takes before it, with some to spare. */
const waitFor = (bytes) => 4000 + bytes * 2 * 0.32 * 1.6;

/** The mix of a point as the unit's display shows it: x, y of the square, two or four waves. */
function mixAt(x, y, voices) {
  const X = P.mixTo(x), Y = P.mixTo(y);
  if (voices.length === 2) return { a: 1 - X / 255, c: X / 255 };
  const cl = (v) => Math.max(0, Math.min(1, v)), u = (X - 127.5) / 2, w = (Y - 127.5) / 2, s = cl((u + w) / 128 + 0.5), t = cl((w - u) / 128 + 0.5);
  return { a: (1 - s) * t, b: (1 - s) * (1 - t), c: s * (1 - t), d: s * t };
}
const MIX = { from: P.mixFrom, to: P.mixTo, mix: mixAt, voices: (d) => P.oscsOf(d).map((o) => P.OSCS[o]), note: 'Drag a point; the meters show the selected point\'s mix in %.' };

export function wsDef(u, { unitSetup, coverage } = {}) {
  const T = translators(u);
  const PATCH = P.patchParams(u), PERF = P.perfParams(u), SEQ = seqParams(), SETUP = P.setupParams(u), GLOBAL = P.globalParams(u);
  const setups = u.sr ? COUNT.setupSr : COUNT.setup;
  // ready: the unit takes single changes; live: what is known to be in its edit buffers; part: the part the patch page edits; at: where
  // the sounds shown came from; seqs: the last read records of a sequence bank; put: a write that is due; heard: what the unit's own
  // changes are about
  const unit = { api: null, ready: null, live: { perf: false, patch: false }, part: 0, at: { perf: [0, 0], patch: [0, 0], seq: null, setup: 0 }, setups: null, put: null, heard: {}, timers: {}, jobs: {}, quiet: 0, held: new Map(), effects: true };
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const set = (ctx, no, v) => P.change(ch(ctx), no, v);
  const later = (key, run, ms) => { clearTimeout(unit.timers[key]); unit.timers[key] = setTimeout(() => Promise.resolve(run()).catch((err) => toast(err.message, 'bad', 8000)), ms); unit.timers[key]?.unref?.(); };

  // ---------------------------------------------------------------- reading and writing
  /** Jobs of several messages go one after the other. */
  let before = Promise.resolve();
  const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };
  /** The blocks a request brings, by function. A damaged or missing one is asked for again. */
  async function askAll(api, bytes, fns, size) {
    unit.api = api;
    const timeout = waitFor(size) + (u.sr ? 8000 : 0);
    let failed = null;
    for (let i = 0; i < 4; i++) {
      const got = new Map();
      try {
        await api.g.client.request(bytes, {
          timeout, collect: (_m, raw) => { const m = C.parse(raw); if (!m || !fns.includes(m.fn)) return false; got.set(m.fn, m); return true; },
          complete: () => fns.every((f) => got.has(f)),
        });
      } catch (err) { failed = err; continue; }
      if ([...got.values()].every((m) => m.good)) return got;
      failed = new Error(`The ${u.name} sent damaged data. Try again.`);
    }
    throw failed;
  }
  const ask = async (api, bytes, fn, size) => (await askAll(api, bytes, [fn], size)).get(fn).data;
  /** A block sent, and the unit's word on it. */
  async function write(api, bytes) {
    unit.api = api;
    const r = await api.g.client.request(bytes, { match: (_m, raw) => [FN.ok, FN.error, FN.writeError].includes(C.parse(raw)?.fn), timeout: 9000 + bytes.length * 0.8 });
    const fn = C.parse(Uint8Array.from(r.raw ?? r)).fn;
    if (fn === FN.writeError) throw new Error('Not stored: Memory Protect is on. Global page: Memory Protect off.');
    if (fn === FN.error) throw new Error(`The ${u.name} received damaged data and stored nothing. Try again.`);
  }
  const portOf = (api) => `${api.g.transport?.output?.name ?? ''}:${ch(api.ctx)}`;
  const systemFns = [FN.system, ...(u.extra ? [FN.extra] : []), ...(u.sr ? [FN.extraSr] : [])];
  async function readGlobal(api) {
    const got = await askAll(api, M.req(ch(api.ctx), FN.systemReq), systemFns, 60);
    const d = new Uint8Array(P.globalSize(u));
    systemFns.forEach((f, i) => d.set(got.get(f).data.slice(0, [SIZE.system, SIZE.extra, SIZE.extraSr][i]), [0, P.EXTRA, P.EXTRA_SR][i]));
    unit.effects = !!d[3];
    return d;
  }
  /** Once a connection: single changes are switched on in the unit (they are off in a new SR). */
  async function ready(api) {
    unit.api = api;
    if (unit.ready === portOf(api)) return;
    const d = await readGlobal(api), c = ch(api.ctx);
    if (!(d[PARAMETERS] & 1)) {
      d[PARAMETERS] |= 1;
      api.send(M.block(c, FN.system, d.slice(0, SIZE.system)));
      toast(`"Parameters" switched on in the ${u.name} (Global): it takes single changes now.`, 'info', 6000);
    }
    if (u.sr) api.send([P.change(c, 0x25, 0), P.change(c, 0x29, 0)]); // else it shows a bar for 12-21 s with every bank it sends
    unit.ready = portOf(api);
  }
  const isLive = (kind) => unit.live[kind] && !!unit.ready;

  const KIND = {
    perf: { one: FN.perf, many: FN.perfs, req: FN.perfReq, manyReq: FN.perfsReq, size: SIZE.perf, count: COUNT.perf, dump: M.perf, fix: (d) => d },
    patch: { one: FN.patch, many: FN.patches, req: FN.patchReq, manyReq: FN.patchesReq, size: SIZE.patch, count: COUNT.patch, dump: M.patch, fix: C.derive },
  };
  const read = (kind, api, b, i) => inTurn(async () => { await ready(api); return ask(api, M.req(ch(api.ctx), KIND[kind].req, b, i), KIND[kind].one, KIND[kind].size); });
  const readBank = async (kind, api, b) => { await ready(api); const k = KIND[kind]; return C.slices(await ask(api, M.req(ch(api.ctx), k.manyReq, b), k.many, k.size * k.count), k.size); };
  /** One sound changed in a bank that is read, written back and read again. */
  const intoBank = (kind, api, b, i, d) => inTurn(async () => {
    const k = KIND[kind], recs = await readBank(kind, api, b);
    if (same(recs[i], d)) return true;
    recs[i] = d;
    await write(api, M.bank(ch(api.ctx), k.many, b, Uint8Array.from(recs.flatMap((r) => [...r]))));
    unit.live = { perf: false, patch: false };
    return (await readBank(kind, api, b)).every((r, n) => same(r, recs[n]));
  });
  /** A write that needs the unit's answers, for callers that can only send messages: on its own unless stored() runs it first. */
  function due(key, run) { unit.jobs[key] = run; later(`job:${key}`, async () => { const job = unit.jobs[key]; delete unit.jobs[key]; if (job && !(await job(unit.api))) throw new Error(`The ${u.name} did not keep it. Store it again.`); }, 400); return []; }
  const undue = (key) => { delete unit.jobs[key]; clearTimeout(unit.timers[`job:${key}`]); };

  // The SR shows a bar for seconds after it has sent wave sequences, multisets or the map, and loses changes meanwhile: they wait
  // here, and go out with the values they have then.
  const busyFor = (ms) => { if (u.sr) unit.quiet = Math.max(unit.quiet, now() + ms); };
  const release = async () => { const held = [...unit.held.values()]; unit.held.clear(); for (const make of held) unit.api.send(make()); };
  const patient = (o) => (!u.sr ? o : { ...o, sendParam: (p, v, d, ctx) => {
    if (now() >= unit.quiet) return o.sendParam(p, v, d, ctx);
    unit.held.set(`${o.key} ${p.key}`, () => { const x = unit.api.g.objectData[o.key]; return o.sendParam(p, readParam(x, p), x, unit.api.ctx); });
    later('held', release, unit.quiet - now() + 50);
    return [];
  } });

  // ---------------------------------------------------------------- what the unit says by itself (Parameters with TRANSMIT)
  const CHOICES = [0x00, 0x38, 0x4f, 0xc1, 0x10a, 0xb0, 0xaf, 0xb2, 0xb3];
  const valueOf = (m) => P.fromWire(m.no, m.value);
  const hear = (raw) => { const m = C.parse(raw); if (m?.no !== undefined && CHOICES.includes(m.no)) unit.heard[m.no] = valueOf(m); return null; };
  /** Messages of our own that choose something: the unit's next changes may be about it. */
  const said = (msgs) => { msgs.forEach(hear); return msgs; };
  /** The unit's change put into a copy of d, or null. where(p): is it about what the page shows? */
  function heardChange(raw, params, d, where = () => true) {
    const m = C.parse(raw);
    if (m?.no === undefined || !Number.isFinite(m.value)) return null;
    const p = params.find((x) => (typeof x.no === 'function' ? x.no(d) : x.no) === m.no && where(x));
    if (!p) return null;
    const out = Uint8Array.from(d);
    writeParam(out, p, valueOf(m));
    return out;
  }
  const refused = (raw) => { const fn = C.parse(raw)?.fn; if (fn === FN.writeError) toast('Not stored: Memory Protect is on. Global page: Memory Protect off.', 'warn', 6000); };
  const about = (choices) => ([key, no]) => choices[key] === undefined || choices[key] === unit.heard[no];

  const first = (fn, size) => (msgs) => { for (const r of msgs) { const m = C.parse(r); if (m?.good && fn.includes(m.fn) && m.data.length >= size) return m.data.slice(0, size); } return null; };
  const nameField = (at, n, send) => ({ length: n, get: (d) => C.text(d, at, n), set: (d, t) => C.putText(d, t, at, n), help: NAME, ...(send ? { send } : {}) });
  const banks = u.banks.map(([t], b) => [b, t]);
  const writable = (b) => C.canStore(u, b);

  // ---------------------------------------------------------------- performance
  /** The performance page follows what the patch page puts into a part. */
  function followPart(bank, patch) {
    const g = unit.api?.g, d = g?.objectData?.perf;
    if (!d || !unit.live.perf) return;
    const out = Uint8Array.from(d);
    P.setPartPatch(out, unit.part, { bank, patch });
    g.setObjectData('perf', out);
  }
  const sendPerf = (d, ctx) => { unit.live = { perf: true, patch: false }; return [M.perf(ch(ctx), ...unit.at.perf, d)]; };
  const selectPerf = (b, i, ctx) => said([set(ctx, 0x00, b), set(ctx, 0x02, i)]);
  const perfObj = {
    key: 'perf', page: 'Performance', label: 'Performance', icon: '▤', size: SIZE.perf, cols: 3, autoLoad: true, params: PERF, sections: P.PERF_SECTIONS, init: P.initPerf, multi: P.PERF_TABLE, namesFrom: ['patch'],
    note: 'Eight parts, each with a patch. Changes play at once; Store keeps them. The unit cannot say which performance it plays: open one here.',
    groupInfo: { Effects: { note: 'Mix 3 and 4 add buses C and D to the outputs.' } },
    name: (d) => C.text(d), setName: (d, n) => C.putText(d, n), nameField: nameField(0, 16, (d, ctx) => sendPerf(d, ctx)),
    fetch: async (api) => { const d = await read('perf', api, ...unit.at.perf); unit.live = { perf: false, patch: false }; return d; },
    sendParam: (p, v, d, ctx) => {
      // with Effects disabled (Global) the unit takes no single change of an effect
      if (!isLive('perf') || (p.section === 'fx' && !unit.effects)) return sendPerf(d, ctx);
      if (/Bank$|Patch$/.test(p.key) && p.at?.part === unit.part) unit.live.patch = false;
      if (u.sr && v < 0 && p.at && /Patch$/.test(p.key)) return sendPerf(d, ctx); // it takes "None" only in a whole performance
      return said(P.messages(ch(ctx), p, v, d));
    },
    sendAll: { label: 'Send', title: 'Send the whole performance to the edit buffer; nothing is stored', build: sendPerf },
    toSyx: (d, ctx) => M.perf(ch(ctx), ...unit.at.perf, d), fromSyx: first([FN.perf, FN.perfs], SIZE.perf),
    receive: (raw, d) => {
      refused(raw);
      const m = C.parse(raw);
      // another performance chosen on the panel
      if (m?.no === 0x02 && unit.api) later('perf', async () => { const at = [unit.heard[0] ?? unit.at.perf[0], m.value]; const x = await read('perf', unit.api, ...at); unit.at.perf = at; unit.live = { perf: true, patch: false }; unit.api.g.setObjectData('perf', x); }, 700);
      const out = heardChange(raw, PERF, d, (p) => [['part', 0x38], ['fx', 0x10a]].every(about(p.at ?? {}))), at = unit.heard[0x38];
      if (out && m.no === 0x39 && P.partPatch(out, at).patch < 0) P.setPartPatch(out, at, { patch: 0 }); // as the panel does it
      return out;
    },
    actions: [{ label: 'Init', title: 'A plain performance; nothing is stored', run: (api) => { const d = P.initPerf(); api.setData(d); api.send(sendPerf(d, api.ctx)); } }],
    slots: {
      label: 'Performances', banks, count: COUNT.perf, slotLabel: (_b, i) => two(i), name: (d) => C.text(d), writable,
      scanBank: async (api, b, onName) => { (await inTurn(() => readBank('perf', api, b))).forEach((d, i) => onName(i, C.text(d))); },
      recall: (b, i, ctx) => { unit.live = { perf: false, patch: false }; return selectPerf(b, i, ctx); },
      fetch: async (api, b, i) => { const d = await read('perf', api, b, i); api.send(selectPerf(b, i, api.ctx)); unit.at.perf = [b, i]; unit.live = { perf: true, patch: false }; return d; },
      store: (b, i, ctx, d) => {
        unit.at.perf = [b, i];
        if (u.sr) return due('perf', (api) => intoBank('perf', api, b, i, d));
        return [...sendPerf(d, ctx), M.perfWrite(ch(ctx), b, i)];
      },
      stored: async (api, b, i, d) => { if (u.sr) { undue('perf'); return intoBank('perf', api, b, i, d); } return same(await read('perf', api, b, i), d); },
    },
    toCommon: T.perfToCommon, fromCommon: T.perfFromCommon,
  };

  // ---------------------------------------------------------------- patch
  const part = () => unit.part;
  const sendPatch = (d, ctx) => { C.derive(d); unit.live.patch = true; return said([set(ctx, 0x38, part()), set(ctx, 0x4f, 0), M.patch(ch(ctx), ...unit.at.patch, d)]); };
  const intoPart = (b, i, ctx) => said([set(ctx, 0x38, part()), set(ctx, 0x39, b), set(ctx, 0x3a, i)]);
  const patchObj = {
    key: 'patch', page: 'Patch', label: 'Patch', icon: '◆', size: SIZE.patch, cols: 3, autoLoad: true, params: PATCH, sections: P.PATCH_SECTIONS, init: P.initPatch, namesFrom: ['seq'],
    target: { label: 'Plays in', title: 'The part of the performance that plays this patch', options: () => list(P.PARTS, (i) => [i, `Part ${i + 1}`]), value: part, set: (v) => { unit.part = Number(v) & 7; unit.live.patch = false; } },
    note: 'Changes play at once in the part selected; Store keeps them.',
    emptySection: (s) => (/^osc[BCD]/.test(s) ? `Oscillator ${s[3]} is not in this patch's structure.` : null),
    groupInfo: { ...P.PATCH_GROUPS, 'Mix Envelope': { wide: true, draw: (args) => (args.data[86] ? mixEnvelopeDraw(args, MIX) : null), note: 'The path between the oscillators after a key is played; the joystick adds to it.' } },
    name: (d) => C.text(d), setName: (d, n) => C.putText(d, n), nameField: nameField(0, 16, (d, ctx) => sendPatch(d, ctx)),
    fetch: async (api) => {
      const perf = api.g.loadedKeys?.has('perf') ? P.partPatch(api.g.objectData.perf, part()) : null;
      if (perf?.patch >= 0) unit.at.patch = [perf.bank, perf.patch];
      const d = await read('patch', api, ...unit.at.patch);
      unit.live.patch = false;
      return d;
    },
    sendParam: (p, v, d, ctx) => { C.derive(d); return isLive('patch') ? said(P.messages(ch(ctx), p, v, d, { part: part() })) : sendPatch(d, ctx); },
    sendAll: { label: 'Send', title: 'Send the whole patch to the edit buffer; nothing is stored', build: sendPatch },
    toSyx: (d, ctx) => M.patch(ch(ctx), ...unit.at.patch, C.derive(Uint8Array.from(d))), fromSyx: first([FN.patch, FN.patches], SIZE.patch),
    receive: (raw, d) => {
      refused(raw);
      if (unit.heard[0x38] !== undefined && unit.heard[0x38] !== part()) return null;
      const osc = unit.heard[0x4f], oscs = osc === -1 ? P.oscsOf(d) : [osc]; // -1: ALL on the panel
      let out = heardChange(raw, PATCH, d, (p) => p.at?.osc === undefined || /^(Wave|FX Bus)$/.test(p.group) ? about(p.at ?? {})(['point', 0xc1]) : false);
      for (const o of oscs) out = heardChange(raw, PATCH, out ?? d, (p) => p.at?.osc === o && !/^(Wave|FX Bus)$/.test(p.group)) ?? out;
      return out ? C.derive(out) : null;
    },
    actions: [{ label: 'Init', title: 'A plain patch; nothing is stored', run: (api) => { const d = C.derive(P.initPatch()); api.setData(d); api.send(sendPatch(d, api.ctx)); } }],
    slots: {
      label: 'Patches', banks, count: COUNT.patch, slotLabel: (_b, i) => two(i), name: (d) => C.text(d), writable,
      scanBank: async (api, b, onName) => { (await inTurn(() => readBank('patch', api, b))).forEach((d, i) => onName(i, C.text(d))); },
      recall: (b, i, ctx) => { unit.live.patch = false; followPart(b, i); return intoPart(b, i, ctx); },
      fetch: async (api, b, i) => { const d = await read('patch', api, b, i); api.send(intoPart(b, i, api.ctx)); followPart(b, i); unit.at.patch = [b, i]; unit.live.patch = true; return d; },
      store: (b, i, ctx, d) => {
        unit.at.patch = [b, i];
        const x = C.derive(Uint8Array.from(d));
        if (u.sr) return due('patch', (api) => intoBank('patch', api, b, i, x));
        followPart(b, i); unit.live.patch = true;
        return [...intoPart(b, i, ctx), M.patch(ch(ctx), b, i, x), M.patchWrite(ch(ctx), b, i)];
      },
      stored: async (api, b, i, d) => { const x = C.derive(Uint8Array.from(d)); if (u.sr) { undue('patch'); return intoBank('patch', api, b, i, x); } return same(await read('patch', api, b, i), x); },
    },
    toCommon: T.patchToCommon, fromCommon: T.patchFromCommon,
  };

  // ---------------------------------------------------------------- wave sequences: in the unit's memory, 32 a bank with one pool of steps
  const askSeqs = async (api, b) => { const d = await ask(api, M.req(ch(api.ctx), FN.seqReq, b), FN.seq, SIZE.seq); busyFor(7000); return d; };
  const readSeqs = async (api, b) => { await ready(api); return Q.unpackBank(await askSeqs(api, b)); };
  /** One sequence changed in its bank, read just before. */
  const writeSeq = (api, b, i, d) => inTurn(async () => {
    const recs = await readSeqs(api, b);
    recs[i] = Q.settle(Uint8Array.from(d));
    const block = Q.packBank(recs);
    if (!block) throw new Error(`Bank ${u.banks[b][0]} holds ${Q.POOL - 1} steps in all, and this needs ${Q.stepsUsed(recs)}. Nothing was stored.`);
    await write(api, M.bank(ch(api.ctx), FN.seq, b, block));
    return same(await askSeqs(api, b), block);
  });
  /** Other steps or another name: the bank is written once the changes rest. */
  function rewriteSeq() {
    const at = unit.at.seq;
    if (!at || !C.isRam(u, at[0]) || !unit.api) return;
    unit.put = at;
    later('seq', async () => {
      const g = unit.api.g, d = Uint8Array.from(g.objectData.seq);
      g.setBusy?.(1, 'Writing the wave sequence');
      try { const kept = await writeSeq(unit.api, at[0], at[1], d); if (!kept) throw new Error(`The ${u.name} did not keep the wave sequence.`); toast(`Wave sequence ${u.banks[at[0]][0]} ${two(at[1])} written`, 'good', 2000); } finally { unit.put = null; g.setBusy?.(0); }
    }, 1500);
  }
  const restructure = (g, d) => { g.setObjectData('seq', d); rewriteSeq(); };
  const seqObj = {
    key: 'seq', page: 'Wave Sequence', label: 'Wave Sequence', icon: '≋', size: Q.SEQ_SIZE, cols: 3, autoLoad: false, params: SEQ, init: () => Q.initSeq(),
    note: 'Changes go into the unit\'s memory at once. A patch plays the sequence as wave 0-31 of its bank.',
    warning: () => (!unit.at.seq ? 'Not sent yet: open a sequence, or store this one into a bank.' : C.isRam(u, unit.at.seq[0]) ? null : 'This bank cannot be changed: store the sequence into a RAM bank.'),
    groupInfo: { Steps: { wide: true, draw: stepsDraw(u, restructure), note: 'Each step plays its wave for Duration; Crossfade is how long it blends with the next, both in clock steps (24 a beat with MIDI sync). Level 0-99, Semitone and Fine (cents) retune it. A bank holds 500 steps.' } },
    name: (d) => Q.seqName(d), setName: (d, n) => C.putText(d, n, 0, 8), nameField: nameField(0, 8, () => { rewriteSeq(); return null; }),
    fetch: async (api) => { const [b, i] = unit.at.seq ?? [0, 0]; const recs = await inTurn(() => readSeqs(api, b)); unit.at.seq = [b, i]; return recs[i]; },
    sendParam: (p, v, d, ctx) => {
      Q.settle(d);
      const at = unit.at.seq;
      if (!at || !C.isRam(u, at[0]) || !unit.ready) return [];
      if (unit.put) { rewriteSeq(); return []; }
      const c = ch(ctx), out = [P.change(c, 0xb0, at[0]), P.change(c, 0xaf, at[1])];
      if (p.step !== undefined) out.push(P.change(c, 0xb2, p.step));
      if (p.field === 'wave') { const w = Q.getStep(d, p.step).wave; return [...out, P.change(c, 0xb3, w >> 14), P.change(c, 0xb4, w & 0x3fff)]; }
      return [...out, P.change(c, p.no, v)];
    },
    toSyx: (d, ctx) => M.bank(ch(ctx), FN.seq, 0, Q.packBank([Q.settle(Uint8Array.from(d)), ...list(31, () => Q.initSeq())])),
    fromSyx: (msgs) => { const d = first([FN.seq], SIZE.seq)(msgs); return d ? Q.unpackBank(d)[0] : null; },
    receive: (raw, d) => {
      refused(raw);
      const at = unit.at.seq, m = C.parse(raw);
      if (!at || m?.no === undefined || unit.heard[0xb0] !== at[0] || unit.heard[0xaf] !== at[1]) return null;
      const step = unit.heard[0xb2];
      if (m.no === 0xb4 && step < d[8]) return Q.setStep(Uint8Array.from(d), step, { ...Q.getStep(d, step), wave: ((unit.heard[0xb3] ?? 2) << 14) | m.value });
      const out = heardChange(raw, SEQ.filter((p) => p.no !== 0xb4), d, (p) => p.step === undefined || p.step === step);
      return out ? Q.settle(out) : null;
    },
    actions: [{ label: 'Init', title: 'One step; replaces the sequence shown', run: async (api) => { if (await api.confirm('Init', 'Replace this wave sequence with a single step? It changes in the unit\'s memory too.', 'Init')) restructure(api.g, Q.initSeq(Q.seqName(api.data) || 'INIT SEQ')); } }],
    slots: {
      label: 'Wave sequences', banks, count: COUNT.seq, slotLabel: (_b, i) => two(i), name: (d) => Q.seqName(d), writable,
      scanBank: async (api, b, onName) => { (await inTurn(() => readSeqs(api, b))).forEach((d, i) => onName(i, Q.seqName(d))); },
      fetch: async (api, b, i) => { const recs = await inTurn(() => readSeqs(api, b)); unit.at.seq = [b, i]; unit.put = null; clearTimeout(unit.timers.seq); return recs[i]; },
      store: (b, i, _ctx, d) => { unit.at.seq = [b, i]; return due('seq', (api) => writeSeq(api, b, i, d)); },
      stored: async (api, b, i, d) => { undue('seq'); return writeSeq(api, b, i, d); },
    },
    toCommon: T.seqToCommon, fromCommon: T.seqFromCommon,
  };

  // ---------------------------------------------------------------- multisets: all in one message
  const setupFns = u.sr ? [FN.setups, FN.setupsNew, FN.setupsSr] : u.extra ? [FN.setups, FN.setupsNew] : [FN.setups];
  const splitSetups = (data) => (u.sr ? C.splitSetupsSr(data) : C.slices(data.slice(0, SIZE.setups), SIZE.setup));
  const joinSetups = (recs) => (u.sr ? C.joinSetupsSr(recs) : Uint8Array.from(recs.flatMap((r) => [...r])));
  const setupLabel = (i) => `Multiset ${i + 1}`;
  const readSetups = async (api) => { await ready(api); const got = await askAll(api, M.req(ch(api.ctx), FN.setupsReq), setupFns, u.sr ? 6500 : 2800); busyFor(4000); return (unit.setups = splitSetups(got.get(C.setupsFn(u)).data)); };
  const writeSetup = (api, i, d) => inTurn(async () => {
    const recs = await readSetups(api);
    recs[i] = Uint8Array.from(d);
    await write(api, M.block(ch(api.ctx), C.setupsFn(u), joinSetups(recs)));
    const kept = same((await readSetups(api))[i], recs[i]);
    api.send(M.req(ch(api.ctx), u.sr && i > 15 ? FN.setupSelectSr : FN.setupSelect, i));
    return kept;
  });
  const setupName = (d) => (u.sr ? C.text(d, P.SETUP, 16) : setupLabel(unit.at.setup));
  const setupObj = {
    key: 'setup', page: 'Multisets', label: 'Multiset', icon: '≡', size: P.setupSize(u), cols: 3, notLive: true, params: SETUP, sections: P.SETUP_SECTIONS, init: () => P.initSetup(u), namesFrom: ['perf'],
    note: `A performance on each MIDI channel, with effects for all. Changes are not sent as you make them: Store writes the multiset and selects it. Heard with MIDI mode ${u.sr ? 'NORMAL' : 'MULTI'} (Global).`,
    multi: { page: 'MIDI channels', tab: 'channels', label: 'Channels', count: 16, section: (c) => `c${c}`, partLabel: (c) => `Channel ${c + 1}`, on: (c, d) => !!d[P.setupPart(c)], columns: [{ label: 'Play', params: ['Play'], role: 'on' }, { label: 'Performance', params: ['Bank', 'Performance'], role: 'patch' }, { label: 'Level', params: ['Level'] }, ...(u.sr ? [{ label: 'FX bus', params: ['FX Bus'] }] : [])] },
    name: setupName, ...(u.sr ? { setName: (d, n) => C.putText(d, n, P.SETUP, 16), nameField: nameField(P.SETUP, 16) } : {}),
    fetch: async (api) => (await inTurn(() => readSetups(api)))[unit.at.setup],
    toSyx: (d, ctx) => { const recs = unit.setups ? [...unit.setups] : list(setups, () => P.initSetup(u)); recs[unit.at.setup] = d; return M.block(ch(ctx), C.setupsFn(u), joinSetups(recs)); },
    fromSyx: (msgs) => { const d = first([C.setupsFn(u)], SIZE.setups)(msgs); return d ? splitSetups(msgs.map(C.parse).find((m) => m?.good && m.fn === C.setupsFn(u)).data)[unit.at.setup] : null; },
    receive: (raw) => { refused(raw); return null; },
    slots: {
      label: 'Multisets', banks: [[0, 'Multisets']], count: setups, slotLabel: (_b, i) => String(i + 1), name: setupName, writable: () => true,
      ...(u.sr ? { scanBank: async (api, _b, onName) => { (await inTurn(() => readSetups(api))).forEach((d, i) => onName(i, C.text(d, P.SETUP, 16))); } } : { names: () => list(setups, setupLabel) }),
      recall: (_b, i, ctx) => [M.req(ch(ctx), u.sr && i > 15 ? FN.setupSelectSr : FN.setupSelect, i)],
      fetch: async (api, _b, i) => { const recs = await inTurn(() => readSetups(api)); unit.at.setup = i; return recs[i]; },
      store: (_b, i, _ctx, d) => { unit.at.setup = i; return due('setup', (api) => writeSetup(api, i, d)); },
      stored: async (api, _b, i, d) => { undue('setup'); return writeSetup(api, i, d); },
    },
    toCommon: T.setupToCommon, fromCommon: T.setupFromCommon,
  };

  // ---------------------------------------------------------------- scales, performance map, global: whole blocks
  const block = (fn) => (d, ctx) => [M.block(ch(ctx), fn, d)];
  const heardBlock = (fn, size) => (raw) => { refused(raw); const m = C.parse(raw); return m?.fn === fn && m.good ? m.data.slice(0, size) : null; };
  const mapFns = u.sr ? [FN.map, FN.mapAd, FN.mapSr] : u.extra ? [FN.map, FN.mapAd] : [FN.map];
  /** Settings that go together: only once they were read, so that nothing is overwritten with this page's starting values. */
  const wholeOnly = (key, build) => (_p, _v, d, ctx) => { if (unit.api && !unit.api.g.loadedKeys?.has(key)) { toast('Read the page from the unit first: it is sent whole.', 'warn', 5000); return []; } return build(d, ctx); };
  const simple = (key, label, icon, fn, size, fetch, more) => ({
    key, page: label, label, icon, size, cols: 3, sendParam: wholeOnly(key, block(fn)), sendAll: { label: 'Send', title: `Replace the ${label.toLowerCase()} in the unit`, build: block(fn) },
    toSyx: (d, ctx) => M.block(ch(ctx), fn, d), fromSyx: first([fn], size), receive: heardBlock(fn, size), fetch: (api) => inTurn(async () => { await ready(api); return fetch(api); }), ...more,
  });
  const scaleObj = simple('scale', 'User scales', '♯', FN.scales, SIZE.scales, async (api) => (await ask(api, M.req(ch(api.ctx), FN.scalesReq), FN.scales, SIZE.scales)).slice(0, SIZE.scales), {
    mainlib: false, params: P.scaleParams(), sections: P.SCALE_SECTIONS, init: () => new Uint8Array(SIZE.scales), note: 'Twelve scales for the parts of a performance (Scale USER 1-12). Changes go into the unit\'s memory at once.',
  });
  const mapObj = simple('map', 'Performance map', '⇄', C.mapFn(u), SIZE.map, async (api) => (await askAll(api, M.req(ch(api.ctx), FN.mapReq), mapFns, 600 * mapFns.length)).get(C.mapFn(u)).data.slice(0, SIZE.map), {
    mainlib: false, params: P.mapParams(u), sections: P.MAP_SECTIONS, init: P.initMap, namesFrom: ['perf'], layout: list(8, (i) => ({ group: P.mapGroup(i), wide: true, rows: list(16, (k) => ({ label: `Program ${16 * i + k}`, keys: [`m${16 * i + k}Bank`, `m${16 * i + k}Perf`] })) })),
    note: 'The performance each received program change selects, with Performance Select Map on (Global). Changes go into the unit\'s memory at once.',
  });
  const blocks = (d) => [[FN.system, 0, SIZE.system], ...(u.extra ? [[FN.extra, P.EXTRA, SIZE.extra]] : []), ...(u.sr ? [[FN.extraSr, P.EXTRA_SR, SIZE.extraSr]] : [])].map(([fn, at, n]) => [fn, d.slice(at, at + n)]);
  const sendGlobal = (d, ctx) => blocks(d).map(([fn, x]) => M.block(ch(ctx), fn, x));
  const globalObj = {
    key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: P.globalSize(u), cols: 3, autoLoad: true, params: GLOBAL, sections: P.globalSections(u), init: () => P.initGlobal(u),
    groupInfo: { 'Analog inputs': { note: 'The macro sets the buses of both inputs; USER appears after a change by hand.' } },
    fetch: (api) => inTurn(async () => { await ready(api); return readGlobal(api); }),
    sendParam: (p, v, d, ctx) => {
      if (!unit.ready) return wholeOnly('global', sendGlobal)(p, v, d, ctx);
      P.settleGlobal(u, d, p);
      if (p.key === 'inputMacro' && v < 0) return [];
      const out = p.key === 'parameters' ? [M.block(ch(ctx), FN.system, d.slice(0, SIZE.system))] : [P.change(ch(ctx), p.no, v)];
      if (p.key === 'effects') unit.effects = !!v;
      if (p.key === 'parameters' && !(v & 1)) unit.ready = null;
      if (p.key === 'channel') { const g = unit.api?.g; if (g) setTimeout(() => { g.deviceId = v; unit.ready = portOf(unit.api); }, 0); }
      return out;
    },
    sendAll: { label: 'Send', title: 'Replace the unit\'s global settings', build: sendGlobal },
    toSyx: (d, ctx) => Uint8Array.from(sendGlobal(d, ctx).flatMap((m) => [...m])),
    fromSyx: (msgs) => {
      const d = P.initGlobal(u); let any = false;
      for (const r of msgs) { const m = C.parse(r), at = { [FN.system]: [0, SIZE.system], [FN.extra]: [P.EXTRA, SIZE.extra], [FN.extraSr]: [P.EXTRA_SR, SIZE.extraSr] }[m?.fn]; if (m?.good && at && at[0] + at[1] <= d.length) { d.set(m.data.slice(0, at[1]), at[0]); any = true; } }
      return any ? d : null;
    },
    receive: (raw, d) => { refused(raw); const out = heardChange(raw, GLOBAL, d); if (out) unit.effects = !!out[3]; return out; },
    actions: [{ label: 'Memory Protect off', title: 'Internal memory and card can be stored to again', run: async (api) => { await ready(api); api.send([set(api.ctx, 0x2c, 0), set(api.ctx, 0x2d, 0)]); api.toast('Memory Protect is off.', 'good'); } }],
  };

  // ---------------------------------------------------------------- files, dumps
  function libraryItems(msgs) {
    return msgs.flatMap((r, i) => {
      const m = C.parse(r), c = m?.ch ?? 0;
      const item = (key, label, object, data, out, name = '') => ({ key: `${i}${key}`, label, name, object, data, msgs: out });
      const b = m?.head?.[0] ?? 0, bankName = u.banks[b]?.[0] ?? `bank ${b}`;
      // the SR stores banks only: a sound alone goes to its edit buffer
      const patch = (bank, bn) => (d, n) => item(`:p${bn}${n}`, `Patch ${bn} ${two(n)}`, 'patch', d, u.sr || !C.canStore(u, bank) ? [M.patch(c, 0, n, d)] : [P.change(c, 0x38, 0), P.change(c, 0x39, bank), P.change(c, 0x3a, n), M.patch(c, bank, n, d), M.patchWrite(c, bank, n)], C.text(d));
      const perf = (bank, bn) => (d, n) => item(`:f${bn}${n}`, `Performance ${bn} ${two(n)}`, 'perf', d, u.sr || !C.canStore(u, bank) ? [M.perf(c, 0, n, d)] : [M.perf(c, bank, n, d), M.perfWrite(c, bank, n)], C.text(d));
      const seqs = (d, bn, out) => [{ key: `${i}:w${bn}`, label: `All wave sequences ${bn} (replaces the bank)`, name: '', msgs: out }, ...Q.unpackBank(d).map((s, n) => item(`:s${bn}${n}`, `Wave sequence ${bn} ${two(n)}`, 'seq', s, [], Q.seqName(s)))];
      const sets = (d, out) => [{ key: `${i}:m`, label: 'All multisets (replaces them)', name: '', msgs: out }, ...splitSetups(d).map((s, n) => item(`:m${n}`, setupLabel(n), 'setup', s, [], u.sr ? C.text(s, P.SETUP, 16) : ''))];
      const system = (d) => { const x = P.initGlobal(u); x.set(d.slice(0, SIZE.system)); return x; };
      const parts = m?.good ? {
        [FN.patch]: () => [item('', 'Patch (edit buffer)', 'patch', m.data, [r], C.text(m.data))], [FN.perf]: () => [item('', 'Performance (edit buffer)', 'perf', m.data, [r], C.text(m.data))],
        [FN.patches]: () => C.slices(m.data, SIZE.patch).map(patch(b, bankName)), [FN.perfs]: () => C.slices(m.data, SIZE.perf).map(perf(b, bankName)), [FN.seq]: () => seqs(m.data, bankName, [r]),
        [FN.system]: () => [item('', 'Global settings', 'global', system(m.data), [r])],
        [FN.scales]: () => [item('', 'User scales', 'scale', m.data.slice(0, SIZE.scales), [r])], [C.mapFn(u)]: () => [item('', 'Performance map', 'map', m.data.slice(0, SIZE.map), [r])], [C.setupsFn(u)]: () => sets(m.data, [r]),
        [FN.all]: () => {
          const a = C.splitAll(m.data);
          return [item(':g', 'Global settings', 'global', system(a.system), [M.block(c, FN.system, a.system)]), item(':c', 'User scales', 'scale', a.scales, [M.block(c, FN.scales, a.scales)]), item(':t', 'Performance map', 'map', a.map, [M.block(c, FN.map, a.map)]), ...(u.sr ? [] : sets(a.setups, [M.block(c, FN.setups, a.setups)])),
            ...[0, 1].flatMap((n) => [...C.slices(a[`perfs${n}`], SIZE.perf).map(perf(n, u.banks[n][0])), ...C.slices(a[`patches${n}`], SIZE.patch).map(patch(n, u.banks[n][0])), ...seqs(a[`seq${n}`], u.banks[n][0], [M.bank(c, FN.seq, n, a[`seq${n}`])])])];
        },
      }[m.fn]?.() : null;
      return parts?.length ? parts : [{ key: `${i}`, label: `Message ${i + 1}`, name: '', msgs: [r] }];
    });
  }
  const at = (m) => `${u.banks[m.head?.[0]]?.[0] ?? '?'}${m.head?.length > 1 ? ` ${two(m.head[1])}` : ''}`;
  const TEXT = {
    [FN.patchReq]: (m) => `request patch ${at(m)}`, [FN.perfReq]: (m) => `request performance ${at(m)}`, [FN.patchesReq]: (m) => `request patches ${at(m)}`, [FN.perfsReq]: (m) => `request performances ${at(m)}`, [FN.seqReq]: (m) => `request wave sequences ${at(m)}`,
    [FN.systemReq]: () => 'request global settings', [FN.scalesReq]: () => 'request user scales', [FN.setupsReq]: () => 'request multisets', [FN.mapReq]: () => 'request performance map', [FN.allReq]: () => 'request all data',
    [FN.patch]: (m) => `patch "${C.text(m.data)}"`, [FN.perf]: (m) => `performance "${C.text(m.data)}"`, [FN.patches]: (m) => `patches ${at(m)}`, [FN.perfs]: (m) => `performances ${at(m)}`, [FN.seq]: (m) => `wave sequences ${at(m)}`, [FN.all]: () => 'all data',
    [FN.system]: () => 'global settings', [FN.extra]: () => 'more global settings', [FN.extraSr]: () => 'more global settings (SR)', [FN.setups]: () => 'multisets', [FN.setupsNew]: () => 'multisets', [FN.setupsSr]: () => 'multisets (SR)', [FN.scales]: () => 'user scales', [FN.map]: () => 'performance map', [FN.mapAd]: () => 'performance map', [FN.mapSr]: () => 'performance map',
    [FN.patchWrite]: (m) => `store patch ${at(m)}`, [FN.perfWrite]: (m) => `store performance ${at(m)}`, [FN.setupSelect]: (m) => `select multiset ${m.head[0] + 1}`, [FN.setupSelectSr]: (m) => `select multiset ${m.head[0] + 1}`,
    [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored (Memory Protect)', [FN.ok]: () => 'received', [FN.error]: () => 'refused (damaged data)',
  };
  const LABELS = new Map([...PERF, ...PATCH, ...SEQ.slice(0, 13), ...GLOBAL].filter((p) => typeof p.no === 'number').map((p) => [p.no, p.label]));
  const OWN = { [FN.setupsSr]: 'sr', [FN.mapSr]: 'sr', [FN.extraSr]: 'sr', [FN.setupSelectSr]: 'sr', [FN.setupsNew]: 'extra', [FN.mapAd]: 'extra', [FN.extra]: 'extra' };
  const isMsg = (raw) => { const m = C.parse(raw); return !!m && (!OWN[m.fn] || !!u[OWN[m.fn]]); };
  const DUMPS = new Set([FN.patch, FN.perf, FN.patches, FN.perfs, FN.all, FN.system, FN.seq, FN.setups, FN.setupsNew, FN.setupsSr, FN.scales, FN.extra, FN.extraSr, FN.map, FN.mapAd, FN.mapSr]);
  const WRITES = new Set([FN.patchWrite, FN.perfWrite]);
  const REQUESTS = new Set([FN.patchReq, FN.perfReq, FN.patchesReq, FN.perfsReq, FN.seqReq, FN.systemReq, FN.scalesReq, FN.setupsReq, FN.mapReq, FN.allReq]);
  /** The time the unit takes after a message, by the clock of our emulator. */
  function gapAfter(b) {
    const m = C.parse(b);
    if (!m) return 0;
    if (m.no !== undefined) return m.no >= 0xb4 && m.no <= 0xc0 || m.no === 0x152 ? (u.sr ? 270 : 60) : m.no === 0x02 ? 180 : [0x3a, 0x102, 0x103, 0x10b].includes(m.no) ? 190 : 0;
    if (m.fn === FN.patchWrite) return 3500;
    if (m.fn === FN.perfWrite) return 300;
    return !DUMPS.has(m.fn) ? 0 : m.fn === FN.all ? 6000 : [FN.patches, FN.perfs, FN.seq].includes(m.fn) ? 3000 : 80;
  }
  const quietBar = (c) => (u.sr ? [P.change(c, 0x25, 0), P.change(c, 0x29, 0)] : []);
  const step = (label, fn, head, answers, seconds, more) => ({
    entry: label, label, group: label, bytes: (ctx) => [...quietBar(ch(ctx)), M.req(ch(ctx), fn, ...head)], accept: (raw) => { const m = C.parse(raw); return !!m?.good && answers.includes(m.fn); },
    expect: answers.length, retry: 2, timeout: 5000 + 1700 * seconds + (u.sr ? 15000 : 0), seconds, ...more,
  });
  const bankSteps = (b, more) => { const t = u.banks[b][0]; return [step(`Performances ${t}`, FN.perfsReq, [b], [FN.perfs], 7, more), step(`Patches ${t}`, FN.patchesReq, [b], [FN.patches], 11, more), step(`Wave sequences ${t}`, FN.seqReq, [b], [FN.seq], 7, more)]; };
  const roms = u.banks.flatMap(([, kind], b) => (kind === 'ROM' ? [b] : []));
  const request = (label, make) => ({ label, bytes: (ctx) => make(ch(ctx)) });

  return {
    unitSetup, coverage, gapAfter, parse: hear,
    simulate: () => simulate(u),
    sysex: { manufacturer: [0x42], model: C.FAMILY_ID, deviceIdDefault: 0 },
    unitName: u.name,
    describe: (raw) => { const m = C.parse(raw); return m ? `${u.name} ${m.no !== undefined ? `${LABELS.get(m.no) ?? `change ${m.no}`} = ${m.value}` : TEXT[m.fn]?.(m) ?? 'message'}` : null; },
    recognise: isMsg, isOwn: isMsg, isRequest: (raw) => REQUESTS.has(C.parse(raw)?.fn),
    identity: (raw) => C.identity(raw)?.member === u.member,
    libraryItems,
    awaitOnSend: (b) => {
      const fn = C.parse(b)?.fn;
      if (!DUMPS.has(fn) && !WRITES.has(fn)) return null;
      const good = WRITES.has(fn) ? FN.written : FN.ok;
      return { timeout: 9000 + b.length * 0.8, answer: (raw) => [good, FN.error, FN.writeError].includes(C.parse(raw)?.fn), ok: (raw) => C.parse(raw)?.fn === good };
    },
    objects: [perfObj, patchObj, seqObj, setupObj, scaleObj, mapObj, globalObj].map(patient),
    requests: [
      request('Global settings', (c) => M.req(c, FN.systemReq)), request('Multisets', (c) => M.req(c, FN.setupsReq)), request('User scales', (c) => M.req(c, FN.scalesReq)), request('Performance map', (c) => M.req(c, FN.mapReq)),
      ...u.banks.flatMap(([t], b) => [request(`Performances ${t}`, (c) => M.req(c, FN.perfsReq, b)), request(`Patches ${t}`, (c) => M.req(c, FN.patchesReq, b)), request(`Wave sequences ${t}`, (c) => M.req(c, FN.seqReq, b))]),
      request('All data (RAM1, RAM2)', (c) => M.req(c, FN.allReq)),
    ],
    fullDump: [
      step('Global settings', FN.systemReq, [], systemFns, 0.2), step('Multisets', FN.setupsReq, [], setupFns, u.sr ? 5 : 2), step('User scales', FN.scalesReq, [], [FN.scales], 1), step('Performance map', FN.mapReq, [], mapFns, 1.2),
      ...C.ramBanks(u).flatMap((b) => bankSteps(b)), ...roms.flatMap((b) => bankSteps(b, { optional: true, group: 'ROM banks' })),
    ],
    _unit: unit,
  };
}
