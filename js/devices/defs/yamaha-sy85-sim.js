// A simulated SY85 (the demo and the tests): answers, bank select and dumps as in its own program; taking settings and dumps as the TG500 does,
// because that part of the SY85's program is missing (docs/devices/yamaha-sy85.md). Its sounds are plain ones of our own.
import * as F from './yamaha-sy85-format.js';

const DEMO = [['PD Demo', 126, 25, 40], ['KY Demo', 2, 63, 30], ['BR Demo', 97, 50, 34], ['BA Demo', 106, 60, 30], ['BL Demo', 142, 63, 20], ['ST Demo', 54, 35, 36], ['LD Demo', 220, 60, 50]];
function demoVoice(n, bank) {
  const [name, wave, attack, release] = DEMO[(n + bank) % DEMO.length], d = F.setName(F.INIT.voice(), n < DEMO.length ? name : `${name.slice(0, 5)}${n}`);
  d[0x58] = wave; d[0x73] = attack; d[0x77] = release; d[0x8b] = 127 - ((n * 11) % 50); d[0x85] = (n * 7) % 60; d[0x84] = 1 + (bank & 1 ? 4 : 0); d[0x6a] = n % 3 ? 0 : 12;
  d[2] = 1 + (n * 3) % 90; F.effectStart(d, 0);
  return d;
}
function demoPerformance(n) {
  const d = F.setName(F.INIT.performance(), `CO Demo${n % 10}`);
  for (let i = 0; i < 1 + (n % 4); i++) d.set([i, 128 | ((n + 3 * i) % 63), 110 - 10 * i, 0x30 | (i & 1 ? 2 : 0), 64, 32 + (i & 1 ? 12 : -12) * (n % 4 ? 1 : 0)], F.layerAt(i));
  return d;
}
function demoMulti(n) {
  const d = F.setName(F.multiInit(), `Demo ${n}`);
  [[0, 0, 0xc0 | n], [1, 1, 0xc3], [2, 2, 0x80 | n], [9, 0, 0xff]].forEach(([part, bank, sound]) => { d[F.partAt(part)] = bank; d[F.partAt(part) + 1] = sound; });
  return d;
}
const KINDS = { '0065VC': 'voice', '0065DR': 'drum', '0065PF': 'performance', '0065MU': 'multi', '0065SY': 'system', '0065SS': 'sequencer' };

export function sy85Simulator() {
  const copy = (d) => Uint8Array.from(d), many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const banks = F.BANKS.map((_, b) => ({ voices: many(63, (i) => demoVoice(i, b)), drum: F.setName(F.INIT.drum(), `DR Demo${b + 1}`) })), perfs = F.PERFORMANCE_BANKS.map(() => many(64, demoPerformance)), multis = many(F.MULTIS, demoMulti);
  const mem = { banks, performances: perfs, multis, system: F.systemInit(), sequencer: F.sequencerInit(), voice: copy(banks[0].voices[0]), drum: new Uint8Array(F.SIZE.drum), performance: copy(perfs[0][0]), multi: copy(multis[0]), playing: 'performance', cc: 0, code: 64 };
  const slot = (kind, type, no) => { const v = F.BANKS.findIndex((b) => b[3] === type), f = F.PERFORMANCE_BANKS.findIndex((b) => b[3] === type); return kind === 'voice' && v >= 0 && no < 63 ? [banks[v].voices, no] : kind === 'drum' && v >= 0 && no === F.DRUM_NO ? [banks[v], 'drum'] : kind === 'performance' && f >= 0 && no < 64 ? [perfs[f], no] : kind === 'multi' && type === 0 && no < F.MULTIS ? [multis, no] : null; };
  function choose(code, no) {
    const v = F.BANKS.findIndex((b) => b[1] === code), f = F.PERFORMANCE_BANKS.findIndex((b) => b[1] === code);
    if (no > 63 || (v < 0 && f < 0)) return;
    mem.code = code; mem.playing = f >= 0 ? 'performance' : no === F.DRUM_NO ? 'drum' : 'voice';
    mem[mem.playing] = copy(f >= 0 ? perfs[f][no] : no === F.DRUM_NO ? banks[v].drum : banks[v].voices[no]);
  }
  return {
    mem, buffer: (kind) => mem[kind],
    /** What the player does at the unit: song mode, the only way a multi plays. */
    song(no = 0) { mem.playing = 'multi'; mem.multi = copy(multis[no]); },
    handle(raw) {
      const b = Array.from(raw), sys = mem.system, status = b[0] & 0xf0;
      if (status === 0xb0) { if (b[1] === 32) mem.cc = b[2]; return []; }
      if (status === 0xc0) { if (mem.playing !== 'multi' && sys[F.PROGRAM_AT]) choose(sys[F.PROGRAM_AT] === 1 ? mem.code : mem.cc, b[1]); return []; }
      if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return null;
      const ctx = { deviceId: b[2] & 15 };
      if (sys[F.DEVICE_AT] !== 17 && sys[F.DEVICE_AT] !== ctx.deviceId + 1) return [];
      if ((b[2] & 0xf0) === 0x20) {
        const kind = KINDS[String.fromCharCode(...b.slice(8, 14))], from = b[28], no = b[29];
        if (!kind) return [];
        if (kind === 'system' || kind === 'sequencer') return [F.dumpMsg(ctx, kind, from, no, mem[kind])];
        const at = slot(kind, from, no), fits = kind === 'drum' ? no === F.DRUM_NO : kind === 'voice' ? no < 63 : no < (kind === 'multi' ? F.MULTIS : 64), d = from === F.EDIT ? (fits ? mem[kind] : null) : at?.[0][at[1]];
        return d ? [F.dumpMsg(ctx, kind, from, no, d)] : [];
      }
      const x = F.parseDump(b);
      if (x) {
        if (sys[F.PROTECT_AT] || !F.SIZE[x.kind]) return [];
        if (x.kind === 'system' || x.kind === 'sequencer' || x.from === F.EDIT) { mem[x.kind] = x.data; return []; }
        const at = slot(x.kind, x.from, x.no);
        if (at) at[0][at[1]] = x.data;
        return [];
      }
      const m = F.parseChange(b);
      if (!m) return null;
      if (m.tune !== undefined) { sys[1] = m.tune; return []; }
      const to = F.placeOf(m);
      if (!to || (!['system', 'sequencer'].includes(to.kind) && to.kind !== mem.playing)) return [];
      const d = mem[to.kind];
      if (to.at === undefined) { F.writeSetting(d, to.fx, to.setting, Math.min(m.value, F.settingMax(d, to.fx, to.setting))); return []; }
      if (m.group < 4 && (to.at === 2 || to.at === 3)) { if (m.value <= 90) { d[to.at] = m.value; F.effectStart(d, to.at - 2); } return []; }
      d[to.at] = m.value & 255;
      return [];
    },
  };
}
