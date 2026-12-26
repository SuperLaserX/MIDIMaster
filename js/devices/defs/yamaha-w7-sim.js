// A simulated W7 (the demo and the tests): answers, takes settings, dumps and sound changes as its own program does (docs/devices/yamaha-w7.md).
// Its sounds are plain ones of our own.
import * as F from './yamaha-w7-format.js';
import * as D from './yamaha-w7-data.js';

const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)), copy = (d) => Uint8Array.from(d);
const EMPTY = '**********', KIND = { VC: 'voice', DR: 'drum', EL: 'tone', MU: 'multi', SY: 'system', EM: 'map' };
function voice(name, n) {
  const d = F.setName(F.INIT.voice(), name);
  for (let e = 0; e < 1 + (n % 3); e++) { const a = F.elementAt(e); d[a] = 0xc3 + (e & 1); d[a + 1] = (n * 13 + 40 * e) % 240; d[a + 2] = 110 - 20 * e; d[a + 3] = 32 + (e ? (e & 1 ? 14 : -14) : 0); d[a + 0x26] = (n * 5) % 20; }
  d[F.INSERT_TYPE] = 1 + (n * 3) % D.INSERTIONS.length; F.effectStart(d, 0); d[0x0a] = 1 + (n >> 3) % 16;
  return d;
}
const DRUMS = { 24: 171, 25: 192, 26: 179, 27: 223, 28: 180, 29: 193, 30: 201, 31: 194, 32: 200, 33: 195, 34: 199, 35: 196, 37: 206, 39: 204, 40: 207, 41: 205, 42: 237, 44: 228, 48: 218, 49: 219, 50: 221, 51: 222 }; // note C1 up: a common kit
function kit(name, n) {
  const d = F.setName(F.INIT.drum(), name);
  for (const [note, tone] of Object.entries(DRUMS)) d.set([0x84, (tone + n) % 243, 110, 32, 64, 64, 0x48, 0, 0xf4], F.keyAt(Number(note) + 12 - F.FIRST_KEY));
  return d;
}
function tone(n) { const d = F.setName(F.INIT.tone(), `Tone ${n + 1}`); d[0x27] = 1 + n * 7; return d; }

export function w7Simulator() {
  const EDIT = (part) => mem.parts[part];
  const mem = {
    system: F.systemInit(), multi: F.setName(F.multiInit(), 'Demo Song'), map: new Uint8Array(16), tones: many(128, (n) => (n < 4 ? tone(n) : F.setName(F.INIT.tone(), ''))),
    voices: many(128, (n) => voice(`Demo ${n + 1}`, n)), drums: many(2, (n) => kit(`Demo Kit ${n + 1}`, n)), songVoices: many(128, () => F.setName(new Uint8Array(F.SIZE.voice), EMPTY)), songDrums: many(2, () => F.setName(new Uint8Array(F.SIZE.drum), EMPTY)), parts: [],
  };
  mem.map[0] = 0x0f;
  const isDrum = (n) => n === F.DRUM_PART || !!(mem.multi[F.partAt(n)] & 16);
  function load(n) {
    const a = F.partAt(n), bank = mem.multi[a] & 15, no = mem.multi[a + 1], drum = isDrum(n), own = { 1: drum ? mem.drums : mem.voices, 2: drum ? mem.songDrums : mem.songVoices }[bank];
    mem.parts[n] = own ? copy(own[Math.min(no, own.length - 1)]) : drum ? kit(F.soundName(true, bank, no) ?? 'Drums', no) : voice(F.soundName(false, bank, no) ?? 'Voice', no);
  }
  for (let n = 0; n < 16; n++) load(n);
  const place = (kind, bank, no) => {
    if (kind === 'system') return [mem, 'system'];
    if (kind === 'map') return [mem, 'map'];
    if (kind === 'multi') return bank === F.EDIT ? [mem, 'multi'] : null;
    if (kind === 'tone') return bank === F.TONE_BANK && no < 128 ? [mem.tones, no] : null;
    const drum = kind === 'drum', list = bank === 3 ? (drum ? mem.drums : mem.voices) : bank === 0 ? (drum ? mem.songDrums : mem.songVoices) : null;
    if (bank === F.EDIT) return no < 16 && isDrum(no) === drum ? [mem.parts, no] : null;
    return list && no < list.length ? [list, no] : null;
  };
  return {
    mem, buffer: (kind, part = 0) => (kind === 'voice' || kind === 'drum' ? EDIT(part) : mem[kind]),
    handle(raw) {
      const b = Array.from(raw);
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x13, 1, 0, 0, 0, 0, 0xf7]];
      if (b[1] !== F.YAMAHA) return null;
      const dev = mem.system[F.DEVICE_AT];
      if (dev !== 17 && dev !== (b[2] & 15) + 1) return [];
      const ctx = { deviceId: b[2] & 15 };
      if (F.isAsk(b)) {
        const kind = KIND[String.fromCharCode(b[12], b[13])], bank = b[28], no = b[29], at = kind && place(kind, bank, no);
        if (!at || (kind === 'tone' && !(mem.map[no >> 3] & (1 << (no & 7))))) return [];
        return [F.dumpMsg(ctx, kind, bank, no, at[0][at[1]])];
      }
      const x = F.parseDump(b);
      if (x) {
        if (mem.system[F.PROTECT_AT]) return [];
        const at = place(x.kind, x.bank, x.no);
        if (!at || (x.bank === 0 && (x.kind === 'voice' || x.kind === 'drum') && F.isEmpty(at[0][at[1]]))) return [];
        const was = mem.multi;
        at[0][at[1]] = x.data;
        if (x.kind === 'multi') for (let n = 0; n < 16; n++) if (was[F.partAt(n)] !== x.data[F.partAt(n)] || was[F.partAt(n) + 1] !== x.data[F.partAt(n) + 1]) load(n);
        return [];
      }
      const m = F.parseChange(b);
      if (!m) return null;
      const to = F.placeOf(m);
      if (!to) return [];
      const d = to.kind === 'voice' || to.kind === 'drum' ? (isDrum(to.part) === (to.kind === 'drum') ? mem.parts[to.part] : null) : mem[to.kind];
      if (!d) return [];
      if (to.kind === 'multi' && (to.at === 0x0e || to.at === 0x10)) { const next = copy(d); next[to.at] = m.value; if (F.insertsOn(next).length > 3) return []; }
      F.writeChange(d, to.kind, to.at, m.value);
      const fx = F.EFFECTS.findIndex((e, i) => e.at === to.at && (i ? to.kind === 'multi' : to.kind === 'voice' || to.kind === 'drum'));
      if (fx >= 0 && (fx || to.at === F.INSERT_TYPE)) F.effectStart(d, fx);
      if (m.group === 5 && m.param < 2) { if (m.param === 0) { d[to.at + 1] = 0; } load(m.sub - 1); }
      if (to.kind === 'multi' && (to.at === 0x0e || to.at === 0x10)) for (let n = 0; n < 16; n++) d[F.partAt(n)] = (d[F.partAt(n)] & ~64) | (F.insertsOn(d).includes(n) ? 64 : 0);
      return [];
    },
  };
}
