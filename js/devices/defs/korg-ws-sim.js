// Demo mode: a Wavestation in memory, answering as its own program does (tests/korg-wavestation-emu.test.js).

import * as C from './korg-ws-codec.js';
import * as P from './korg-ws-params.js';
import * as Q from './korg-ws-seq.js';
import { seqParams } from './korg-ws-seq-view.js';
import { WAVES } from './korg-ws-data.js';
import { writeParam } from '../../core/model/memmap.js';

const { FN, SIZE, COUNT, M } = C;
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const join = (a) => Uint8Array.from(a.flatMap((x) => [...x]));
const wave = (name) => P.FIRST_WAVE + Math.max(0, WAVES.indexOf(name));

// name, structure, waves of the oscillators (a number below 32: a wave sequence), oscillator bytes, mix points X and Y
const KINDS = [
  ['Glass Pad', 2, ['Glass Vox', 'Crystal', 'SynString', 'BellWave'], { 34: 45, 37: 60, 44: 255, 66: 70 }, [0, 200, 255, 120, 60], [127, 255, 60, 0, 127]],
  ['Wave Motion', 1, [0, 1, 1, 1], { 66: 90 }, [40, 200, 80, 180, 40], [127, 127, 127, 127, 127]],
  ['Soft Keys', 1, ['Soft EP', 'EP Tine', 'EP Tine', 'EP Tine'], { 35: 60, 36: 70, 40: 40, 41: 0, 44: 255, 37: 20 }, [30, 160, 90, 60, 60], [127, 127, 127, 127, 127]],
  ['Plain Bass', 0, ['SynBass3', 'saw', 'saw', 'saw'], { 66: 55, 53: 6, 54: 50, 43: 255 }, [127, 127, 127, 127, 127], [127, 127, 127, 127, 127]],
];
function demoPatch(n) {
  const [name, structure, waves, bytes, x, y] = KINDS[n % KINDS.length], d = P.initPatch();
  C.putText(d, `${name} ${Math.floor(n / KINDS.length) + 1}`);
  d[86] = structure; d.set(x, 66); d.set(y, 71); d.set([40, 55, 48, 60], 16); d[77] = structure ? 4 : 0; d[76] = 127;
  waves.forEach((w, o) => { P.setOscWave(d, o, typeof w === 'number' ? { bank: 0, wave: w } : { bank: 2, wave: wave(w) }); for (const [k, v] of Object.entries(bytes)) d[C.oscAt(o) + Number(k)] = v; });
  return C.derive(d);
}
function demoPerf(n) {
  const d = P.initPerf();
  C.putText(d, `Demo ${String(n).padStart(2, '0')}`);
  P.setPartPatch(d, 0, { bank: 0, patch: n % COUNT.patch });
  if (n % 3 === 1) { P.setPartPatch(d, 1, { bank: 0, patch: (n + 1) % COUNT.patch }); d[P.partAt(1) + 9] = 12; d[P.partAt(1) + 2] = 80; }
  P.setFxType(d, P.FX_AT, 0, [23, 17, 27][n % 3]); P.setFxType(d, P.FX_AT, 1, [4, 5, 9][n % 3]);
  d[P.FX_AT] |= 0x80;
  return d;
}
function demoSeq(n) {
  const ROWS = [['Glass Hit', 'Crystal', 'BellWave', 'Vibes'], ['VS35', 'VS41', 'VS60', 'VS77', 'VS92', 'VS110'], ['BD head', 'HH Loop', 'Woodblock', 'HH Loop', 'Tambourine', 'HH Loop']];
  const row = ROWS[n % ROWS.length], d = Q.initSeq(`Demo ${n}`);
  d[10] = row.length - 1;
  const out = Q.withSteps(d, row.map((w, i) => ({ ...Q.NEW_STEP, wave: Q.ROM_WAVE | wave(w), dur: n % 3 === 1 ? 48 : 12, xf: n % 3 === 1 ? 40 : n % 3 ? 0 : 8, level: 99 - 9 * (i % 3) })));
  out[10] = row.length - 1;
  return Q.settle(out);
}

