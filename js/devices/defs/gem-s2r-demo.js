// A Generalmusic S2R for demo mode and the tests: the messages of gem-s2r-protocol.js answered as the unit does, with sounds and performances of our own.

import * as X from './gem-s2r-protocol.js';
import * as P from './gem-s2r-params.js';
import { simulateSamples } from './gem-s2r-samples.js';
import { SOUND, effectStart, ownSound } from './gem-s2r-data.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), copy = (d) => Uint8Array.from(d);
const entryOf = (name, kind, program, variation) => { const e = new Uint8Array(18); P.putName(e, 0, name); e.set([kind, 0, program + 1, variation + 1, 1, 1, 26, 0], 10); return e; };
const at = (e) => `${e[12]}-${e[13]}`;

/** The unit keeps the pitch of the first wave and the LFO twice, and changes both. */
function mirror(d, sub) {
  const copyTo = (from, to) => { d[to] = d[from]; };
  for (const [a, b] of [[0x15, 0x198], [0x16, 0x19a], [0x17, 0x19c]]) if (sub === 1) copyTo(a, b); else if (sub === 0x1b) copyTo(b, a);
  if (sub === 0x1b) d[0x13] = P.STRUCTURE.osc;
  if (sub === 8 || sub === 0x1e) { for (const i of upTo(13)) if (sub === 8) copyTo(0x7c + i, 0x1a4 + i); else copyTo(0x1a4 + i, 0x7c + i); d[0x1b2] = 0; d[0x1b3] = sub === 8 ? 0 : 1; }
}
export function demoUnit() {
  const sounds = new Map(), kits = new Map(), map = new Map(), banks = new Map(), general = P.initGeneral(), scale = Uint8Array.from(upTo(128).flatMap((n) => [n, 0]));
  for (const p of upTo(128)) for (const v of upTo(16)) { const s = ownSound(p, v); if (s) map.set(`${p + 1}-${v + 1}`, entryOf(s.name, s.kind, p, v)); }
  const user = (name, kind, program, variation, d) => { const e = entryOf(name, kind, program, variation); d.set(e); map.set(at(e), e); (P.isKit(kind) ? kits : sounds).set(at(e), d); };
  const sound = (name, program, variation, change) => { const d = P.initSound(); change(d); user(name, SOUND.user, program, variation, d); };
  sound('Demo Keys', 0, 12, (d) => { P.setWave(d, 3); P.writeStages(d, P.ENVELOPES[0], { stages: [{ time: 0, level: 100 }, { time: 80, level: 30 }] }); });
  sound('Demo Pad', 88, 12, (d) => { P.setWave(d, 56); d[0x91] = 1; d[0x8b] = 90; P.writeStages(d, P.ENVELOPES[0], { stages: [{ time: 70, level: 100 }] }); });
  { const d = P.initKit(); [36, 38, 42].forEach((key, i) => { const [p, v] = [[122, 0], [122, 1], [122, 2]][i], s = ownSound(p, v) ?? ownSound(0, 1), t = P.keyAt(key) + 2; d.set(entryOf(s.name, s.kind, p, v), t); }); user('Demo Kit', SOUND.userDrums, 120, 8, d); }
  const perf = (name, change) => { const d = P.initPerformance(); P.namePerformance(d, name); change?.(d); return d; };
  const put = (bank, folder, list) => banks.set(bank, { folder: folder.padEnd(10) + String.fromCharCode(X.digit(bank)), files: new Map(list) });
  put(0, 'DEMO ONE', [[0, perf('Demo One')], [1, perf('Demo Two', (d) => { d[P.TRACK + 0x1c] = 90; })]]); put(1, 'DEMO TWO', [[0, perf('Demo Split')]]);
  const libs = [0, 1].map((k) => new Map(upTo(3).map((i) => { const d = P.initEffect(k); P.putName(d, 0, `Demo ${k ? 'Echo' : 'Hall'}${i + 1}`); d[12] = i; d[0x17] = 16 * k + i; return [i, d]; })));

  let now = copy(banks.get(0).files.get(0)), playing = 0, open = null, target = null, coming = [];
  const work = [null, null], dest = [null, null], select = [entryOf('', 0, 0, 0), entryOf('', 0, 0, 0)].map((e, k) => { const x = new Uint8Array(20); x.set(libs[k].get(0).slice(0, 18)); return x; });
  const block = () => P.BLOCK + (now[0x76] & 3) * P.BLOCK_SIZE, track = (n) => P.TRACK + n * P.TRACK_SIZE, tidyCount = () => { now[P.COUNT] = upTo(16).filter((n) => P.usesTrack(now, n)).length; };
  const opened = () => { const t = track(now[block() + 0x11]), key = at(now.subarray(t, t + 18)); if (open?.key !== key) { const e = map.get(key), kit = e && P.isKit(e[10]); open = e ? { key, kit, data: copy((kit ? kits : sounds).get(key) ?? (kit ? P.initKit() : P.initSound())), changed: false } : null; if (open) open.data.set(e); } return open; };
  /** The bytes of a live object: {data, offset, length}; null: not there. */
  const live = (cls, sub, item) => {
    if (cls === 1) {
      if (sub === 0) return [now, 0x56, 0x2a]; if (sub === 1) return [now, block(), P.BLOCK_SIZE];
      if (item > 15 || !P.usesTrack(now, item)) return null; if (sub === 2) return [now, track(item), P.TRACK_SIZE];
      const p = P.TRACK_PIECES.find(([s]) => s === sub); return p ? [now, track(item) + p[1], p[2]] : null;
    }
    if (cls === 2) { if (sub === 4) return item < 128 ? [scale, 2 * item, 2] : null; const p = P.GENERAL_PIECES.find(([s]) => s === sub); return p ? [general, p[1], p[2]] : null; }
    if (cls === 6) { const p = P.PERFORMANCE_PIECES.find(([c, s]) => c === 6 && s === sub); return p ? [now, p[2], p[3]] : null; }
    if (cls === 3 || cls === 8) {
      const o = opened(); if (!o) return null; if (o.kit && sub === 0) return [o.data, 0, P.KIT_HEAD]; if (o.kit) return cls === 8 && sub === 1 && item >= P.FIRST_KEY && item <= 108 ? [o.data, P.keyAt(item), P.KEY_SIZE] : null;
      const p = cls === 3 && P.SOUND_PIECES.find(([s]) => s === sub); return p ? [o.data, p[1], p[2]] : null;
    }
    if (cls === 9) { const k = sub & 1; if (sub < 2) return [select[k], 0, 20]; if (sub < 4) return [dest[k] ??= copy(select[k]), 0, 20]; const j = (sub - 4) >> 1; if (j > 1) return null; work[j] ??= copy(libs[j].get(select[j][12]) ?? P.initEffect(j)); return sub & 1 ? [work[j], 0x14, 16] : [work[j], 0, 0x14]; }
    if (cls === 7 && sub === 1) return [target ??= new Uint8Array(20), 0, 20];
    return null;
  };
  const word = (group, n, cmd) => [0xf0, X.MAKER, group | n, cmd, 0, 0xf7];
  const file = (n, kind, bank, program) => {
    const lib = kind === X.KIND.effect1 ? libs[0] : kind === X.KIND.effect2 ? libs[1] : null, head = [1, 2, 2, 2, 2, 2];
    const content = lib ? [...head, ...[...lib.values()].flatMap((d) => [...d.slice(0, 0x12), ...d.slice(0x14)])] : kind === X.KIND.soundMap ? [...head, ...[...map.values()].flatMap((e) => [...e])] : kind === X.KIND.general ? [...head, ...general] : kind === X.KIND.performance && banks.get(bank)?.files.has(program) ? P.performanceToFile(banks.get(bank).files.get(program)) : null;
    if (!content) return [word(X.KINDS, n, X.CMD.wait), word(X.KINDS, n, X.CMD.error)];
    return [word(X.KINDS, n, X.CMD.wait), ...X.buildFile(n, { kind, bank, program, name: 'DEMO', folder: banks.get(bank)?.folder ?? 'DATA', content })];
  };
  const samples = simulateSamples();
  return { samples, handle(raw) {
    const sample = samples.handle(raw); if (sample) return sample;
    const m = Array.from(raw), s = X.stepOf(m), a = X.parseLive(m); if (!s) return m[0] === 0xf0 ? [] : null;
    const n = s.n, yes = [word(s.group, n, X.CMD.ack)], no = [word(s.group, n, X.CMD.end)]; if (s.cmd === X.CMD.ack) return [];
    if (a?.cmd === X.CMD.request) { const p = live(a.cls, a.sub, a.item); return [X.setLive(n, a.cls === 3 && open?.kit ? 8 : a.cls, a.sub, a.item, p ? p[0].slice(p[1], p[1] + p[2]) : [])]; }
    if (a?.cmd === X.CMD.set) {
      if (a.cls === 3 && a.sub === 0x19) { const o = opened(), kind = Object.entries(P.TO_STRUCTURE).find(([, i]) => i === a.item)?.[0]; if (!o || o.kit || kind === undefined) return no; o.data[0x13] = Number(kind); return yes; }
      const p = live(a.cls, a.sub, a.item); if (!p) return no; if (a.cls === 3 || a.cls === 8) open.changed = true;
      { const was = p[0][p[1] + 3], x = a.data.slice(0, p[2]), start = a.cls === 9 && a.sub > 4 && a.sub & 1 && effectStart(was, x[3]); if (start) start.forEach((v, i) => { x[6 + 2 * i] = v >> 8; x[7 + 2 * i] = v & 255; }); p[0].set(x, p[1]); if (a.cls === 1 && a.sub === 1) P.settleBlock(now, now[0x76] & 3); } if (a.cls === 3 && !open.kit) mirror(open.data, a.sub); if (a.cls === 9 && a.sub < 2) work[a.sub] = null; if (a.cls === 1 && a.sub === 3) open = null; return yes;
    }
    if (a?.cmd === X.CMD.command) {
      const k = [a.cls, a.sub, a.mode].join();
      if (k === '1,2,3') { P.plainTrack(now, a.item); tidyCount(); return yes; }
      if (k === '2,0,7' || k === '2,4,3') return yes; if (k === '3,0,8') { open = null; return yes; }
      if (k === '7,0,5') { const key = target && at(target); if (!open?.changed || key !== open.key || !P.isUser(map.get(key)?.[10])) return no; (open.kit ? kits : sounds).set(key, copy(open.data)); return yes; }
      if (k === '9,4,7' || k === '9,6,7') { const j = (a.sub - 4) >> 1, d = copy(work[j] ?? P.initEffect(j)), to = dest[j]?.[12] ?? select[j][12]; d[12] = to; if ([...libs[j]].some(([i, x]) => i !== to && P.nameAt(x, 0) === P.nameAt(d, 0))) return no; libs[j].set(to, d); return yes; }
      return no;
    }
    if (s.group === X.FILES && s.cmd === X.CMD.folder) {
      const text = String.fromCharCode(...m.slice(5, -2)), inside = /BANKS\\(.{11})\\/.exec(text)?.[1], b = [...banks.values()].find((x) => x.folder === inside);
      const names = inside ? [...(b?.files ?? [])].map(([i, d]) => P.performanceName(d).padEnd(10) + String.fromCharCode(X.digit(i))) : [...banks.values()].map((x) => x.folder);
      return [...names.map((x) => X.frame(X.FILES, n, 1, 0, ...[...x].map((c) => c.charCodeAt(0)), 0, 0, 0)), ...no];
    }
    if (s.group !== X.KINDS) return [];
    if (s.cmd === X.CMD.fileRequest) return file(n, m[5], X.fromDigit(m[6]), X.fromDigit(m[7]));
    if (s.cmd === X.CMD.select) { const b = X.fromDigit(m[5]), d = banks.get(b)?.files.get(X.fromDigit(m[6])); if (d) { now = copy(d); playing = b; open = null; } return yes; }
    if (s.cmd === X.CMD.header) { coming = [m]; return yes; }
    if (s.cmd === X.CMD.packet) { coming.push(m); return yes; }
    if (s.cmd === X.CMD.end && coming.length) { const [f] = X.readFiles(coming), d = f?.whole && f.kind === X.KIND.performance ? P.performanceFromFile(f.content) : null; coming = []; if (!d || f.bank === playing || !banks.has(f.bank)) return no; banks.get(f.bank).files.set(f.program, d); return yes; }
    return [];
  } };
}
