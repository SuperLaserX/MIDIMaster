// A simulated FS1R (the demo and the tests): what its operating system does with the messages of the editor (docs/devices/yamaha-fs1r.md).
// Its sounds and sequences are plain ones of our own; its memory is split for six sequences, so it has 64 voices.
import * as F from './yamaha-fs1r-format.js';
import * as D from './yamaha-fs1r-data.js';
import { fseqInit, fseqDemo } from './yamaha-fs1r-fseq.js';
import { paramRange, readParam, writeParam } from '../../core/model/memmap.js';

const TYPES = [F.REVERB, F.VARIATION, F.INSERTION];
/** Every value inside its range, as the unit clips what it is sent. */
function repair(d, params) {
  for (const x of params) {
    if (/^(o\d[a-z0-9]+|p\d[a-z0-9]+|[rvi][0-9a-f]+|f[om]\dt)$/.test(x.key) && x.dynamic) continue;
    const v = { ...x, ...(x.dynamic?.(d, {}) ?? {}) }, { min, max } = paramRange(v), now = readParam(d, x);
    if (now < min || now > max) writeParam(d, x, Math.max(min, Math.min(max, now)));
  }
  return d;
}
const env = (d, at, times, levels) => { d.set(levels, at); d.set(times, at + 4); };
export function demoVoice(n, name = `Demo ${String(n + 1).padStart(3, '0')}`) {
  const d = F.setVoiceName(F.voiceInit(), name);
  d[F.CATEGORY] = 1 + (n % 22);
  if (n % 3 === 0) { // two pairs of sines
    d[F.ALGORITHM] = 8; d[F.FEEDBACK] = n % 8;
    [2, 3, 4, 5, 6, 7].forEach((o, i) => { const at = F.op(o); d[at + 1] = 1 + ((n * i) % 5); d[at + 0x16] = i < 4 ? 70 + ((n + 5 * i) % 25) : 0; env(d, at + 0x0c, [i * 3, 60, 70, 45], [99, 80, 40, 0]); });
    d[F.op(0) + 0x16] = 0;
  } else { // formants, a breath of noise
    const V = [[700, 1200, 2500], [300, 2200, 2900], [450, 800, 2600], [550, 1800, 2500]][n & 3];
    V.forEach((hz, o) => { const at = F.op(o), k = Math.round(128 * Math.log2(hz / 880.5)) + 17 * 128; d[at + 4] = 63; d[at + 5] = 0x48 | o; d[at + 1] = k >> 7; d[at + 2] = k & 127; d[at + 6] = 20 + 6 * o; d[at + 0x16] = 95 - 8 * o; env(d, at + 0x0c, [25, 50, 50, 48], [99, 90, 85, 0]); });
    const u = F.op(0) + 0x23; d[u + 1] = 19; d[u + 4] = 60; d[u + 0x0b] = 40 + (n % 20); env(d, u + 0x0d, [20, 45, 50, 45], [99, 40, 30, 0]);
    d[0x28 + 1] = 7; d[0x2a + 1] = 1; // a sequence moves them
  }
  return d;
}
function demoPerformance(n, name = `Demo ${String(n + 1).padStart(3, '0')}`) {
  const d = F.setPerfName(F.performanceInit(), name);
  d[F.CATEGORY] = 1 + (n % 22);
  d[F.part(0) + 2] = n % 64;
  if (n % 2) { d[F.part(1) + 1] = 1; d[F.part(1) + 2] = (n + 7) % 64; }
  if (n % 3 === 1) { d[F.FSEQ_PART] = 1; d[F.FSEQ_NO] = [0, 1, 3, 4][(n >> 1) % 4]; d[0x21] = 2; }
  d[F.REVERB] = 1 + (n % 16); d[F.VARIATION] = n % 29; d[F.INSERTION] = n % 41; TYPES.forEach((t) => F.effectStart(d, t));
  if (n % 4 === 1) d[F.part(0) + 0x14] = 1;
  d[0x31] = 1; d[0x40] = 36;
  return d;
}