export function simulate(u) {
  const PATCH = P.patchParams(u), PERF = P.perfParams(u), SEQ = seqParams(), GLOBAL = P.globalParams(u);
  const setups = u.sr ? COUNT.setupSr : COUNT.setup;
  const bank = (b) => ({ perfs: list(COUNT.perf, (i) => demoPerf(i + b)), patches: list(COUNT.patch, (i) => demoPatch(i + b)), seqs: Q.packBank(list(COUNT.seq, (i) => demoSeq(i + b))) });
  const st = {
    banks: u.banks.map((_, b) => bank(b)), global: P.initGlobal(u), protect: 0, scales: new Uint8Array(SIZE.scales), map: P.initMap(),
    setups: list(setups, (i) => { const d = P.initSetup(u); for (let c = 0; c < 3; c++) d.set([1, 0, (i + c) % 50, 110], P.setupPart(c)); if (u.sr) C.putText(d, `Demo set ${i + 1}`, P.SETUP); return d; }),
    choice: { 0x00: 0, 0x38: 0, 0x4f: 0, 0xc1: 0, 0x10a: 0, 0xb0: 0, 0xaf: 0, 0xb2: 0, 0xb3: 2 }, setup: 0,
  };
  st.perf = Uint8Array.from(st.banks[0].perfs[0]); st.patch = Uint8Array.from(st.banks[0].patches[0]);
  const loadPatch = () => { const { bank: b, patch } = P.partPatch(st.perf, st.choice[0x38]); if (patch >= 0 && st.banks[b]) st.patch = Uint8Array.from(st.banks[b].patches[patch]); };
  const put = (params, d, no, v, where) => { const p = params.find((x) => (typeof x.no === 'function' ? x.no(d) : x.no) === no && where(x)); if (p) writeParam(d, p, v); return !!p; };
  function change(no, wire) {
    if (!(st.global[10] & 1)) return;
    const v = P.fromWire(no, wire), c = st.choice;
    if (no in c) c[no] = v;
    if (no === 0x02) { const d = st.banks[c[0]]?.perfs[v]; if (d) { st.perf = Uint8Array.from(d); loadPatch(); } return; }
    if (no === 0x2c) { st.protect = v; return; }
    if (no >= 0xb0 && no <= 0xc0 || no === 0x152) {
      const b = c[0xb0];
      if (!C.isRam(u, b)) return;
      const seqs = Q.unpackBank(st.banks[b].seqs), d = seqs[c[0xaf]];
      if (no === 0xb4) { if (c[0xb2] < d[8]) Q.setStep(d, c[0xb2], { ...Q.getStep(d, c[0xb2]), wave: (c[0xb3] << 14) | v }); } else put(SEQ, d, no, v, (p) => p.no !== 0xb4 && (p.step === undefined || p.step === c[0xb2]));
      Q.settle(d);
      st.banks[b].seqs = Q.packBank(seqs);
      return;
    }
    if (put(PERF, st.perf, no, v, (p) => (p.at?.part ?? c[0x38]) === c[0x38] && (p.at?.fx ?? c[0x10a]) === c[0x10a])) { if (no === 0x3a || no === 0x39) loadPatch(); return; }
    if (put(PATCH, st.patch, no, v, (p) => /^(Wave|FX Bus)$/.test(p.group) || ((p.at?.osc ?? c[0x4f]) === c[0x4f] && (p.at?.point ?? c[0xc1]) === c[0xc1]))) { C.derive(st.patch); return; }
    const p = GLOBAL.find((x) => x.no === no);
    if (p) { writeParam(st.global, p, v); P.settleGlobal(u, st.global, p); }
  }
  const system = (ch) => [M.block(ch, FN.system, st.global.slice(0, SIZE.system)), ...(u.extra ? [M.block(ch, FN.extra, st.global.slice(P.EXTRA, P.EXTRA + SIZE.extra))] : []), ...(u.sr ? [M.block(ch, FN.extraSr, st.global.slice(P.EXTRA_SR, P.EXTRA_SR + SIZE.extraSr))] : [])];
  const setupBlock = (fn) => (fn === FN.setupsSr ? C.joinSetupsSr(st.setups) : join(st.setups.slice(0, 16).map((d) => d.slice(0, SIZE.setup))));

  function handle(raw) {
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 0x42, C.FAMILY_ID, 0, u.member, 0, u.sr ? 15 : u.inputs ? 25 : 19, 0, u.inputs || u.sr ? 1 : 3, 0, 0xf7]];
    const m = C.parse(raw), ch = st.global[7];
    if (!m) return null;
    if (m.ch !== ch) return [];
    if (m.no !== undefined) { change(m.no, m.value); return []; }
    const b = m.head[0], n = m.head[1], B = st.banks[b], say = (fn) => [C.frame(ch, fn)];
    switch (m.fn) {
      case FN.systemReq: return system(ch);
      case FN.scalesReq: return [M.block(ch, FN.scales, st.scales)];
      case FN.setupsReq: return [FN.setups, ...(u.extra ? [FN.setupsNew] : []), ...(u.sr ? [FN.setupsSr] : [])].map((f) => M.block(ch, f, setupBlock(f)));
      case FN.mapReq: return [FN.map, ...(u.extra ? [FN.mapAd] : []), ...(u.sr ? [FN.mapSr] : [])].map((f) => M.block(ch, f, st.map));
      case FN.patchReq: return B?.patches[n] ? [M.patch(ch, b, n, B.patches[n])] : say(FN.error);
      case FN.perfReq: return B?.perfs[n] ? [M.perf(ch, b, n, B.perfs[n])] : say(FN.error);
      case FN.patchesReq: return B ? [M.bank(ch, FN.patches, b, join(B.patches))] : say(FN.error);
      case FN.perfsReq: return B ? [M.bank(ch, FN.perfs, b, join(B.perfs))] : say(FN.error);
      case FN.seqReq: return B ? [M.bank(ch, FN.seq, b, B.seqs)] : say(FN.error);
      case FN.allReq: return [M.block(ch, FN.all, C.joinAll({ system: st.global.slice(0, SIZE.system), setups: setupBlock(FN.setups), scales: st.scales, map: st.map, ...Object.fromEntries([0, 1].flatMap((k) => [[`perfs${k}`, join(st.banks[k].perfs)], [`patches${k}`, join(st.banks[k].patches)], [`seq${k}`, st.banks[k].seqs]])) }))];
      case FN.setupSelect: case FN.setupSelectSr: st.setup = b; return [];
      default: break;
    }
    if (m.fn === FN.patchWrite || m.fn === FN.perfWrite) {
      if (!B || !C.canStore(u, b) || st.protect) return say(FN.writeError);
      if (m.fn === FN.patchWrite) B.patches[n] = Uint8Array.from(st.patch); else B.perfs[n] = Uint8Array.from(st.perf);
      return say(FN.written);
    }
    if (!m.data) return [];
    if (!m.good) return say(FN.error);
    const d = m.data;
    if (m.fn === FN.patch) { st.patch = Uint8Array.from(d); return say(FN.ok); }
    if (m.fn === FN.perf) { st.perf = Uint8Array.from(d); loadPatch(); return say(FN.ok); }
    if (m.fn === FN.system) { st.global.set(d.slice(0, SIZE.system)); return say(FN.ok); }
    if (m.fn === FN.extra && u.extra) { st.global.set(d.slice(0, SIZE.extra), P.EXTRA); return say(FN.ok); }
    if (m.fn === FN.extraSr && u.sr) { st.global.set(d.slice(0, SIZE.extraSr), P.EXTRA_SR); return say(FN.ok); }
    if (st.protect) return say(FN.writeError);
    if (m.fn === FN.patches && B && C.canStore(u, b)) B.patches = C.slices(d, SIZE.patch); else if (m.fn === FN.perfs && B && C.canStore(u, b)) B.perfs = C.slices(d, SIZE.perf); else if (m.fn === FN.seq && B && C.canStore(u, b)) B.seqs = Uint8Array.from(d);
    else if (m.fn === FN.scales) st.scales = d.slice(0, SIZE.scales); else if ([FN.map, C.mapFn(u)].includes(m.fn)) st.map = d.slice(0, SIZE.map);
    else if (m.fn === FN.setupsSr && u.sr) st.setups = C.splitSetupsSr(d); else if ([FN.setups, FN.setupsNew].includes(m.fn)) C.slices(d.slice(0, SIZE.setups), SIZE.setup).forEach((x, i) => { st.setups[i] = Uint8Array.from([...x, ...st.setups[i].slice(SIZE.setup)]); });
    else return say(FN.error);
    return say(FN.ok);
  }
  return { state: st, handle };
}
