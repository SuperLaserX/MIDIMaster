// Lexicon PCM70 (1985), software 3.0 and 2.0, both read from their EPROMs and run in an emulator. The program and its messages are in
// lexicon-pcm70-format.js. Protocol, what is blocked and what was checked: docs/devices/lexicon-pcm70.md.
import * as M from './lexicon-pcm70-format.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { unitPresets, withUnitPresets } from './unit-presets.js';
import { blockChain } from './fx-blocks.js';
import { partsDump } from '../generic/partsdump.js';

const ID = 'lexicon-pcm70', FAMILY = ID, { parse, SIZE, REGS, TYPES } = M;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), range = (n) => Array.from({ length: n }, (_, i) => i);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const place = (i) => `${Math.floor(i / 10)}.${i % 10}`;
const caps = (t) => t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
export const typeName = (t) => (TYPES[t] ? caps(TYPES[t].name) : `Type ${t}`);
/** The type that plays, as far as it is known (a new SIZE takes the unit longer), and the registers that the last stores replaced. */
const unit = { type: 0, undo: [] };

// ------------------------------------------------------------------ settings
const GROUP_NOTE = { 'Reverb controls': 'A large room leaves less time for the predelay. ">" is the longest that fits.', 'Reflection delays': 'A large room leaves less time for the reflections. ">" is the longest that fits.', 'Delay times': 'With a slow rate the longest delays do not fit. ">" is the longest that fits.' };
function settingParam(t, s) {
  const base = {
    key: `t${t}n${s.n}`, group: s.group, label: s.label, offset: M.WORDS + 2 * s.slot, size: 2, get: (d) => M.word(d, s.slot), set: (d, v) => M.setSetting(d, s, v), pcm: { n: s.n },
    help: `${place(s.n)} on the unit${s.voices ? '. It moves the setting of every voice by the same step' : s.name === 'CHORUS' ? '. S: sine wave, T: triangle wave' : s.name === 'SOFT KNOB' ? '. A patch can use it to move other settings' : ''}`,
    ...(s.voices ? { after: () => null } : {}),
  };
  const other = (d) => d[0] !== t, all = range(s.max - s.min + 1).map((i) => s.min + i);
  // a step or a percentage around the middle: a number with its sign
  if (s.min + s.max === 1024 && s.max - s.min > 130) {
    return { ...base, min: s.min - 512, max: s.max - 512, input: 'number', get: (d) => M.word(d, s.slot) - 512, set: (d, v) => M.setSetting(d, s, v + 512), pcm: { n: s.n, zero: 512 }, format: (v) => s.text(clamp(v + 512, s.min, s.max), null), dynamic: (d) => (other(d) ? { hidden: true } : { hidden: false, format: (v) => M.textOf(s, v + 512, d) }) };
  }
  // its text depends on another setting (SIZE, the rate): the list is made for the program
  const moves = !!s.limit || / S$/.test(s.name), long = all.length > 130 ? { control: 'list' } : {}, list = moves ? null : all.map((v) => [v, s.text(v, null)]);
  return { ...base, ...long, options: list ?? all.map((v) => [v, String(v)]), dynamic: (d) => { if (other(d)) return { hidden: true }; const v = M.word(d, s.slot), l = list ?? all.map((x) => [x, M.textOf(s, x, d)]); return { hidden: false, options: v < s.min || v > s.max ? [...l, [v, M.textOf(s, v, d)]] : l }; } };
}
const DEST0 = range(100).map((n) => [n, place(n)]);
const patchParams = range(M.PATCHES).flatMap((i) => {
  const off = (d) => !d[M.SRC + i], group = `Patch ${i + 1}`;
  return [
    { key: `src${i}`, section: 'patches', group, label: 'Source', offset: M.SRC + i, options: M.SOURCES.map((t, v) => [v, t]), relayout: true, pcm: { n: 60 + i }, help: 'What moves the setting: a MIDI controller, a note or the Soft knob' },
    { key: `dst${i}`, section: 'patches', group, label: 'Setting', offset: M.DST + i, options: DEST0, pcm: { n: 70 + i }, help: 'The setting that moves', dynamic: (d) => { const l = M.destinations(d[0]), v = d[M.DST + i]; return { hidden: off(d), options: l.some(([n]) => n === v) ? l : [...l, [v, `${place(v)} (not in this effect)`]] }; } },
    { key: `amt${i}`, section: 'patches', group, label: 'Amount', offset: M.SCALE + i, min: -128, max: 128, input: 'number', get: (d) => M.scaleOf(d[M.SCALE + i]), set: (d, v) => { d[M.SCALE + i] = M.scaleByte(v || 1); }, format: (v) => (v > 0 ? `+${v}` : String(v)), pcm: { n: 80 + i, byte: M.SCALE + i }, help: 'How far, and in which direction. There is no 0', dynamic: (d) => ({ hidden: off(d) }) },
  ];
});
const params = [
  { key: 'type', section: 'effect', group: 'Effect', label: 'Effect', offset: 0, options: M.TYPE_LIST.map((t) => [t, typeName(t)]), relayout: true, help: 'Another effect starts with settings of the editor. The patches start empty',
    set: (d, v) => { if (d[0] !== v && TYPES[v]) { const n = M.nameOf(d); d.set(M.startProgram(v, n)); } }, get: (d) => d[0], send: (_v, ctx, d) => M.dumpMessage(d, null, chOf(ctx)) },
  ...M.TYPE_LIST.flatMap((t) => M.SETTINGS[t].map((s) => ({ section: 'effect', ...settingParam(t, s) }))),
  ...patchParams,
];
const sendParam = (p, v, d, ctx) => (p.pcm ? M.settingMessage(p.pcm.n, (p.pcm.byte ? d[p.pcm.byte] : v + (p.pcm.zero ?? 0)) & 0x3fff, chOf(ctx)) : null);
const play = (d, ctx) => M.dumpMessage(M.tidy(d), null, chOf(ctx));
const store = (r, d0, ctx) => { const d = M.forRegister(d0); d[1] = Math.floor(r / 10); d[2] = r % 10; return M.dumpMessage(d, r, chOf(ctx)); };

