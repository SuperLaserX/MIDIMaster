// Demo mode: a unit of the M50 family in memory, answering as its own program does (tests/korg-m50-emu.test.js).
import { m50Messages, FN, MODE } from './korg-m50-midi.js';
import { putText, partOffset, keyOffset, KEYS } from './korg-m50-params.js';
import { layoutOf, banksOf, kitBlocks } from './korg-m50-layout.js';
import { changer, changeKind } from './korg-m50-edit.js';
import { placesIn, trackAt, extra } from './korg-m50-song.js';
import { emptyCue } from './korg-m50-sng.js';
import { drumData, emptyDrum, RECORD, DRUM_PATTERNS } from './korg-m50-drums.js';
import { writeParam } from '../../core/model/memmap.js';

// name, multisamples of the oscillators (null: a drum kit), settings [card, label, value]
const SOUNDS = [
  ['Grand', [['Acoustic Piano Mono', 'Acoustic Piano']], []],
  ['Saw Strings', ['Analog Strings 1', 'Saw'], [['Amp EG (OSC1)', 'Attack Time', 40], ['Amp EG (OSC2)', 'Attack Time', 45], ['Amp EG (OSC1)', 'Release Time', 50], ['Amp EG (OSC2)', 'Release Time', 50], ['Filter A (OSC1)', 'Frequency', 70]]],
  ['Square Lead', ['Square'], [['Oscillator Mode', 'Voice Assign', 1], ['Portamento (OSC1)', 'Enable', 1], ['Filter A (OSC1)', 'Frequency', 60], ['Filter A (OSC1)', 'Resonance', 35]]],
  ['Sync Bass', ['Saw-MG3', 'Pulse-33%'], [['Pitch (OSC1)', 'Octave', -1], ['Pitch (OSC2)', 'Octave', -2], ['Filter A (OSC1)', 'Frequency', 45], ['Filter A Modulation (OSC1)', 'EG Intensity', 40], ['Filter EG (OSC1)', 'Decay Time', 45]]],
  ['Kit', null, []],
];

const BLOCK = 24000;
/** Two bars of a scale on track 1, and the master track. */
function demoNotes() {
  const ev = (type, b, v, at) => [type, ...b, v >> 8, v & 255, at >> 8, at & 255], bars = [0, 1].map((bar) => [...ev(1, [0, 0, 0], 9, bar), ...[0, 2, 4, 5, 7, 9, 11, 12].flatMap((k, i) => ev(9, [0, 60 + k + 12 * bar, 100], 200, 240 * i))]);
  return Uint8Array.from([...bars.flat(), ...ev(3, [0, 0, 0], 0, 2), ...ev(1, [0, 0, 0x13], 1, 0), ...ev(1, [0, 0, 0x13], 1, 1), ...ev(3, [0, 0, 0], 0, 2)]);
}
/** A drum pattern of one bar. */
function demoDrums() {
  const ev = [];
  for (let i = 0; i < 16; i++) { if (i % 8 === 0) ev.push([240 * i / 2, 36, 110]); if (i % 8 === 4) ev.push([120 * i, 38, 100]); if (i % 2 === 0) ev.push([120 * i, 42, i % 4 ? 70 : 90]); }
  return drumData({ ...emptyDrum('Demo Pattern'), events: ev.map(([tick, note, vel]) => ({ part: 'drum', tick, note, vel, gate: 60 })) }).data;
}
/** The program being edited as the unit gives it: the Tone Adjust slider values 0, the switches off. at: the first slider. */
function asRead(d, at) { const out = Uint8Array.from(d); for (let k = 0; k < 8; k++) { out[at + 2 + 4 * k] = out[at + 3 + 4 * k] = 0; out[at + 0x21 + 4 * k] &= 0xfe; } return out; }

