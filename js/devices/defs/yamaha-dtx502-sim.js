// A simulated Yamaha DTX502 (the demo and the tests): what its operating system does with the messages of the editor, as seen in the emulator
// (docs/devices/yamaha-dtx502.md). Its kits, waves and songs are plain ones of our own.
import { F, init, keep, setName, layerAt, inputAt, setPad } from './yamaha-dtx502-params.js';
import * as MAP from './yamaha-dtx502-map.js';
import * as X from './yamaha-dtx502-files.js';
import { sourcesOf, USER_TRIGGERS, PRESET_KITS, WAVES } from './yamaha-dtx502-labels.js';

export const IDENTITY = [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x4b, 6, 0, 0, 0, 0x7f, 0xf7];
const CATS = [1, 2, 2, 2, 3, 3, 0, 5, 4, 5, 5, 6, 0]; // the category of the voice set of each input
const words = (t) => t.split(' ')[0].toLowerCase().slice(0, 5);
/** The voices of a set go to the zones of its pad: the voices that start as the set does, one after the other. */
function putSet(d, input) {
  const cat = d[inputAt(input)], no = d[inputAt(input) + 1], from = sourcesOf(input);
  let list = [no]; if (cat < 7) { const name = words(MAP.VOICE_SETS[cat][no] ?? ''); list = MAP.VOICES[cat].map((t, i) => [t, i]).filter(([t]) => name && words(t).startsWith(name.slice(0, 5))).map(([, i]) => i); if (!list.length) list = [Math.min(no, MAP.VOICES[cat].length - 1)]; }
  from.forEach((s, i) => { d[layerAt(s, 0)] = cat; d[layerAt(s, 0) + 1] = list[Math.min(i, list.length - 1)]; });
}
export function demoKit(n, name) {
  const d = setName('kit')(init('kit'), name);
  CATS.forEach((cat, i) => { d[inputAt(i)] = cat; d[inputAt(i) + 1] = 1 + (5 * n + i) % (MAP.VOICE_SETS[cat].length - 1); putSet(d, i); });
  return d;
}
const text = (t) => X.pack([...t].map((c) => c.charCodeAt(0))), n14 = (v) => [v >> 7 & 127, v & 127], n28 = (v) => [v >> 21 & 127, ...[14, 7, 0].map((s) => v >> s & 127)], num = (b, at, n = 2) => Array.from(b.slice(at, at + n)).reduce((a, x) => a * 128 + x, 0);
export function simulate() {
  const kits = Array.from({ length: 100 }, (_, i) => demoKit(i, `Demo ${i < PRESET_KITS ? '' : 'User '}${String(i + 1).padStart(2, '0')}`)), triggers = Array.from({ length: 33 }, (_, i) => setName('trigger')(init('trigger'), MAP.TRIGGERS[i])), clicks = Array.from({ length: 30 }, () => init('click'));
  const edit = { kit: Uint8Array.from(kits[0]), trigger: Uint8Array.from(triggers[0]), click: init('click'), system: init('system'), effects: init('effects'), now: init('now'), songs: init('songs') };
  const st = { edit, kits, triggers, clicks, waves: new Map(), songs: new Map(), notes: [], saved: 0, session: false, job: null }, now = (off) => edit.now[off], blockOf = (a) => { for (const [key, k] of Object.entries(F.KIND)) { const b = k.by.get(a.join()); if (b) return [key, b]; } return null; };
  function selectTrigger(v) { edit.now[3] = v; edit.trigger = Uint8Array.from(triggers[v]); }
  function selectKit(v) { edit.now[1] = v; edit.kit = Uint8Array.from(kits[v]); const l = edit.kit[0x15]; if (l) selectTrigger(l - 1); }
  function files(m) {
    const reply = (a, b, ...d) => [X.message(a, b, ...d)], { a, b, data } = m;
    if (a === 0 && b === 0) { st.session = !!data[0]; if (!st.session && st.changed) { st.saved++; st.changed = false; } return reply(0, 2, 0); }
    if (!st.session) return [];
    const used = [...st.waves.values(), ...st.songs.values()];
    if (a === 0 && b === 4) return reply(0, 5, n14(X.FILE_COUNT - used.length), n28(X.ROOM - used.reduce((q, x) => q + x.bytes.length, 0)));
    if (a === 0 && b === 6) return reply(0, 7, n14(50), n14(16), n14(30), n14(WAVES - st.waves.size), n14(40 - st.songs.size));
    if (a === 0 && (b === 8 || b === 0x0a)) { const no = num(data, 0), x = (b === 8 ? st.waves : st.songs).get(no), t = x ? text(x.name) : []; return reply(0, b + 1, n14(no), n28(x?.bytes.length ?? 0), n14(t.length), t); }
    if (a === 0 && b === 0x0e) return reply(0, 0x0f, n14(num(data, 0)), 0);
    if (a === 2 && b === 0) { const no = num(data, 0), bytes = X.kitFile(kits[no], no); st.job = { out: bytes, at: 0, no: 0, b: 2 }; return reply(2, 1, n14(no), n28(bytes.length)); }
    if (a === 2 && [1, 4, 6, 8].includes(b)) {
      const numbered = b !== 4, no = numbered ? num(data, 0) : 0, size = num(data, numbered ? 2 : 0, 4), name = b > 4 ? X.textOf(X.unpack(data.slice(8))) : '';
      if ((b === 6 && st.waves.has(no)) || (b === 8 && st.songs.has(no))) return reply(1, 5);
      st.job = { in: [], size, no, kind: b, name }; return reply(1, 0);
    }
    if (a === 2 && st.job?.in) { const p = X.parsePacket(m); if (!p) return reply(1, 4); st.job.in.push(...p.data); return reply(1, 0); }
    if (a === 1 && b === 0 && st.job?.out) { const j = st.job; if (j.at >= j.out.length) { st.job = null; return reply(1, 2); } const r = X.packet(j.b, j.no++, j.out.subarray(j.at, j.at + 0x690)); j.at += 0x690; return [r]; }
    if (a === 1 && b === 2 && st.job?.in) {
      const j = st.job, bytes = Uint8Array.from(j.in); st.job = null; if (bytes.length !== j.size) return reply(1, 5);
      st.changed = true;
      if (j.kind === 1) kits[j.no] = X.readFile(bytes).kits[0].data; else if (j.kind !== 4) (j.kind === 6 ? st.waves : st.songs).set(j.no, { name: `${String(j.no + 1).padStart(2, '0')}${j.name}`.padStart(j.kind === 8 ? j.name.length + 3 : 0, '0'), bytes });
      return reply(1, 3);
    }
    return [];
  }
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw); if ((b[0] & 0xf0) === 0x90 && b[2]) { st.notes.push(b[1]); return []; }
      if (b[0] !== 0xf0) return [];
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [IDENTITY];
      if (b[1] !== 0x43 || b[3] !== 0x7f || b[4] !== 0x18) return [];
      const m = X.parse(Uint8Array.from(b)); if (m) return files(m);
      const ctx = { deviceId: 0 }, kind = b[2] & 0xf0, a = b.slice(5, 8);
      if (kind === 0x20) {
        if (a[0] === 0x79 || a[0] === 0x7a) { const x = (a[0] === 0x79 ? st.songs : st.waves).get(a[1]), d = new Uint8Array(62); d.set([...n28(x?.bytes.length ?? 0), ...text(x?.name ?? (a[0] === 0x79 ? MAP.SONGS[a[1]] ?? 'EmptySng' : 'Empty Wave'))]); const r = F.bulk(ctx, a, d); r[r.length - 2] = -(a[0] + a[1] + a[2]) & 127; return [r]; } // (its sum is that of the address)
        const x = blockOf(a); return x ? [F.bulk(ctx, a, edit[x[0]].subarray(x[1].at, x[1].at + x[1].len))] : [];
      }
      const x = F.parseBulk(b); if (x) { const q = blockOf(x.addr); if (q && q[1].len === x.data.length) { edit[q[0]].set(x.data, q[1].at); keep(q[0], edit[q[0]]); } return []; }
      if (kind !== 0x10) return [];
      if (a[0] === 0x78 && a[2] >= 9 && a[2] <= 0x0c) { // store what plays; 0C: the unit writes its memory
        const v = b[8]; if (a[2] === 9 && v >= PRESET_KITS && v < 100) { kits[v] = Uint8Array.from(edit.kit); edit.now[1] = v; } else if (a[2] === 10 && v >= USER_TRIGGERS[0] && v < 30) { triggers[v] = Uint8Array.from(edit.trigger); edit.now[3] = v; } else if (a[2] === 11 && v < 30) { clicks[v] = Uint8Array.from(edit.click); edit.now[6] = v; } else if (a[2] === 12) st.saved++;
        return [];
      }
      for (const key of Object.keys(F.KIND)) {
        const n = F.receive(key, b, edit[key]); if (!n) continue;
        const was = edit[key]; edit[key] = keep(key, n); const v = b[8];
        if (a[0] === 0x7e) { if (a[2] === 1) selectKit(now(1)); if (a[2] === 3) selectTrigger(now(3)); if (a[2] === 0x14 && v) { selectTrigger(v - 1); edit.now[0x17] = v - 1; } if (a[2] === 6) edit.click = Uint8Array.from(clicks[now(6)]); }
        if (a[0] === 0x15 && a[2] < 2) { if (a[2] === 0) edit.kit[inputAt(a[1]) + 1] = 1; putSet(edit.kit, a[1]); }
        if (a[0] === 0x17 && a[2] === 0 && was[F.blockAt('kit', '170000', a[1]).at] !== v) edit.kit[F.blockAt('kit', '170000', a[1]).at + 1] = 1;
        if (a[0] === 0x10 && a[2] === 0x15 && v) selectTrigger(v - 1);
        if (a[0] === 0x28 && a[2] === 9) for (let i = 0; i < 5; i++) edit.click.set([6, 108 + 5 * v + i], F.blockAt('click', '290000', i).at + 1);
        if (a[0] === 0x21 && a[2] === 0) setPad(edit.trigger, a[1], v);
        break;
      }
      return [];
    },
  };
}