// ------------------------------------------------------------------ reading
async function ask(api, reg) {
  for (let i = 1; ; i++) {
    try {
      const r = await api.g.client.request(Uint8Array.from(M.requestMessage(reg, chOf(api.ctx))), { match: (_m, raw) => { const m = parse(raw); return !!m?.ok && (reg === null ? m.kind === 'play' : m.kind === 'register' && m.reg === reg); }, timeout: 2500 });
      const m = parse(r.raw ?? r); if (reg === null) unit.type = m.data[0]; return m.data;
    } catch (err) { if (err?.cancelled || i >= 2) throw err; }
  }
}
/** A register, or null when nothing is in it. */
const register = async (api, r) => { const d = await ask(api, r); return TYPES[d[0]] ? d : null; };
const kept = Object.fromEntries([3, 2].map((sw) => [sw, unitPresets({
  id: `${ID}-${sw}`, unit: 'PCM70', what: `programs of software ${sw}.0`, count: M.PRESETS[sw].length, size: SIZE,
  // The unit takes a program change only outside its parameter pages, where each edit leaves it. The program that plays, sent back, leads out.
  read: async (api, i) => {
    const [at, name] = M.PRESETS[sw][i], now = await ask(api, null);
    api.send([M.dumpMessage(now, null, chOf(api.ctx)), [0xc0 | chOf(api.ctx), REGS + at]]);
    if (!api.g?.demo) await wait(3200);
    const d = await ask(api, null);
    if (M.nameOf(d) !== name) throw new Error(`The PCM70 plays "${M.nameOf(d)}", not "${name}". Set PGM CHNG to FIX on the unit, and pick the list of its software.`);
    return d;
  },
})]));
const LISTS = [null, 3, 2];
const equal = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const sameSound = (a, b) => equal(a?.slice(3), b?.slice(3)) && a[0] === b[0];
const storesOf = (msgs) => msgs.map((raw) => parse(raw)).filter((m) => m?.kind === 'register' && m.ok);
const NO_WRITE = 'The PCM70 did not keep it. Set 0.1 M PROTECT to OFF on the unit.';
/** What the registers hold is read first: Put back writes it again. */
async function beforeWrite(api, msgs) {
  const old = [];
  for (const m of storesOf(msgs)) old.push([m.reg, await ask(api, m.reg)]);
  if (old.length) { unit.undo.push(old); unit.undo.splice(0, unit.undo.length - 20); }
  return true;
}
async function afterSend(api, msgs) {
  const lost = [], unread = [];
  for (const m of storesOf(msgs)) { try { if (!sameSound(await ask(api, m.reg), m.data)) lost.push(`Register ${place(m.reg)}`); } catch { unread.push(`Register ${place(m.reg)}`); } }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1);
    if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    const bad = [];
    for (const [r, d] of last) { const m = Uint8Array.from(M.dumpMessage(d, r, chOf(api.ctx))); await api.g.client.send(m, { gapAfter: gapAfter(m) }); if (!equal(await ask(api, r), d)) bad.push(place(r)); }
    if (bad.length) { api.toast(`Not put back: register ${bad.join(', ')}. ${NO_WRITE}`, 'warn', 10000); return false; }
    unit.undo.pop(); api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
