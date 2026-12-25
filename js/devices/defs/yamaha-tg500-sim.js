// A simulated TG500 (the demo and the tests): what the operating system does with the editor's messages (docs/devices/yamaha-tg500.md).
// Its sounds are plain ones of our own.
import * as F from './yamaha-tg500-format.js';
import { simulateSamples } from './yamaha-tg500-samples.js';

const DEMO = [['PD Demo', 126, 25, 40], ['KY Demo', 2, 63, 30], ['BR Demo', 97, 50, 34], ['BA Demo', 106, 60, 30], ['BL Demo', 142, 63, 20], ['ST Demo', 54, 35, 36], ['LD Demo', 220, 60, 50]];
function demoVoice(n, bank) {
  const [name, wave, attack, release] = DEMO[n % DEMO.length], d = F.setName(F.voiceInit(), n < DEMO.length ? name : `${name.slice(0, 5)}${n}`);
  d[0x58] = wave; d[0x73] = attack; d[0x77] = release; d[0x8b] = 127 - ((n * 11) % 50); d[0x85] = (n * 7) % 60; d[0x84] = 1 + (bank ? 4 : 0); d[0x6a] = n % 3 ? 0 : 12;
  d[2] = 1 + (n * 3) % 90; F.effectStart(d, 0);
  return d;
}
function demoPerformance(n) {
  const d = F.setName(F.performanceInit(), `CO Demo${n % 10}`);
  for (let i = 0; i < 1 + (n % 4); i++) d.set([i & 1, 128 | ((n + 3 * i) % 63), 110 - 10 * i, 0x30 | (i & 1 ? 2 : 0), 64, 32 + (i & 1 ? 12 : -12) * (n % 4 ? 1 : 0)], F.layerAt(i));
  return d;
}
function demoMulti(n) {
  const d = F.setName(F.multiInit(), `Demo ${n}`);
  [[0, 0xc0 | n], [1, 0xc3], [2, 0x80 | n], [9, 0xff]].forEach(([part, sound]) => { d[F.partAt(part) + 1] = sound; });
  return d;
}