export function simulateM50(T, params, init, { protect = 0 } = {}) {
  const M = m50Messages(T), L = layoutOf(T), change = changer(T, params), BANKS = { program: banksOf(T, 'program'), combi: banksOf(T, 'combi') }, PATTERNS = T.size.pattern ? T.patterns : 0, ctx = { deviceId: 0 }, list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const by = new Map(params.program.map((p) => [`${p.group}|${p.label}`, p]));
  function program(n) {
    const other = T.demoProgram?.(n, init); // the M3's banks of RADIAS programs
    if (other) return other;
    const [name, waves, more] = SOUNDS[n % SOUNDS.length], d = init.program();
    putText(d, 0, `${name} ${Math.floor(n / SOUNDS.length) + 1}`);
    const set = (g, l, v) => { const p = by.get(`${g}|${l}`); if (p) writeParam(d, { ...p, ...(p.dynamic?.(d, {}) ?? {}) }, v); };
    set('Oscillator Mode', 'Oscillator Mode', waves ? waves.length - 1 : 2);
    if (waves) waves.forEach((w, o) => set(`Multisample 1 (OSC${o + 1})`, 'Multisample', Math.max(0, [w].flat().map((x) => T.MULTISAMPLES.indexOf(x)).find((i) => i >= 0) ?? 0))); else set('Multisample 1 (OSC1)', 'Multisample', Math.floor(n / SOUNDS.length) % T.kits);
    more.forEach((m) => set(...m));
    set('Category', 'Category', n % 16);
    return d;
  }
  const parts = (d, n) => { for (let t = 0; t < 3; t++) { const a = partOffset(T, t); d[a] = (n * 3 + 4 * t) & 127; d[a + 1] = BANKS.program[t % BANKS.program.length].id; } return d; };
  const st = {
    mode: MODE.program, protect, internal: 0,
    program: list(BANKS.program.length * 128, program), combi: list(BANKS.combi.length * 128, (n) => parts(putText(init.combi(), 0, `Demo Combi ${n + 1}`), n)),
    kit: list(T.kits + 9, (n) => { const d = putText(init.kit(), 0, n < T.kits ? `Demo Kit ${n + 1}` : T.GM_KITS[n]); for (let k = 24; k < Math.min(KEYS, 97); k++) { const a = keyOffset(T, k), s = (k * 7 + n * 13) % T.DRUMSAMPLES.length; d[a] |= 1; d[a + 1] = 0; d[a + 2] = s >> 8; d[a + 3] = s & 255; } return d; }),
    pattern: list(PATTERNS, (n) => putText(init.pattern(), 0, `Demo Pattern ${n}`)),
    events: [demoNotes(), new Uint8Array(0), new Uint8Array(0)], cue: list(20, emptyCue),
    song: list(3, (n) => parts(putText(init.song(), 0, ['Demo Song', 'Ballad', 'Night Drive'][n]), n)), global: [init.global()], drum: new Map([[0, demoDrums()]]), low: 0, current: { program: 0, combi: 0, song: 0 }, msb: 0, lsb: 0, kept: [],
  };
  st.song.forEach((d, n) => placesIn(d).forEach((at) => d.set(st.events[n].length && at === trackAt(0, extra(d)) ? [0, 0, 0, 0] : st.events[n].length && at === trackAt(16, extra(d)) ? [0, 0, 0, st.events[n].length - 24] : [255, 255, 255, 255], at)));
  const edit = { program: Uint8Array.from(st.program[0]), combi: Uint8Array.from(st.combi[0]) };
  st.edit = edit;
  const PART = T.size.combi, BIT = L.protect, bankIndex = (kind, bank) => BANKS[kind].findIndex((b) => b.id === bank);
  const at = (kind, bank, n) => (kind === 'program' || kind === 'combi' ? bankIndex(kind, bank) * 128 + n : kind === 'global' ? 0 : n);
  const known = (kind, bank, n) => (kind === 'program' || kind === 'combi' ? bankIndex(kind, bank) >= 0 && n < 128 : kind === 'global' || (n !== null && !!st[kind === 'control' ? 'song' : kind]?.[n]));
  const answer = (code) => [M.frame(ctx, FN.answer, code)];
  const cut = (kind, bank, n) => { const d = st[kind === 'control' ? 'song' : kind][at(kind, bank, n)]; return kind === 'song' ? d.slice(0, PART) : kind === 'control' ? d.slice(PART) : d; };
  const join = (a) => { const out = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { out.set(x, p); p += x.length; } return out; };

  function handle(message) {
    const raw = M.norm(message);
    ctx.deviceId = st.global[0][T.at.channel] & 15;
    if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, ctx.deviceId, 6, 2, 0x42, T.product, ...(T.head ? [0, 5, 0, 2, 0, 5, 0] : [1, 5, 0, 1, 1, 0, 0]), 0xf7]];
    const s = raw[0] & 0xf0;
    if (raw[0] === 0xf3) { if (st.mode === MODE.song && st.song[raw[1]]) st.current.song = raw[1]; return null; }
    if (raw[0] < 0xf0) {
      if ((raw[0] & 15) !== ctx.deviceId) return null;
      if (s === 0xb0 && raw[1] === 0) st.msb = raw[2];
      if (s === 0xb0 && raw[1] === 32) st.lsb = raw[2];
      if (s === 0xc0) { const kind = st.mode <= MODE.combiEdit ? 'combi' : st.mode <= MODE.programEdit ? 'program' : null, bank = kind && BANKS[kind].find((b) => b.lsb === st.lsb)?.id; if (kind && known(kind, bank, raw[1])) { st.current[kind] = at(kind, bank, raw[1]); edit[kind] = Uint8Array.from(st[kind][st.current[kind]]); } }
      return null;
    }
    const m = M.parse(message);
    if (!m || m.ch !== ctx.deviceId) return null;
    const live = (kind) => (kind === 'song' ? st.song[st.current.song] : kind === 'global' ? st.global[0] : edit[kind]);
    const put = (kind, d) => { if (kind === 'song') { const x = Uint8Array.from(st.song[st.current.song]); x.set(d.slice(0, PART)); st.song[st.current.song] = x; } else if (kind === 'global') st.global[0] = Uint8Array.from(d); else edit[kind] = Uint8Array.from(d); };
    switch (m.fn) {
      case FN.modeRequest: return [M.frame(ctx, FN.mode, st.mode, 0, 0, st.protect, 0)];
      case FN.setMode: if (m.mode > (T.topMode ?? 6)) return answer(4); st.mode = m.mode; return [...(T.modeAnswers ? answer(0) : []), M.setMode(ctx, m.mode)];
      case FN.editRequest: { const d = m.kind === 'song' ? cut('song', 0, st.current.song) : edit[m.kind]; return d ? [M.edit(ctx, m.kind, m.kind === 'program' ? asRead(d, L.adjustAt) : d)] : answer(3); }
      case FN.edit: if (!edit[m.kind] && m.kind !== 'song') return answer(3); put(m.kind, m.data); return answer(0);
      case FN.request: {
        const own = T.demoRequest?.(m, raw, { st, M, ctx, answer });
        if (own) return own;
        if (m.kind === 'drum' && T.drumByNumber) { // the M3 takes the number from the request
          if (m.n >= DRUM_PATTERNS) return answer(3);
          const d = st.drum.get(m.n) ?? drumData(emptyDrum('InitDrumPattern')).data.slice(0, RECORD).fill(0, 28), ev = d.slice(RECORD);
          return [M.data(ctx, 'drum', 0, m.n, d.slice(0, RECORD)), ...list(Math.ceil(ev.length / BLOCK), (k) => M.data(ctx, 'drumEvents', k, m.n, ev.slice(k * BLOCK, (k + 1) * BLOCK)))];
        }
        if (m.kind === 'drum') { // the OS takes the number that the request before this one had (docs/devices/korg-m50.md)
          const d = st.drum.get(st.low) ?? drumData(emptyDrum('InitDrumPattern')).data.slice(0, RECORD), ev = d.slice(RECORD), none = !ev.length;
          return [M.data(ctx, 'drum', 0, st.low, none ? d.fill(0, 28) : d.slice(0, RECORD)), ...list(Math.ceil(ev.length / BLOCK), (k) => M.data(ctx, 'drumEvents', k, st.low, ev.slice(k * BLOCK, (k + 1) * BLOCK))), M.keep(ctx, 'drum', 0, 0)];
        }
        st.low = ((raw[9] << 7) | raw[10]) & 255;
        if (!m.kind || m.kind === 'cue') return answer(3);
        if (m.kind === 'events') { const e = st.events[m.n]; return e ? list(Math.ceil(e.length / BLOCK), (k) => M.data(ctx, 'events', k, m.n, e.slice(k * BLOCK, (k + 1) * BLOCK))) : answer(3); }
        if (m.all) {
          if (m.kind === 'kit') { const b = kitBlocks(T).find((x) => x.code === raw[8]); return b ? [M.bankData(ctx, m.type, raw[8], join(st.kit.slice(b.from, b.from + b.count)))] : answer(3); }
          const from = m.kind === 'pattern' ? 0 : bankIndex(m.kind, m.bank) * 128, n = m.kind === 'pattern' ? PATTERNS : 128;
          return from >= 0 && n && st[m.kind].length >= from + n ? [M.bankData(ctx, T.bankType?.(m.kind, m.bank, st.program) ?? m.type, m.code, join(st[m.kind].slice(from, from + n)))] : answer(3);
        }
        return known(m.kind, m.bank, m.n) ? [M.data(ctx, m.kind, m.bank, m.n, cut(m.kind, m.bank, m.n))] : answer(3);
      }
      case FN.data: {
        if (!m.kind) return answer(3);
        const own = T.demoData?.(m, raw, { st, M, ctx, answer });
        if (own) return own;
        if (m.kind === 'drum' || m.kind === 'drumEvents') {
          if (m.n >= DRUM_PATTERNS) return answer(3);
          if (m.kind === 'drum') { const d = new Uint8Array(RECORD + ((m.data[28] << 24) | (m.data[29] << 16) | (m.data[30] << 8) | m.data[31])); d.set(m.data.slice(0, RECORD)); st.drum.set(m.n, d); return answer(0); }
          const d = st.drum.get(m.n), from = RECORD + m.bank * BLOCK; if (!d || from + m.data.length > d.length) return answer(3);
          d.set(m.data, from); return answer(0);
        }
        st.low = m.n & 255;
        if (st.protect & (BIT[m.kind] ?? 0)) return answer(2);
        if (m.kind === 'cue') { if (m.n > 19) return answer(3); st.cue[m.n] = Uint8Array.from(m.data); return answer(0); }
        if (m.kind === 'control' && !st.song[m.n]) { st.song[m.n] = init.song(); st.events[m.n] = new Uint8Array(0); }
        if (m.kind === 'events') { if (!st.song[m.n]) return answer(3); st.events[m.n] = join([...(m.bank ? [st.events[m.n].slice(0, m.bank * BLOCK)] : []), m.data]); return answer(0); }
        const items = M.items(m);
        if (!items.length || items.some((x) => !known(x.kind, x.bank, x.n) || (x.kind === 'kit' && x.n >= T.kits))) return answer(3);
        for (const x of items) {
          if (x.kind === 'song' || x.kind === 'control') { const d = Uint8Array.from(st.song[x.n]); d.set(x.data, x.kind === 'song' ? 0 : PART); st.song[x.n] = d; continue; }
          const d = Uint8Array.from(x.data);
          if (x.kind === 'global') for (const k of L.global.kept) d[k] = st.global[0][k];
          st[x.kind][at(x.kind, x.bank, x.n)] = d;
        }
        return answer(0);
      }
      case FN.keep: if (st.protect & (BIT[m.kind] ?? 0)) return answer(2); T.demoKeep?.(m, st); st.kept.push([m.kind, m.bank]); return answer(0);
      case FN.store: { const kind = m.kind, fits = kind === 'program' ? [2, 3] : [0, 1]; if (!edit[kind] || !fits.includes(st.mode)) return answer(4); if (st.protect & BIT[kind]) return answer(2); if (!known(kind, m.bank, m.n)) return answer(3); st[kind][at(kind, m.bank, m.n)] = Uint8Array.from(edit[kind]); return answer(0); }
      case FN.param: {
        const kind = changeKind(m), mode = st.mode & ~1;
        const right = kind === 'program' ? (m.mode === MODE.programEdit ? st.mode === MODE.programEdit : mode === MODE.program) : kind === 'combi' ? mode === MODE.combi : kind === 'song' ? st.mode === MODE.song : kind === 'global';
        if (!right || (kind === 'global' && T.globalSendOnly(m.group + T.globalGroup))) return null;
        const d = change(kind, live(kind), m);
        if (d) { if (kind === 'song') st.song[st.current.song] = d; else put(kind, d); }
        return null;
      }
      case FN.kitParam: { if (st.mode !== MODE.global || m.kit === null || m.kit >= T.kits) return null; const d = change('kit', st.kit[m.kit], m); if (d) st.kit[m.kit] = d; return null; }
      case FN.patternParam: { if (st.mode !== MODE.global || m.n >= PATTERNS) return null; const d = change('pattern', st.pattern[m.n], m); if (d) st.pattern[m.n] = d; return null; }
      default: return null;
    }
  }
  return { state: st, handle };
}