const findChannel = {
  label: 'Find the MIDI channel', title: 'Ask the PCM70 on all 16 channels and use the one that answers',
  run: async (api) => {
    for (const ch of range(16)) {
      try { await api.g.client.request(Uint8Array.from(M.requestMessage(null, ch)), { match: (_m, raw) => parse(raw)?.kind === 'play', timeout: 700 }); api.g.channel = ch; api.toast(`The PCM70 is on MIDI channel ${ch + 1}.`, 'good'); return; } catch (err) { if (err?.cancelled) throw err; }
    }
    api.toast('The PCM70 did not answer. Check both MIDI cables.', 'warn', 8000);
  },
};

// ------------------------------------------------------------------ pace, files
const RESIZE = 3; // SIZE and DURATION: the unit works out its reflections again
function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) return 2600;
  const m = parse(b);
  if (!m) return 0;
  if (m.kind === 'play') { if (m.data) unit.type = m.data[0]; return 450; }
  if (m.kind === 'register') return 60;
  if (m.kind === 'setting') return m.n === RESIZE && M.isReverb(unit.type || 7) ? 480 : m.n >= 10 && m.n < 60 && m.n % 10 === 0 ? 110 : 30;
  return 0;
}
const neverSend = (raw) => M.harmful(raw);
const skipOnSend = (raw) => { const m = parse(raw); if (m?.kind === 'register' && m.ok && !m.data[0]) return 'empty register(s)'; return M.harmful(raw) ? 'message(s) that can stop the PCM70' : m?.kind === 'request' ? 'request(s)' : null; };
const rewriteOnSend = (raw, ctx) => { const m = parse(raw); if (!m || m.ch === chOf(ctx)) return null; const o = Uint8Array.from(raw); o[3] = (o[3] & 0xf0) | chOf(ctx); return [o]; };
function sendQuestion(msgs) {
  const n = storesOf(msgs).filter((m) => m.data[0]).length;
  return n ? { title: 'Replace registers', text: `Replace ${n} register${n > 1 ? 's' : ''} on the PCM70? The others stay. The editor reads the old ones first: Put back writes them again.`, ok: 'Replace' } : null;
}
function describe(raw) {
  const m = parse(raw); if (!m) return raw[0] === 0xf0 && raw[1] === 6 && raw[2] === 0 ? 'PCM70 message' : null;
  if (m.kind === 'request') return m.reg === null ? 'PCM70 request: the program that plays' : `PCM70 request: register ${place(m.reg)}`;
  if (m.kind === 'setting') return `PCM70 setting ${m.n < 60 ? place(m.n) : m.n < 90 ? `of patch ${(m.n % 10) + 1}` : 'of the name'} = ${m.v}`;
  if (!m.ok) return 'PCM70 program (damaged)';
  return `PCM70 ${m.kind === 'play' ? 'program that plays' : `register ${place(m.reg)}`} ${m.data[0] ? `"${M.nameOf(m.data)}" (${typeName(m.data[0])})` : '(empty)'}`;
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m?.ok) { if (m?.kind !== 'request') items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] }); continue; }
    if (TYPES[m.data[0]]) items.push({ key: m.kind === 'play' ? `p${items.length}` : `r${m.reg}`, label: m.kind === 'play' ? 'Program that played' : `Register ${place(m.reg)}`, name: M.nameOf(m.data), object: 'program', data: m.data, msgs: [Uint8Array.from(raw)] });
  }
  return items;
}
const dumpSpec = (g) => ({
  text: 'The 50 registers and the program that plays.', name: 'Registers', what: 'the registers', notes: 'The registers and the program that played.',
  plan: async () => {
    const api = { g, ctx: g.ctx };
    return [...range(5).map((row) => ({ label: `Registers ${row}.0-${row}.9`, read: async () => {
      const out = [];
      for (const c of range(10)) { const r = row * 10 + c, d = await register(api, r); g.setSlotName?.('program', 0, r, d ? M.nameOf(d) : '(empty)'); if (d) out.push(...M.dumpMessage(d, r, chOf(g.ctx))); }
      return out.length ? out : null;
    } })), { label: 'Program that plays', read: async () => M.dumpMessage(await ask(api, null), null, chOf(g.ctx)) }];
  },
});