export function tg500Simulator({ modules = 1 } = {}) {
  const banks = F.BANKS.map((_, b) => ({ voices: Array.from({ length: 63 }, (_v, i) => demoVoice(i, b)), drum: F.setName(F.drumInit(), `DR Demo${b + 1}`) }));
  const perfs = F.PERFORMANCE_BANKS.map(() => Array.from({ length: 64 }, (_, i) => demoPerformance(i))), copy = (d) => Uint8Array.from(d);
  const mem = { banks, performances: perfs, multis: Array.from({ length: 16 }, (_, i) => demoMulti(i)), system: F.systemInit(), voice: copy(banks[0].voices[0]), drum: new Uint8Array(F.SIZE.drum), performance: copy(perfs[0][0]), multiNo: 0, playing: 'performance', cc: [0, 0], at: { voice: [0, 0], drum: [-1, 63], performance: [0, 0] } };
  const samples = simulateSamples({ modules, dev: () => (mem.system[F.DEVICE_AT] === 17 ? null : mem.system[F.DEVICE_AT] - 1) });
  const buffer = (kind) => (kind === 'multi' ? mem.multis[mem.multiNo] : mem[kind]);
  function choose(code, no) {
    const v = F.BANKS.findIndex((b) => b[1] === code), p = F.PERFORMANCE_BANKS.findIndex((b) => b[1] === code);
    if (code === F.MULTI_BANK) { if (no < 16) { mem.playing = 'multi'; mem.multiNo = no; } } else if (no > 63) return;
    else if (v >= 0) { const drum = no === F.DRUM_NO, kind = drum ? 'drum' : 'voice'; mem.playing = kind; mem[kind] = copy(drum ? banks[v].drum : banks[v].voices[no]); mem.at[kind] = [v, no]; } else if (p >= 0) { mem.playing = 'performance'; mem.performance = copy(perfs[p][no]); mem.at.performance = [p, no]; }
  }
  return {
    mem, buffer, samples: samples.list,
    handle(raw) {
      const b = Array.from(raw), sys = mem.system, status = b[0] & 0xf0;
      if (status === 0xb0) { if (b[1] === 0) mem.cc[0] = b[2]; if (b[1] === 32) mem.cc[1] = b[2]; return []; }
      if (status === 0xc0) { if (sys[F.PROGRAM_AT] === 2) choose(mem.cc[1], b[1]); else if (sys[F.PROGRAM_AT] === 3) choose(sys[F.TABLE_AT + 2 * b[1]], sys[F.TABLE_AT + 2 * b[1] + 1]); else if (sys[F.PROGRAM_AT] === 1) choose(mem.playing === 'multi' ? F.MULTI_BANK : mem.playing === 'performance' ? F.PERFORMANCE_BANKS[mem.at.performance[0]][1] : F.BANKS[mem.at[mem.playing][0]][1], b[1]); return []; }
      if (b[0] === 0xf0 && b[1] === 0x7e) return samples.handle(b);
      if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return null;
      const ctx = { deviceId: b[2] & 15 };
      if (sys[F.DEVICE_AT] !== 17 && sys[F.DEVICE_AT] !== ctx.deviceId + 1) return [];
      if ((b[2] & 0xf0) === 0x20) {
        const kind = { '0065VC': 'voice', '0065DR': 'drum', '0065PF': 'performance', '0065MU': 'multi', '0066SY': 'system' }[String.fromCharCode(...b.slice(8, 14))], from = b[28], no = b[29], edit = from === F.EDIT, bank = F.BANKS.findIndex((x) => x[3] === from);
        const d = kind === 'system' ? sys : kind === 'drum' && no !== F.DRUM_NO ? null : edit ? (kind ? buffer(kind) : null) : kind === 'voice' ? banks[bank]?.voices[no] : kind === 'drum' ? banks[bank]?.drum : from ? null : kind === 'performance' ? perfs[0][no] : kind === 'multi' ? mem.multis[no] : null;
        return d ? [F.dumpMsg(ctx, kind, from, no, d)] : [];
      }
      const x = F.parseDump(b);
      if (x) {
        if (sys[F.PROTECT_AT]) return [];
        if (x.kind === 'system') { mem.system = copy(x.data); return []; }
        if (x.kind === 'multi') { mem.multis[x.from === F.EDIT ? mem.multiNo : Math.min(15, x.no)] = x.data; return []; }
        if (x.from === F.EDIT) { if (mem[x.kind]) mem[x.kind] = x.data; return []; }
        if (x.kind === 'performance') { if (!x.from) { perfs[0][Math.min(63, x.no)] = x.data; if (mem.at.performance[0] === 0 && mem.at.performance[1] === x.no) mem.performance = copy(x.data); } return []; }
        const bank = F.BANKS.findIndex((q) => q[3] === x.from);
        if (bank < 0) return [];
        if (x.kind === 'drum') banks[bank].drum = x.data; else banks[bank].voices[Math.min(62, x.no)] = x.data;
        if (mem.at[x.kind][0] === bank && (x.kind === 'drum' || mem.at.voice[1] === x.no)) mem[x.kind] = copy(x.data);
        return [];
      }
      const m = F.parseChange(b);
      if (!m) return null;
      if (m.tune !== undefined) { sys[1] = m.tune; return []; }
      const to = F.placeOf(m);
      if (!to || (to.kind !== 'system' && to.kind !== mem.playing)) return [];
      const d = to.kind === 'system' ? sys : buffer(to.kind);
      if (to.at === undefined) { F.writeSetting(d, to.fx, to.setting, Math.min(m.value, F.settingMax(d, to.fx, to.setting))); return []; }
      if (to.kind !== 'system' && (to.at === 2 || to.at === 3)) { if (m.value <= 90) { d[to.at] = m.value; F.effectStart(d, to.at - 2); } return []; }
      d[to.at] = m.value & 255;
      return [];
    },
  };
}