export function fs1rSimulator() {
  const mem = { system: F.systemInit(), voices: Array.from({ length: 64 }, (_, i) => demoVoice(i)), performances: Array.from({ length: 128 }, (_, i) => demoPerformance(i)), fseqs: [0, 1, null, 0, 0, null].map((k, i) => (k === null ? null : F.setFseqName(fseqDemo(4 * i + k), `Demo ${i + 1}`))) };
  mem.system[F.FSEQ_MEMORY] = 1;
  mem.parts = Array.from({ length: 4 }, () => F.voiceInit());
  mem.fseq = fseqInit();
  let bank = [63, 64];
  const loadVoice = (p) => {
    const at = F.part(p), b = mem.edit[at + 1], n = mem.edit[at + 2];
    if (b === 1) { if (mem.voices[n]) mem.parts[p] = Uint8Array.from(mem.voices[n]); } else if (b) mem.parts[p] = demoVoice(n, D.VOICE_NAMES[b - 2][n]);
  };
  /** A sequence that is loaded gives the performance its loop, speed velocity, pitch mode and start delay. */
  const header = () => { if (mem.edit[F.FSEQ_PART]) [[0x10, 0x1c], [0x11, 0x1d], [0x12, 0x1e], [0x13, 0x1f], [0x14, 0x20], [0x16, 0x22], [0x17, 0x23], [0x1a, 0x26]].forEach(([a, b]) => { mem.edit[b] = mem.fseq[a]; }); };
  const loadFseq = () => { if (!mem.edit[F.FSEQ_PART]) return; const n = mem.edit[F.FSEQ_NO]; mem.fseq = mem.edit[F.FSEQ_BANK] ? F.setFseqName(fseqDemo(n), D.FSEQ_NAMES[n]) : Uint8Array.from(mem.fseqs[n] ?? mem.fseq); header(); };
  const load = (d) => { mem.edit = Uint8Array.from(d); [0, 1, 2, 3].forEach(loadVoice); loadFseq(); };
  load(mem.performances[0]);

  function change(m) {
    const d = m.kind === 'system' ? mem.system : m.kind === 'voice' ? mem.parts[m.no] : mem.edit, x = F.PLACE[m.kind].get(m.at);
    if (m.at === F.FSEQ_MEMORY && m.kind === 'system') return;
    const was = Uint8Array.from(d);
    d.set(F.applyChange(d, m));
    if (!x) return;
    const params = m.kind === 'system' ? F.SYSTEM_PARAMS : m.kind === 'voice' ? F.VOICE_PARAMS : F.PERF_PARAMS;
    repair(d, params.filter((y) => y.offset === x.offset || y.offset === m.at));
    if (m.kind !== 'performance') return;
    if (TYPES.includes(m.at) && d[m.at] !== was[m.at]) F.effectStart(d, m.at);
    if (m.at >= F.PARTS && [1, 2].includes((m.at - F.PARTS) % F.PART_SIZE)) loadVoice(Math.floor((m.at - F.PARTS) / F.PART_SIZE));
    if ([F.FSEQ_PART, F.FSEQ_BANK, F.FSEQ_NO].includes(m.at)) loadFseq();
  }
  /** The six places hold 128 frames each: a longer sequence takes the following ones, which must be free. */
  const fits = (n, k) => { const taken = mem.fseqs.flatMap((f, i) => (f && i !== n ? Array.from({ length: F.frames(f) / 128 }, (_, x) => i + x) : [])); return n + k <= 6 && Array.from({ length: k }, (_, x) => n + x).every((i) => !taken.includes(i)); };
  const find = ([h, , l]) => (h === 0 ? mem.system : h === 0x10 ? mem.edit : h === 0x11 ? mem.performances[l] : (h & 0x7c) === 0x40 ? mem.parts[h & 3] : h === 0x51 ? mem.voices[l] : h === 0x60 ? F.fseqBytes(mem.fseq) : h === 0x61 && mem.fseqs[l] ? F.fseqBytes(mem.fseqs[l]) : null);
  return {
    mem,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 0) bank[0] = b[2]; if (b[1] === 32) bank[1] = b[2]; return []; }
      if ((b[0] & 0xf0) === 0xc0) {
        if (bank[1] === 64) load(mem.performances[b[1]]); else if (D.PERFORMANCE_NAMES[bank[1] - 65]) load(demoPerformance(b[1], D.PERFORMANCE_NAMES[bank[1] - 65][b[1]]));
        return [];
      }
      if (b[0] !== 0xf0 || b[1] !== F.YAMAHA || b[3] !== F.MODEL) return null;
      const ctx = { deviceId: b[2] & 15 };
      if ((b[2] & 0xf0) === 0x20) { const a = b.slice(4, 7), d = find(a); return d ? [F.dumpMsg(ctx, a, d)] : []; }
      const x = F.parseDump(b);
      if (x) {
        if (x.kind === 'system') { const keep = mem.system[F.FSEQ_MEMORY]; mem.system = repair(x.data, F.SYSTEM_PARAMS); mem.system[F.FSEQ_MEMORY] = keep; } else if (x.kind === 'performance') { if (x.stored) mem.performances[x.no] = repair(x.data, F.PERF_PARAMS); else load(repair(x.data, F.PERF_PARAMS)); } else if (x.kind === 'voice') { if (!x.stored) mem.parts[x.no] = repair(x.data, F.VOICE_PARAMS); else if (x.no < mem.voices.length) mem.voices[x.no] = repair(x.data, F.VOICE_PARAMS); } else if (!x.stored) { mem.fseq = x.data; header(); } else if (fits(x.no, F.frames(x.data) / 128)) mem.fseqs[x.no] = x.data;
        return [];
      }
      const m = F.parseChange(b);
      if (m) change(m);
      return m ? [] : null;
    },
  };
}