// ------------------------------------------------------------------ Head Library translator
const REVERB_KIND = { 7: 'Hall', 8: 'Room', 9: 'Plate', 10: 'Infinite', 14: 'Inverse' }, find = (t, name) => M.SETTINGS[t].find((s) => s.name === name);
const part = (d, name) => { const s = find(d[0], name); return s ? clamp((M.word(d, s.slot) - s.min) / (s.max - s.min), 0, 1) : undefined; };
const numberIn = (t) => parseFloat(String(t).replace(/^[<>]/, ''));
const msOf = (d, s) => { const t = M.textOf(s, M.word(d, s.slot), d); if (/beat/.test(t)) { const r = find(d[0], 'RATE BPM'); return (numberIn(t) / 24) * (60000 / (M.word(d, r.slot) - 384)); } return numberIn(t); };
const firstDelay = (t) => M.SETTINGS[t].find((s) => s.voice === 0 && s.label.endsWith('delay'));
function toCommon(d) {
  const t = d[0], effects = {}, level = part(d, 'MIX % WET') ?? 1;
  if (M.isReverb(t)) {
    const e = effects.reverb = { type: REVERB_KIND[t], level }, r = find(t, 'RT MID S') || find(t, 'REV TIME S') || find(t, 'DURATION'), text = M.textOf(r, M.word(d, r.slot), d);
    e.seconds = text === 'Infinite' ? 60 : numberIn(text) / (/ms$/.test(text) ? 1000 : 1); e.time = clamp(e.seconds / 20, 0, 1);
    if (find(t, 'SIZE M')) e.size = part(d, 'SIZE M');
    e.preDelayMs = msOf(d, find(t, 'PDELAY')); e.preDelay = clamp(e.preDelayMs / 250, 0, 1);
  } else if (t === 6 || t === 13) effects.modulation = { type: 'RESONATOR', level };
  else {
    const f = M.SETTINGS[t].find((s) => /FDBK %$/.test(s.name)), ms = msOf(d, firstDelay(t));
    effects.delay = { type: typeName(t), level, ms: Math.round(ms), time: clamp(ms / 2000, 0, 1), feedback: clamp(Math.abs(numberIn(M.textOf(f, M.word(d, f.slot), d))) / 100, 0, 1) };
    const c = find(t, 'CHORUS');
    if (c && M.word(d, c.slot) > c.min) { effects.chorus = { type: 'CHORUS', level, depth: part(d, 'CHORUSING') }; effects.modulation = { ...effects.chorus }; }
  }
  return { model: 1, kind: 'effect', name: M.nameOf(d), effects, extra: { family: FAMILY, model: 'PCM70', algorithm: typeName(t), data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra, fx = c?.effects ?? {}, on = (k) => !!fx[k] && (fx[k].level ?? 1) > 0;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: M.tidy(x.data), report: tidy(r) }; }
  const mod = ['modulation', 'chorus', 'flanger', 'phaser'].find(on), kind = String(fx.reverb?.type ?? '').toLowerCase();
  const t = on('reverb') ? (/plate/.test(kind) ? 9 : /inver|gate|reverse/.test(kind) ? 14 : /infin|freeze/.test(kind) ? 10 : /room|chamber|ambi/.test(kind) ? 8 : 7) : mod && /reson|chord/i.test(fx[mod].type ?? '') ? 6 : on('delay') && !mod ? 5 : 4;
  const d = M.startProgram(t, String(c?.name ?? 'Init').normalize('NFKD').replace(/[^\x20-\x7e]/g, '')), put = (s, v, what) => { if (s && Number.isFinite(v)) { M.setSetting(d, s, clamp(Math.round(v), s.min, s.max)); r.approximated.push(what); } };
  const near = (s, want) => { let best = s.min, off = Infinity; for (let v = s.min; v <= s.max; v++) { const text = M.textOf(s, v, d); if (/^[<>]/.test(text)) continue; const n = numberIn(text) * (/ ms$/.test(text) || !/ s$/.test(text) ? 1 : 1000); if (Math.abs(n - want) < off) { off = Math.abs(n - want); best = v; } } return best; };
  if (on('reverb')) {
    const e = fx.reverb, size = find(t, 'SIZE M'), s = e.seconds ?? (Number.isFinite(e.time) ? e.time * 20 : NaN), pre = e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 250 : NaN);
    if (size && Number.isFinite(e.size)) put(size, size.min + clamp(e.size, 0, 1) * (size.max - size.min), 'Room size');
    if (Number.isFinite(s)) for (const n of ['RT LOW S', 'RT MID S', 'RTL STOP S', 'RTM STOP S', 'REV TIME S', 'DURATION']) { const p = find(t, n); if (p) put(p, near(p, s * 1000), 'Reverb time'); }
    if (Number.isFinite(pre)) put(find(t, 'PDELAY'), near(find(t, 'PDELAY'), pre), 'Reverb pre-delay');
    r.mapped.push(`Reverb as ${typeName(t)}`);
  } else if (on('delay')) {
    const ms = fx.delay.ms ?? (Number.isFinite(fx.delay.time) ? fx.delay.time * 2000 : NaN);
    if (firstDelay(t) && Number.isFinite(ms)) put(firstDelay(t), near(firstDelay(t), ms), 'Delay time');
    const f = M.SETTINGS[t].find((q) => /FDBK %$/.test(q.name)); if (f && Number.isFinite(fx.delay.feedback)) put(f, near(f, clamp(fx.delay.feedback, 0, 0.95) * 100), 'Delay feedback');
    if (t !== 6) r.mapped.push(`Delay as ${typeName(t)}`);
  }
  if (mod && t === 4) { put(find(4, 'CHORUS'), 512, 'Chorus voices'); put(find(4, 'CHORUSING'), 462 + 99 * clamp(fx[mod].depth ?? 0.4, 0, 1), 'Chorus depth'); r.mapped.push(`${caps(mod)} as Chorus + Echo`); } else if (mod && t === 6) r.mapped.push('Modulation as Resonant Chords');
  const level = [fx.reverb, fx.delay, fx[mod]].find((e) => e && (e.level ?? 1) > 0)?.level; if (Number.isFinite(level)) put(find(t, 'MIX % WET'), 462 + 100 * clamp(level, 0, 1), 'Mix');
  const used = on('reverb') ? ['reverb'] : [...(t === 6 ? [] : ['delay']), ...(mod ? [mod, ...(mod === 'modulation' ? ['chorus'] : [])] : [])];
  for (const k of Object.keys(fx)) if (!used.includes(k)) r.dropped.push(`Effect ${k}`);
  if (!on('reverb') && !on('delay') && !mod) r.dropped.push('No reverb, delay or modulation in the source');
  return { data: d, report: tidy({ ...r, approximated: [...new Set(r.approximated)] }) };
}

// ------------------------------------------------------------------ simulator
/** What the demo unit holds as a factory program: the unit's name for it, settings of our own. */
export const demoPreset = (at, sw = 3) => { const l = M.PRESETS[sw], x = [...l].reverse().find(([n]) => n <= at); return M.startProgram(x[2], x[1]); };
function simulate() {
  const st = { playing: M.startProgram(4, 'DEMO CHORUS'), registers: range(REGS).map((r) => (r < 22 ? M.startProgram(M.TYPE_LIST[r % 11], `DEMO ${r + 1}`) : new Uint8Array(SIZE))), channel: 0, protected: false, fix: true, software: 3, waits: false };
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { if (st.fix && (raw[0] & 15) === st.channel) { const p = raw[1]; if (p < REGS) { if (st.registers[p][0]) st.playing = st.registers[p].slice(); } else if (p < 120) st.playing = demoPreset(p - REGS, st.software); } return []; }
    const m = parse(raw); if (!m || m.ch !== st.channel) return [];
    if (m.kind === 'request') return m.reg === null ? [Uint8Array.from(M.dumpMessage(st.playing, null, m.ch))] : m.reg < REGS ? [Uint8Array.from(M.dumpMessage(st.registers[m.reg], m.reg, m.ch))] : [];
    if (m.ok === false) { st.waits = true; return []; }
    if (st.waits) return [];
    if (m.kind === 'play') { if (TYPES[m.data[0]]) st.playing = m.data; } else if (m.kind === 'register') { if (!st.protected && m.reg < REGS) st.registers[m.reg] = m.data; } else {
      const d = st.playing, s = m.n < 60 && M.settingOf(d[0], m.n), i = m.n % 10;
      if (s) M.setSetting(d, s, m.v); else if (m.n >= 60 && m.n < 70) d[M.SRC + i] = m.v & 255; else if (m.n >= 70 && m.n < 80) d[M.DST + i] = m.v & 255; else if (m.n >= 80 && m.n < 90) d[M.SCALE + i] = m.v & 255; else if (m.n >= 90 && m.n < 90 + M.NAME) d[M.NAME_AT + m.n - 90] = m.v & 127;
    }
    return [];
  } };
}

// ------------------------------------------------------------------ definition
const CHAINS = {
  4: ['IN', { label: 'Chorus', sub: 'sine or triangle' }, { label: '6 voices', sub: 'delay, feedback, pan' }, 'High cut', 'Diffusion', 'OUT'], 5: ['IN', { label: '6 voices', sub: 'delay, feedback on 1 and 2' }, 'Low cut', 'High cut', 'Pan', 'OUT'],
  6: ['IN', { label: '6 resonators', sub: 'pitch, resonance' }, 'Predelay', 'Pan', 'OUT'], 7: ['IN', { label: '4 reflections', sub: '2 left, 2 right' }, { label: 'Hall reverb', sub: 'with chorusing' }, 'High cut', 'OUT'],
  14: ['IN', { label: '6 reflections', sub: '3 left, 3 right' }, { label: 'Inverse room', sub: 'duration, slope' }, 'High cut', 'OUT'],
};
const reverbChain = (name) => ['IN', { label: '6 reflections', sub: '3 left, 3 right' }, name, 'High cut', 'OUT'];
const chainOf = (t) => CHAINS[t] || (t === 11 ? CHAINS[5].map((x) => (x.label === '6 voices' ? { ...x, sub: 'in parts of a beat' } : x)) : t === 12 ? CHAINS[4] : t === 13 ? CHAINS[6].map((x) => (x === 'Predelay' ? { label: 'Delay', sub: 'in parts of a beat' } : x)) : reverbChain(typeName(t)));
const isPlay = (raw) => { const m = parse(raw); return m?.kind === 'play' && !!m.ok; };
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 5,
  init: () => M.startProgram(4, 'INIT'), request: (ctx) => M.requestMessage(null, chOf(ctx)), match: isPlay, decode: (raw) => { const d = parse(raw).data; unit.type = d[0]; return d; },
  receive: (raw, d) => { const m = parse(raw); if (m?.kind === 'play' && m.ok && TYPES[m.data[0]]) return m.data; if (m?.kind !== 'setting' || !d) return null; const s = m.n < 60 && M.settingOf(d[0], m.n); if (!s) return null; const o = Uint8Array.from(d); M.setSetting(o, s, m.v); return o; },
  params, sendParam, sections: [{ key: 'effect', label: 'Effect' }, { key: 'patches', label: 'Patches' }],
  groupInfo: { ...Object.fromEntries(Object.entries(GROUP_NOTE).map(([k, note]) => [k, { note }])), 'Patch 1': { note: 'A patch lets a MIDI controller, a note or the Soft knob move a setting.' } },
  note: 'The program that plays. Each change is heard at once. Store it in a register to keep it.',
  nameField: { length: M.NAME, get: M.nameOf, set: (d, t) => { M.setName(d, t); return d; }, chars: M.NAME_CHARS, upper: true, group: 'Effect', help: 'Capital letters, digits and spaces', send: (d, ctx) => range(M.NAME).map((i) => M.settingMessage(90 + i, d[M.NAME_AT + i], chOf(ctx))) },
  name: M.nameOf, category: () => 'none', patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Send the whole program to the unit. Nothing is stored', memory: false, build: (d, ctx) => [play(d, ctx)] },
  generator: fxGenerator({ params, alg: 'type', label: 'Effect', send: 'all' }), actions: [putBack, findChannel],
  galleries: [{ key: 'algorithms', page: 'Effects', icon: '▦', param: 'type', note: 'What each effect is made of. Choose one to start with it.', label: (v) => typeName(v), draw: ({ value }) => blockChain(chainOf(value)) }],
  slots: {
    label: 'Registers and programs', banks: [[0, 'Registers'], [1, 'Programs, software 3.0'], [2, 'Programs, software 2.0']], count: (b) => (b ? M.PRESETS[LISTS[b]].length : REGS), slotLabel: (b, i) => place(b ? M.PRESETS[LISTS[b]][i][0] : i), names: (b) => (b ? M.PRESETS[LISTS[b]].map(([, n]) => n) : null),
    writable: (b) => !b, name: M.nameOf, note: (b) => (b ? 'The PCM70 shows its software number when it starts. Edit reads the program from the unit once and keeps it in the Branch Library. It plays then.' : 'Edit reads the register and plays it. Store writes the program here.'),
    fetch: async (api, b, i) => { const d = b ? await kept[LISTS[b]].fetch(api, i) : await register(api, i); if (!d) throw new Error(`Register ${place(i)} is empty.`); api.send([play(d, api.ctx)]); return d; },
    scanBank: async (api, b, onName) => { if (b) M.PRESETS[LISTS[b]].forEach(([, n], i) => onName(i, n)); else for (const i of range(REGS)) { const d = await register(api, i); onName(i, d ? M.nameOf(d) : '(empty)'); } },
    store: (_b, i, ctx, d) => [store(i, d, ctx)], storeQuestion: (_b, i, _ctx, d) => `Store "${M.nameOf(d)}" in register ${place(i)}? It replaces what is there. Put back writes that again.`,
    stored: async (api, _b, i, d) => sameSound(await ask(api, i).catch(() => null), M.forRegister(d)),
  },
  toSyx: (d, ctx) => play(d, ctx), fromSyx: (msgs) => { for (const raw of msgs) { const m = parse(raw); if (m?.ok && m.data && TYPES[m.data[0]]) return m.data; } return null; },
  toCommon, fromCommon,
};
const def = {
  coverage: 'Edits the program that plays live: all settings of the eleven effects, the ten MIDI patches and the name. Reads and writes the 50 registers. Reads the factory programs of software 3.0 and 2.0. The MIDI settings of the unit have no message. Checked with its own software in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI CHNL', value: 'The channel chosen here', where: 'PGM, 7.0 CONTROL PGM, page 1.0', need: 'everything this editor reads and sends.', required: true, more: 'With OMNI on, the unit still checks the channel of these messages. "Find the MIDI channel" on the Program page tries all 16.' },
    { name: 'M PROTECT', value: 'OFF', where: 'PGM, 7.0 CONTROL PGM, page 0.1', need: 'storing in a register that is in use.', required: true, more: 'With protection on, the unit ignores the store. The editor reads the register back and tells you.' },
    { name: 'PGM CHNG', value: 'FIX', where: 'PGM, 7.0 CONTROL PGM, page 1.2', need: 'reading the factory programs.', more: 'The unit starts with this setting OFF. Registers and live edits do not need it.' },
  ],
  midiNotes: [
    'SysEx F0 06 00 <op and channel> ... F7. Op 0: the program that plays, 1: a register, 2: one setting, 3: a request.',
    'A program is 167 bytes, each as two nibbles, the high one first. The checksum is the sum of the nibbles, 7 bits.',
    'A setting has the number that the unit shows: 1.3 is number 13. 60-89 are the patches, 90-102 the name. The value has 14 bits, the high part first; 512 is the middle.',
    'The setting of all voices (LVL MST and others) moves each voice by the same step.',
    'Program changes work only outside the parameter pages, and only with PGM CHNG on FIX or TBL. FIX: 1-50 are the registers, 51-120 the programs 0.0-6.9.',
    'Never send a program with another type than 4-14, or with a wrong checksum: the unit stops, or waits until LOAD is pressed.',
  ],
  sysex: { manufacturer: [0x06], model: 0x00 }, keyboard: false, identity: false, minGap: 20, gapAfter,
  requests: [{ label: 'Program that plays', bytes: (ctx) => M.requestMessage(null, chOf(ctx)), timeout: 2500 }, ...range(REGS).map((r) => ({ label: `Register ${place(r)}`, bytes: (ctx) => M.requestMessage(r, chOf(ctx)), timeout: 2500 }))],
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry),
  isOwn: (raw) => !!parse(raw), isRequest: (raw) => parse(raw)?.kind === 'request', recognise: (raw) => ['play', 'register'].includes(parse(raw)?.kind),
  describe, libraryItems, simulate, neverSend, skipOnSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend, objects: [program],
};
withUnitPresets(def, kept[3]); withUnitPresets(def, kept[2]);
export default def;
export const _test = { unit, params, program, simulate, play, store, describe, libraryItems, gapAfter, beforeWrite, afterSend, putBack, findChannel, kept, toCommon, fromCommon, dumpSpec };
