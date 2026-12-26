// Lexicon 480L (1986), software V4.10, read from its EPROMs and run in an emulator. The program and its messages are in
// lexicon-480l-format.js, the algorithms and texts in lexicon-480l-data.js. Protocol, what is blocked and what was checked: docs/devices/lexicon-480l.md.
import * as M from './lexicon-480l-format.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { blockChain } from './fx-blocks.js';
import { partsDump } from '../generic/partsdump.js';

const ID = 'lexicon-480l', FAMILY = ID, { parse, SIZE, REGS, ALGOS, ALGO_LIST, FIRST_REG, FIRST_CART } = M;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), range = (n) => Array.from({ length: n }, (_, i) => i);
const place = (i) => `${Math.floor(i / 10) + 1}.${(i + 1) % 10}`; // key 10 is the key "0", as on the LARC
const nice = (t) => t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
export const algoName = (id) => ALGOS[id]?.name ?? `Algorithm ${id}`;
export const setupLabel = (i) => (i >= FIRST_CART ? `Cartridge register ${place(i - FIRST_CART)}` : i >= FIRST_REG ? `Register ${place(i - FIRST_REG)}` : `${place(i - 1)}${M.PRESETS[i - 1]?.[1] ? ` ${nice(M.PRESETS[i - 1][1])}` : ''}`);
/** What the last stores replaced. */
const unit = { undo: [] };

// ------------------------------------------------------------------ settings of the program
const HELP = {
  oo: '', level: 'The fine level is part of the text', dly: 'At 48 kHz. At 44.1 kHz the time is 9 % longer', dlym: 'With "Delay times". At 48 kHz; at 44.1 kHz the time is 9 % longer', rt: 'It follows the size', spread: 'It follows the size', wander: 'A small room limits it',
  half: 'Not longer than the sample', semi: 'The two channels, or the left one', fine: 'Steps of 0.25 dB, below -12 dB of 0.5 dB', fine16: 'How far to the next frequency', order: 'Which one starts first',
};
const NOTES = { 'Input blend': 'Between stereo and mono, and on to exchanged channels', 'Level and pitch': '64: the pitch follows the level as in nature', 'Low ratio': '128 is 2:1', 'Treble ratio': '128 is 2:1', 'Splice time': '16 is normal', 'Right azimuth': '2 is normal', Decade: 'The frequency is multiplied by this', 'Decay when it stops': 'How the reverb behaves when the input stops: as a reverb, or as an effect that does not follow the size', Mode: 'Reverb: the time follows the size. Effects: it does not', 'Band 1 right frequency': 'Not used while the stereo link is on', 'Band 2 right frequency': 'Not used while the stereo link is on', 'Speaker angle': 'As seen from the listener' };
const live = (at, sub) => (at === 'B' ? sub + 1 : sub);
function settingParam(id, s, at) {
  const all = range(s.count), long = s.count > 130 ? { control: 'list' } : {}, moves = M.MOVES.has(s.kind), other = (d) => M.word(d, 0) !== id;
  const base = { key: `a${id}n${s.n}`, group: s.group, label: s.label, offset: M.settingAt(s), size: 2, get: (d) => M.word(d, M.settingAt(s)), set: (d, v) => M.setWord(d, M.settingAt(s), clamp(v, 0, s.count - 1)), lex: [live(at, 3), s.n], help: NOTES[s.label] ?? HELP[s.kind] ?? '' };
  // a plain number, or one with thousands of steps: typed, with its text beside it
  if (s.kind === 'n' || s.count > 1200) return { ...base, min: 0, max: s.count - 1, input: 'number', format: (v) => M.textOf(id, s, clamp(v, 0, s.count - 1), null), dynamic: (d) => (other(d) ? { hidden: true } : { hidden: false, format: (v) => M.textOf(id, s, clamp(v, 0, s.count - 1), d) }) };
  const list = moves ? null : all.map((v) => [v, M.textOf(id, s, v, null)]);
  return { ...base, ...long, options: list ?? all.map((v) => [v, String(v)]), dynamic: (d) => (other(d) ? { hidden: true } : { hidden: false, options: list ?? all.map((v) => [v, M.textOf(id, s, v, d)]) }) };
}
const EVENT = M.NOTE_EVENT, sources = (i) => M.SOURCES.map((t, v) => [v, t]).filter(([v]) => v !== EVENT || i < 4);
const DESTS = range(64).map((n) => [n, `Setting ${n}`]), NOTE_NAMES = range(128).map((n) => [n, M.textOf(2, { kind: 'note' }, n)]);
const destinations = (d) => (M.algo(d)?.settings ?? []).filter((s) => s.count > 1).map((s) => [s.n, s.label]);
function patchParams(at) {
  return range(M.PATCHES).flatMap((i) => {
    const w = (d, k) => M.word(d, M.patchAt(d, i, k)), put = (d, k, v) => M.setWord(d, M.patchAt(d, i, k), v), group = `Patch ${i + 1}`, sub = live(at, 5);
    const off = (d) => !M.algo(d) || !w(d, 0), note = (d) => !off(d) && w(d, 0) === EVENT, shown = (d) => !off(d) && !note(d), base = { section: 'patches', group, offset: 0 };
    const keep = (l, v, t) => (l.some(([n]) => n === v) ? l : [...l, [v, t]]);
    const low = (d) => w(d, 2) & 127, high = (d) => w(d, 2) >> 7 & 127;
    return [
      { ...base, key: `src${i}`, label: 'Source', options: sources(i), relayout: true, get: (d) => w(d, 0), help: 'What moves the setting: a MIDI controller, a note or its velocity',
        set: (d, v) => { const was = w(d, 0) === EVENT; put(d, 0, v); if (v === EVENT && !was) { put(d, 1, M.EVENTS[M.word(d, 0)]?.at(-1)[0] ?? 0); put(d, 2, 127 << 7); } else if (was && v !== EVENT) { put(d, 1, 1); put(d, 2, 300); } },
        send: (_v, ctx, d) => [0, 1, 2].map((k) => M.valueMessage(sub, 10 * k + i, w(d, k), chOf(ctx))) },
      { ...base, key: `dst${i}`, label: 'Setting', options: DESTS, get: (d) => w(d, 1), set: (d, v) => put(d, 1, v), lex: [sub, 10 + i], help: 'The setting that moves', dynamic: (d) => ({ hidden: !shown(d), options: keep(destinations(d), w(d, 1), `Setting ${w(d, 1)} (not in this program)`) }) },
      { ...base, key: `amt${i}`, label: 'Amount', min: -200, max: 200, input: 'number', unit: '%', get: (d) => clamp(w(d, 2), 0, 400) - 200, set: (d, v) => put(d, 2, clamp(v, -200, 200) + 200), lex: [sub, 20 + i, 200], format: (v) => (v > 0 ? `+${v}` : String(v)), help: 'How far, and in which direction. 100 % moves over the whole range', dynamic: (d) => ({ hidden: !shown(d) }) },
      { ...base, key: `ev${i}`, label: 'Event', options: range(9).map((n) => [n, `Event ${n}`]), get: (d) => w(d, 1), set: (d, v) => put(d, 1, v), lex: [sub, 10 + i], help: 'What the note starts. Only samplers, Doppler and Pitch Change have events', dynamic: (d) => ({ hidden: !note(d), options: keep(M.EVENTS[M.word(d, 0)] ?? [], w(d, 1), `Event ${w(d, 1)} (not in this program)`) }) },
      { ...base, key: `lo${i}`, label: 'Low note', options: NOTE_NAMES, get: low, set: (d, v) => put(d, 2, v | high(d) << 7), send: (_v, ctx, d) => [M.valueMessage(sub, 20 + i, w(d, 2), chOf(ctx))], dynamic: (d) => ({ hidden: !note(d) }) },
      { ...base, key: `hi${i}`, label: 'High note', options: NOTE_NAMES, get: high, set: (d, v) => put(d, 2, low(d) | v << 7), send: (_v, ctx, d) => [M.valueMessage(sub, 20 + i, w(d, 2), chOf(ctx))], dynamic: (d) => ({ hidden: !note(d) }) },
    ];
  });
}
const paramsOf = (at) => [
  { key: 'algorithm', section: 'effect', group: 'Program', label: 'Algorithm', offset: 0, options: ALGO_LIST.map((id) => [id, algoName(id)]), relayout: true, help: 'Another algorithm starts with settings of the editor. The patches start empty',
    get: (d) => M.word(d, 0), set: (d, v) => { if (M.word(d, 0) !== v && ALGOS[v]) d.set(M.start(v, M.nameOf(d))); }, send: (_v, ctx, d) => M.setupMessage(d, at, chOf(ctx)) },
  ...ALGO_LIST.flatMap((id) => ALGOS[id].settings.filter((s) => s.count > 1).map((s) => ({ section: 'effect', ...settingParam(id, s, at) }))),
  ...patchParams(at),
];
const sendParam = (p, v, _d, ctx) => (p.lex ? M.valueMessage(p.lex[0], p.lex[1], v + (p.lex[2] ?? 0), chOf(ctx)) : null);

// ------------------------------------------------------------------ reading
async function ask(api, bytes, ok, timeout = 2500) {
  for (let i = 1; ; i++) {
    try { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { const m = parse(raw); return !!m?.ok && ok(m); }, timeout }); return parse(r.raw ?? r); } catch (err) { if (err?.cancelled || i >= 2) throw err; }
  }
}
const askLive = async (api, at) => (await ask(api, M.askLive(at, chOf(api.ctx)), (m) => m.kind === 'live' && m.at === at)).data;
const askSetup = async (api, i) => (await ask(api, M.askSetup(i, chOf(api.ctx)), (m) => m.kind === 'stored' && m.index === i)).data;
const askWords = async (api) => (await ask(api, M.askGlobals(chOf(api.ctx)), (m) => m.kind === 'globals')).words;
const filled = (d) => !!d && M.word(d, 0) > 0;
const CART = ['There is no cartridge in the 480L.', 'The cartridge is not formatted. Do it on the unit: that clears it.'];
/** Asked before the cartridge is read: without one the unit does not answer. */
async function cartridge(api, how = true) { const s = (await askWords(api))[6]; if (s < 2 && how) throw new Error(CART[s]); return s >= 2; }
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const storesOf = (msgs) => msgs.map((raw) => parse(raw)).filter((m) => m?.kind === 'stored' && m.ok);
const NO_WRITE = 'The 480L did not keep it. In CONTROL mode, set PRO to OFF on page 2 and RCV to ORIGINAL SRC on page 6.';
/** What the registers hold is read first: Put back writes it again. */
async function beforeWrite(api, msgs) {
  const old = [], list = storesOf(msgs);
  if (list.some((m) => m.index >= FIRST_CART)) await cartridge(api);
  for (const m of list) old.push([m.index, await askSetup(api, m.index)]);
  if (old.length) { unit.undo.push(old); unit.undo.splice(0, unit.undo.length - 20); }
  return true;
}
async function afterSend(api, msgs) {
  const lost = [], unread = [];
  for (const m of storesOf(msgs)) { try { if (!same(await askSetup(api, m.index), m.data)) lost.push(setupLabel(m.index)); } catch { unread.push(setupLabel(m.index)); } }
  for (const m of msgs.map((raw) => parse(raw)).filter((x) => x?.kind === 'map' && x.ok)) { try { if (!same((await ask(api, M.askMap(m.at, chOf(api.ctx)), (x) => x.kind === 'map' && x.at === m.at)).map, m.map)) lost.push(`Program map ${m.at}`); } catch { unread.push(`Program map ${m.at}`); } }
  return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1);
    if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    const bad = [], empty = [];
    for (const [i, d] of last) {
      if (!filled(d)) { empty.push(setupLabel(i)); continue; }
      const m = Uint8Array.from(M.setupMessage(d, i, chOf(api.ctx))); await api.g.client.send(m, { gapAfter: gapAfter(m) }); if (!same(await askSetup(api, i), d)) bad.push(setupLabel(i));
    }
    if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. ${NO_WRITE}`, 'warn', 10000); return false; }
    unit.undo.pop(); api.toast(empty.length ? `Done. ${empty.join(', ')} was empty before: clear it on the unit with CLR SETUP.` : 'The last store is undone.', empty.length ? 'warn' : 'good', 8000); api.g.emit?.('refresh'); return true;
  },
};
const findChannel = {
  label: 'Find the channel', title: 'Ask the 480L on all 16 SysEx channels and use the one that answers',
  run: async (api) => {
    for (const ch of range(16)) {
      try { await api.g.client.request(Uint8Array.from(M.askGlobals(ch)), { match: (_m, raw) => parse(raw)?.kind === 'globals', timeout: 700 }); api.g.channel = ch; api.toast(`The 480L is on SysEx channel ${ch + 1}.`, 'good'); return; } catch (err) { if (err?.cancelled) throw err; }
    }
    api.toast('The 480L did not answer. Check both MIDI cables.', 'warn', 8000);
  },
};

// ------------------------------------------------------------------ pace, files
function gapAfter(b) {
  const m = parse(b); if (!m) return 0;
  if (m.kind === 'live' || m.kind === 'event') return 1200; // the signal processors take the program: about 0.9 s
  if (m.kind === 'value') return m.sub === 2 && m.param < 2 ? 2000 : 10;
  return m.kind === 'stored' || m.kind === 'map' ? 80 : m.kind === 'globals' ? 2000 : 0;
}
const neverSend = (raw) => M.harmful(raw);
const skipOnSend = (raw) => { const m = parse(raw); if (m?.kind === 'stored' && m.ok && !filled(m.data)) return 'empty register(s)'; if (m?.kind === 'stored' && m.ok && m.index < FIRST_REG) return 'factory program(s)'; return M.harmful(raw) ? 'message(s) that the 480L must not get' : m?.kind === 'request' ? 'request(s)' : null; };
const rewriteOnSend = (raw, ctx) => { const m = parse(raw); if (!m || m.ch === chOf(ctx)) return null; const o = Uint8Array.from(raw); o[3] = (o[3] & 0xf0) | chOf(ctx); return [o]; };
function sendQuestion(msgs) {
  const n = storesOf(msgs).filter((m) => filled(m.data)).length, l = msgs.map((raw) => parse(raw)), maps = l.some((m) => m?.kind === 'map'), set = l.some((m) => m?.kind === 'globals');
  if (!n && !maps && !set) return null;
  const what = [n ? `${n} register${n > 1 ? 's' : ''}` : '', maps ? 'the program map' : '', set ? 'the settings of the unit' : ''].filter(Boolean).join(' and ');
  return { title: 'Replace memory', text: `Replace ${what} on the 480L?${n ? ' The editor reads the old registers first: Put back writes them again.' : ''}`, ok: 'Replace' };
}
const titleOf = (d) => (filled(d) ? `"${M.nameOf(d)}" (${algoName(M.word(d, 0))})` : '(empty)');
function describe(raw) {
  const m = parse(raw); if (!m) return raw[0] === 0xf0 && raw[1] === 6 && raw[2] === 1 ? '480L message' : null;
  if (m.kind === 'request') return `480L request: ${m.op === 9 ? (m.sub ? `the program of machine ${m.sub === 4 ? 'B' : 'A'}` : 'settings') : m.op === 10 ? 'program map' : m.op === 3 ? 'all registers' : setupLabel(m.index)}`;
  if (!m.ok) return '480L message (damaged)';
  if (m.kind === 'value') return `480L value ${m.param} of table ${m.sub} = ${m.value}`;
  if (m.kind === 'event') return m.sub === 7 || m.sub === 8 ? `480L: load ${setupLabel(m.value)}` : '480L event';
  if (m.kind === 'globals') return '480L settings'; if (m.kind === 'map') return `480L program map ${m.at}`;
  return `480L ${m.kind === 'live' ? `program of machine ${m.at}` : setupLabel(m.index)} ${titleOf(m.data)}`;
}
function libraryItems(msgs) {
  const items = [];
  for (const raw of msgs) {
    const m = parse(raw), own = Uint8Array.from(raw);
    if (m?.ok && (m.kind === 'live' || m.kind === 'stored')) { if (ALGOS[M.word(m.data, 0)]) items.push({ key: m.kind === 'live' ? `live${m.at}` : `s${m.index}`, label: m.kind === 'live' ? `Program of machine ${m.at}` : setupLabel(m.index), name: M.nameOf(m.data), object: m.at === 'B' ? 'programB' : 'program', data: m.data, msgs: [own] }); continue; }
    if (m?.ok && m.kind === 'map') { items.push({ key: `map${m.at}`, label: `Program map ${m.at}`, name: '', object: `map${m.at}`, data: mapData(m.map), msgs: [own] }); continue; }
    if (m?.ok && m.kind === 'globals') { items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data: wordsData(m.words), msgs: [own] }); continue; }
    if (m?.kind !== 'request') items.push({ key: `x${items.length}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] });
  }
  return items;
}
const dumpSpec = (g) => ({
  text: 'The registers, a cartridge if there is one, the programs that play, the program maps and the settings.', name: 'All registers', what: 'the registers and settings', notes: 'Registers, programs that played, program maps, settings.',
  plan: async () => {
    const api = { g, ctx: g.ctx }, ch = chOf(g.ctx), w = await askWords(api), split = w[0] > 0;
    const bank = (first, b, k) => async () => { const out = []; for (const c of range(10)) { const i = first + 10 * k + c, d = await askSetup(api, i); g.setSlotName?.('program', b, i - first, filled(d) ? M.nameOf(d) : '(empty)'); if (filled(d)) out.push(...M.setupMessage(d, i, ch)); } return out.length ? out : null; };
    const map = (at) => ({ label: `Program map ${at}`, read: async () => M.mapMessage((await ask(api, M.askMap(at, ch), (m) => m.kind === 'map' && m.at === at)).map, at, ch) });
    const now = (at) => ({ label: `Program of machine ${at}`, read: async () => M.setupMessage(await askLive(api, at), at, ch) });
    return [...range(5).map((k) => ({ label: `Registers, bank ${k + 1}`, read: bank(FIRST_REG, 0, k) })), ...(w[6] >= 2 ? range(5).map((k) => ({ label: `Cartridge, bank ${k + 1}`, read: bank(FIRST_CART, 1, k) })) : []),
      now('A'), map('A'), ...(split ? [now('B'), map('B')] : []), { label: 'Settings', read: async () => M.globalsMessage(w, ch) }];
  },
});

// ------------------------------------------------------------------ Head Library translator
const KIND = { 2: 'Hall', 6: 'Room', 103: 'Hall', 104: 'Ambience', 137: 'Room' }, find = (id, t) => ALGOS[id].settings.find((s) => s.label === t || s.label.startsWith(t));
const val = (d, t) => { const s = find(M.word(d, 0), t); return s ? M.word(d, M.settingAt(s)) : undefined; }, part = (d, t) => { const s = find(M.word(d, 0), t); return s ? val(d, t) / (s.count - 1) : undefined; };
const textAt = (d, t) => { const id = M.word(d, 0), s = find(id, t); return s ? M.textOf(id, s, val(d, t), d) : ''; };
const levelIn = (t) => (t === 'Off' ? 0 : 10 ** (parseFloat(t) / 20));
function toCommon(d) {
  const id = M.word(d, 0), effects = {}, mix = part(d, 'Mix'), level = mix ?? 1;
  if (KIND[id]) {
    const e = effects.reverb = { type: /PLATE/.test(M.nameOf(d)) ? 'Plate' : /ROOM|CHAM|CLUB/.test(M.nameOf(d)) ? 'Room' : KIND[id], level: id === 137 ? levelIn(textAt(d, 'Reverb level')) : level }, t = textAt(d, id === 104 ? 'Reverb time' : 'Mid time');
    if (t) { e.seconds = t === 'Infinite' ? 60 : parseFloat(t); e.time = clamp(e.seconds / 20, 0, 1); }
    if (find(id, 'Size')) e.size = part(d, 'Size');
    if (find(id, 'Predelay')) { e.preDelayMs = parseFloat(textAt(d, 'Predelay')); e.preDelay = clamp(e.preDelayMs / 250, 0, 1); }
  } else if (id === 3 || id === 37) {
    const ms = parseFloat(textAt(d, id === 3 ? 'Delay 1' : 'Delay left')), back = parseFloat(textAt(d, id === 3 ? 'Feedback 1' : 'Feedback left'));
    effects.delay = { type: algoName(id), level: id === 3 ? levelIn(textAt(d, 'Delay 1 level')) : level, ms: Math.round(ms), time: clamp(ms / 2000, 0, 1), feedback: clamp(Math.abs(back) / 100, 0, 1) };
    if (id === 37 && val(d, 'Sweep depth left')) { effects.chorus = { type: 'CHORUS', level, depth: part(d, 'Sweep depth left'), rate: part(d, 'Speed left') }; effects.modulation = { ...effects.chorus }; }
  } else if (id === 5) { effects.chorus = { type: 'MULTI VOICE', level, depth: part(d, 'Wander'), rate: part(d, 'Spin') }; effects.modulation = { ...effects.chorus }; } else if (id === 18) effects.harmonizer = { type: 'PITCH SHIFT', level, semitones: val(d, 'Interval left') - 12 };
  else if (id === 50 || id === 112) { const g = (t) => clamp((val(d, t) - 24) / 24, -1, 1); effects.eq = id === 50 ? { type: 'PARAMETRIC', level: 1, low: g('Band 1 left gain'), high: g('Band 2 left gain') } : { type: 'PARAMETRIC', level: 1, low: g('Low gain'), mid: g('Low mid gain'), high: g('High gain') }; } else if (id === 105 || id === 107) effects.compressor = { type: 'COMPRESSOR', level: 1, amount: part(d, id === 105 ? 'Ratio' : 'Low ratio') };
  else if (id === 106) effects.distortion = { type: 'DISTORTION', level: part(d, 'Distortion mix'), drive: part(d, 'Distortion gain') };
  return { model: 1, kind: 'effect', name: M.nameOf(d), effects, extra: { family: FAMILY, model: '480L', algorithm: algoName(id), data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra, fx = c?.effects ?? {}, on = (k) => !!fx[k] && (fx[k].level ?? 1) > 0;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: M.tidy(x.data), report: tidy(r) }; }
  const mod = ['modulation', 'chorus', 'flanger', 'phaser'].find(on), kind = String(fx.reverb?.type ?? '').toLowerCase();
  const id = on('reverb') ? (/ambi/.test(kind) ? 104 : /plate|room|chamber|club|spring/.test(kind) ? 6 : 103) : on('delay') ? 37 : on('harmonizer') ? 18 : mod ? 5 : on('distortion') ? 106 : on('compressor') ? 105 : on('eq') ? 112 : 103;
  const d = M.start(id, String(c?.name ?? 'Init').normalize('NFKD').replace(/[^\x20-\x7e]/g, '')), put = (t, v, what) => { const s = find(id, t); if (s && Number.isFinite(v)) { M.setWord(d, M.settingAt(s), clamp(Math.round(v), 0, s.count - 1)); r.approximated.push(what); } };
  const near = (t, want) => { const s = find(id, t); let best = 0, off = Infinity; for (let v = 0; v < s.count; v++) { const n = parseFloat(M.textOf(id, s, v, d)); if (Math.abs(n - want) < off) { off = Math.abs(n - want); best = v; } } return best; }, all = (t, v) => { const s = find(id, t); return v * (s.count - 1); };
  let used = [];
  if (on('reverb')) {
    const e = fx.reverb, s = e.seconds ?? (Number.isFinite(e.time) ? e.time * 20 : NaN), pre = e.preDelayMs ?? (Number.isFinite(e.preDelay) ? e.preDelay * 250 : NaN), t = id === 104 ? 'Reverb time' : 'Mid time';
    if (Number.isFinite(e.size)) put('Size', all('Size', clamp(e.size, 0, 1)), 'Room size');
    if (Number.isFinite(s)) put(t, s >= 60 && id === 103 ? 64 : near(t, s), 'Reverb time');
    if (Number.isFinite(pre)) put('Predelay', near('Predelay', pre), 'Reverb pre-delay');
    r.mapped.push(`Reverb as ${algoName(id)}`); used = ['reverb'];
  } else if (id === 37) {
    const ms = fx.delay.ms ?? (Number.isFinite(fx.delay.time) ? fx.delay.time * 2000 : NaN);
    for (const side of ['left', 'right']) {
      if (Number.isFinite(ms)) put(`Delay ${side}`, near(`Delay ${side}`, ms), 'Delay time'); if (Number.isFinite(fx.delay.feedback)) put(`Feedback ${side}`, 99 + 99 * clamp(fx.delay.feedback, 0, 0.95), 'Delay feedback');
      put(`Sweep depth ${side}`, mod ? 1 + 29 * clamp(fx[mod].depth ?? 0.3, 0, 1) : 0, 'Sweep');
    }
    r.mapped.push('Delay as Prime Time'); used = ['delay', ...(mod ? [mod, 'chorus'] : [])];
  } else if (id === 18) { const n = Number(fx.harmonizer.semitones ?? fx.harmonizer.interval ?? 0); put('Interval left', 12 + clamp(Number.isFinite(n) ? n : 0, -12, 11), 'Pitch interval'); r.mapped.push('Pitch shift as Pitch Change'); used = ['harmonizer']; } else if (id === 5) { put('Wander', 255 * clamp(fx[mod].depth ?? 0.3, 0, 1), 'Chorus depth'); put('Spin', 48 * clamp(fx[mod].rate ?? 0.5, 0, 1), 'Chorus speed'); r.mapped.push(`${nice(mod)} as Effects`); used = [mod, 'chorus']; } else if (id === 106) { put('Distortion gain', 255 * clamp(fx.distortion.drive ?? 0.5, 0, 1), 'Distortion'); r.mapped.push('Distortion as Frequency Distression'); used = ['distortion']; } else if (id === 105) { put('Ratio', 254 * clamp(fx.compressor.amount ?? 0.5, 0, 1), 'Compressor ratio'); r.mapped.push('Compressor as Dynamics'); used = ['compressor']; } else if (id === 112) { for (const [k, t] of [['low', 'Low gain'], ['mid', 'Low mid gain'], ['high', 'High gain']]) if (Number.isFinite(fx.eq[k])) put(t, 24 + 24 * clamp(fx.eq[k], -1, 1), 'Equalizer'); r.mapped.push('Equalizer as Mono Parametric EQ'); used = ['eq']; }
  const level = [fx[used[0]]].find(Boolean)?.level; if (Number.isFinite(level) && find(id, 'Mix')) put('Mix', 255 * clamp(level, 0, 1), 'Mix');
  for (const k of Object.keys(fx)) if (!used.includes(k)) r.dropped.push(`Effect ${k}`);
  if (!used.length) r.dropped.push('No effect in the source that the 480L has');
  return { data: d, report: tidy({ ...r, approximated: [...new Set(r.approximated)] }) };
}

// ------------------------------------------------------------------ simulator
function simulate() {
  const st = { live: { A: M.start(103, 'DEMO HALL'), B: M.start(3, 'DEMO DELAYS') }, setups: new Map(range(20).map((r) => [FIRST_REG + r, M.start(ALGO_LIST[r], `DEMO ${r + 1}`)])), words: [2, 1, 0, 0, 0, 0, 0, 2, 0, 0, 0], maps: { A: range(128).map((i) => i + 1), B: range(128).map(() => 0xfff) }, midi: {} };
  const setup = (i) => st.setups.get(i) ?? (i > 0 && i <= 210 && ALGOS[M.PRESETS[i - 1][0]] ? M.start(M.PRESETS[i - 1][0], M.PRESETS[i - 1][1]) : i >= FIRST_REG ? new Uint8Array(SIZE) : null);
  const shut = (i) => (i >= FIRST_CART ? st.words[6] < 2 || st.words[5] > 1 : st.words[5] & 1) && filled(setup(i));
  return { state: st, handle(raw) {
    const m = parse(raw), ch = st.words[8], out = (b) => [Uint8Array.from(b)]; if (!m || m.ch !== ch) return [];
    if (m.kind === 'request' && m.ok) {
      const B = m.sub === 4; if (B && !st.words[0]) return [];
      if (m.sub === 0 && m.op === 9) return out(M.globalsMessage(st.words, ch));
      if (m.sub === 0 && (m.op === 5 || m.op === 7)) { const d = m.index >= FIRST_CART && st.words[6] < 2 ? null : setup(m.index); return d ? out(M.setupMessage(d, m.index, ch)) : []; }
      if (m.sub === 3 || B) return m.op === 9 ? out(M.setupMessage(st.live[B ? 'B' : 'A'], B ? 'B' : 'A', ch)) : m.op === 10 ? out(M.mapMessage(st.maps[B ? 'B' : 'A'], B ? 'B' : 'A', ch)) : [];
      return [];
    }
    if (!m.ok) return [];
    if (m.kind === 'live' && ALGOS[M.word(m.data, 0)] && (m.at === 'A' || st.words[0])) st.live[m.at] = m.data;
    if (m.kind === 'stored' && m.index >= FIRST_REG && !shut(m.index)) st.setups.set(m.index, m.data);
    if (m.kind === 'map') st.maps[m.at] = m.map;
    if (m.kind === 'globals') m.words.forEach((v, i) => { st.words[i] = v; });
    if (m.kind === 'event' && (m.sub === 7 || m.sub === 8) && m.param === 0) { const d = setup(m.value); if (filled(d)) st.live[m.sub === 8 ? 'B' : 'A'] = d.slice(); }
    if (m.kind === 'value') {
      const at = m.sub & 1 ? 'A' : 'B', d = st.live[at], { sub, param: p, value: v } = m;
      if (sub === 2) st.words[p] = v; else if (sub < 5) { const s = M.algo(d).settings[p]; if (s && v < s.count) M.setWord(d, M.settingAt(s), v); } else if (sub < 7) M.setWord(d, M.patchAt(d, p % 10, Math.floor(p / 10)), v); else if (sub < 9) st.midi[`${at}${p}`] = v; else if (sub < 11) st.maps[at][p] = v & 0xfff; else if (p < M.NAME) d[2 + p] = v & 127;
    }
    return [];
  } };
}

// ------------------------------------------------------------------ definition
const CHAINS = {
  2: ['IN', { label: '6 pre-echoes', sub: 'left and right' }, { label: 'Predelay' }, { label: 'Reverb', sub: 'size, shape, spread' }, 'High cut', 'OUT'], 6: ['IN', { label: '2 pre-echoes' }, 'Predelay', { label: 'Dense reverb', sub: 'rooms and plates' }, 'High cut', 'OUT'],
  103: ['IN', { label: '4 pre-echoes' }, 'Predelay', { label: 'Random reverb', sub: 'spin and wander' }, 'High cut', 'OUT'], 104: ['IN', 'Predelay', { label: 'Ambience', sub: 'early sound' }, { label: 'Reverb', sub: 'level' }, 'High cut', 'OUT'],
  5: ['IN', { label: 'Low cut', sub: 'left, right' }, { label: 'Input blend' }, { label: '4 to 40 voices', sub: 'slope, length, spin' }, 'Diffusion', 'OUT'], 3: ['IN', { label: '4 delays', sub: '2 left, 2 right' }, { label: 'Feedback', sub: 'with high cut' }, 'Pan', 'OUT'],
  37: ['IN', { label: '2 delays', sub: 'swept' }, { label: 'Feedback', sub: 'and cross feedback' }, 'High cut', 'Pan', 'OUT'], 18: ['IN', 'Predelay', { label: 'Pitch', sub: 'interval, glide, fine' }, 'Feedback', 'OUT'], 11: ['IN', { label: 'Trigger' }, { label: 'Doppler', sub: 'speed, time, distance' }, 'OUT'],
  15: ['IN', 'De-emphasis', { label: 'Tone', sub: 'bass, treble' }, { label: 'Width', sub: 'spatial, shuffler' }, { label: 'Balance', sub: 'and rotate' }, 'Level', 'OUT'], 130: ['IN', 'Tone', 'Width', 'Balance', 'Level', { label: 'PONS', sub: 'dither' }, 'OUT'],
  50: ['IN', { label: '2 bands', sub: 'for each channel' }, 'Balance', 'Level', 'OUT'], 112: ['IN', { label: '4 bands' }, 'Level', 'OUT'], 19: ['IN', { label: 'Panorama', sub: 'crosstalk removed' }, 'OUT'], 105: ['IN', 'Delay', 'Compressor', 'Expander', 'OUT'],
  107: ['IN', 'Delay', 'Crossover', { label: '2 compressors', sub: 'low and treble' }, 'Mix', 'Gate', 'OUT'], 106: ['IN', 'Delay', 'Crossover', { label: '2 compressors' }, { label: 'Distortion', sub: 'on the treble' }, 'Expander', 'Mix', 'Gate', 'OUT'],
  137: ['IN', { label: '6 early echoes' }, 'Reverb', { label: 'Width', sub: 'dry, early, reverb' }, 'OUT'], 4: ['IN', 'OUT'], 120: [{ label: 'Pink noise' }, 'Level', 'OUT'], 141: [{ label: 'Generator', sub: 'frequency, waveform' }, 'Level', 'OUT'],
  44: ['IN', 'Low cut', { label: 'Front and rear', sub: 'delays, levels' }, 'High cut', 'OUT'], 134: ['IN', { label: '11 resonators' }, 'Distortion', 'Mix', 'OUT'], 17: ['IN', 'Delay', { label: 'Feedback', sub: 'with filter' }, 'Level', 'OUT'],
};
const chainOf = (id) => CHAINS[id] || ['IN', { label: 'Record', sub: 'by key or level' }, { label: 'Sample', sub: 'trim, repeats' }, ...(id === 34 ? [{ label: 'Forward', sub: 'and reverse' }, 'Pan'] : id === 38 || id >= 40 ? [{ label: 'Speed', sub: id === 38 ? 'for each voice' : 'and direction' }] : []), 'OUT'];
const BANKS = [[0, 'Registers'], [1, 'Cartridge registers'], [2, 'Factory programs']], FIRST = [FIRST_REG, FIRST_CART, 1];
const programOf = (at) => {
  const params = paramsOf(at), other = at === 'B', send = (d, ctx) => M.setupMessage(M.tidy(d), at, chOf(ctx));
  return {
    key: other ? 'programB' : 'program', page: other ? 'Program B' : 'Program', icon: '◆', label: other ? 'Program of machine B' : 'Program', size: SIZE, cols: 5,
    init: () => M.start(103, 'INIT'), request: (ctx) => M.askLive(at, chOf(ctx)), match: (raw) => { const m = parse(raw); return m?.kind === 'live' && !!m.ok && m.at === at; }, decode: (raw) => parse(raw).data,
    receive: (raw, d) => {
      const m = parse(raw); if (m?.kind === 'live' && m.ok && m.at === at && ALGOS[M.word(m.data, 0)]) return m.data;
      if (m?.kind !== 'value' || !m.ok || !d || !M.algo(d)) return null;
      const o = Uint8Array.from(d), n = m.param;
      if (m.sub === live(at, 3) && M.algo(o).settings[n]) M.setWord(o, M.settingAt({ n }), m.value); else if (m.sub === live(at, 5) && n < 30) M.setWord(o, M.patchAt(o, n % 10, Math.floor(n / 10)), m.value); else if (m.sub === live(at, 11) && n < M.NAME) o[2 + n] = m.value & 127; else return null;
      return o;
    },
    params, sendParam, sections: [{ key: 'effect', label: 'Program' }, { key: 'patches', label: 'Patches' }],
    groupInfo: { 'Patch 1': { note: 'A patch lets a MIDI controller or a note move a setting. Patches 1 to 4 can also start an event with a note.' }, 'Not shown on the LARC': { note: 'The unit has these settings, but its remote control does not show them.' }, Delays: { note: 'Times are for 48 kHz.' } },
    note: other ? 'Machine B plays only when the configuration is split or cascade (Settings).' : 'The program of machine A. Each change is heard at once. Store it in a register to keep it.',
    nameField: { length: M.NAME, get: M.nameOf, set: (d, t) => { M.setName(d, t); return d; }, chars: M.NAME_CHARS, upper: true, help: 'Capital letters, digits, spaces and & * . # % + - $ =', send: (d, ctx) => range(M.NAME).map((i) => M.valueMessage(live(at, 11), i, d[2 + i], chOf(ctx))) },
    name: M.nameOf, category: () => 'none', patchKinds: ['effect'],
    sendAll: { label: 'Send', title: 'Send the whole program to the unit. Nothing is stored', memory: false, build: (d, ctx) => [send(d, ctx)] },
    generator: fxGenerator({ params, alg: 'algorithm', label: 'Effect', send: 'all' }), actions: other ? [putBack] : [putBack, findChannel],
    galleries: [{ key: 'algorithms', page: 'Algorithms', after: 'effect', icon: '▦', param: 'algorithm', note: 'What each algorithm is made of. Choose one to start with it.', label: (v) => `${algoName(v)}: ${ALGOS[v].what}`, draw: ({ value }) => blockChain(chainOf(value)) }],
    slots: {
      label: 'Registers and programs', banks: BANKS, count: (b) => (b === 2 ? M.PRESETS.length : REGS), slotLabel: (_b, i) => place(i), names: (b) => (b === 2 ? M.PRESETS.map(([id, n]) => (n ? `${nice(n)}${ALGOS[id] ? '' : ' (needs its cartridge)'}` : '(empty)')) : null),
      writable: (b) => b < 2, name: M.nameOf, note: (b) => (b === 2 ? 'Edit reads the program from the unit and plays it. Programs 18.1 to 21.0 need the Classic cartridge.' : b ? 'The registers of the cartridge. Edit plays one, Store writes the program here.' : 'Edit reads the register and plays it. Store writes the program here.'),
      fetch: async (api, b, i) => {
        if (b === 1) await cartridge(api);
        const d = await askSetup(api, FIRST[b] + i);
        if (!filled(d)) throw new Error(`${setupLabel(FIRST[b] + i)} is empty.`);
        if (!ALGOS[M.word(d, 0)]) throw new Error(`${setupLabel(FIRST[b] + i)} needs an algorithm that is only in its cartridge.`);
        api.send([send(d, api.ctx)]); return d;
      },
      scanBank: async (api, b, onName) => { if (b === 2) M.PRESETS.forEach(([, n], i) => onName(i, n ? nice(n) : '(empty)')); else { if (b) await cartridge(api); for (const i of range(REGS)) { const d = await askSetup(api, FIRST[b] + i); onName(i, filled(d) ? M.nameOf(d) : '(empty)'); } } },
      store: (b, i, ctx, d) => [M.setupMessage(M.tidy(d), FIRST[b] + i, chOf(ctx))], storeQuestion: (b, i, _ctx, d) => `Store "${M.nameOf(d)}" in ${setupLabel(FIRST[b] + i).toLowerCase()}? It replaces what is there. Put back writes that again.`,
      stored: async (api, b, i, d) => same(await askSetup(api, FIRST[b] + i).catch(() => null), M.tidy(d)),
    },
    toSyx: (d, ctx) => send(d, ctx), fromSyx: (msgs) => { for (const raw of msgs) { const m = parse(raw); if (m?.ok && m.data && ALGOS[M.word(m.data, 0)]) return m.data; } return null; },
    toCommon, fromCommon,
  };
};
const program = programOf('A'), programB = programOf('B');

const NONE = 0xfff, SETUPS = [[NONE, 'Nothing'], ...M.PRESETS.map(([, n], i) => [i + 1, setupLabel(i + 1), n]).filter((x) => x[2]).map(([v, t]) => [v, t]), ...range(100).map((i) => [FIRST_REG + i, setupLabel(FIRST_REG + i)])];
const mapData = (map) => { const d = new Uint8Array(256); map.forEach((v, i) => M.setWord(d, 2 * i, v >= 1024 ? NONE : v)); return d; }, mapOf = (d) => range(128).map((i) => M.word(d, 2 * i));
const mapObject = (at) => ({
  key: `map${at}`, navGroup: 'unit', mainlib: false, page: at === 'B' ? 'Program map B' : 'Program map', icon: '☰', label: `Program map of machine ${at}`, size: 256, cols: 4, init: () => mapData(range(128).map((i) => (i < 50 ? FIRST_REG + i : NONE))),
  request: (ctx) => M.askMap(at, chOf(ctx)), match: (raw) => { const m = parse(raw); return m?.kind === 'map' && !!m.ok && m.at === at; }, decode: (raw) => mapData(parse(raw).map),
  receive: (raw, d) => { const m = parse(raw); if (m?.kind === 'map' && m.ok && m.at === at) return mapData(m.map); if (m?.kind === 'value' && m.ok && d && m.sub === live(at, 9) && m.param < 128) { const o = Uint8Array.from(d); M.setWord(o, 2 * m.param, m.value & 0xfff); return o; } return null; },
  params: range(128).map((i) => ({ key: `pc${i}`, group: `Program changes ${16 * (i >> 4) + 1} to ${16 * (i >> 4) + 16}`, label: `Program ${i + 1}`, offset: 2 * i, size: 2, get: (d) => M.word(d, 2 * i), set: (d, v) => M.setWord(d, 2 * i, v), options: SETUPS, control: 'list', lex: [live(at, 9), i], dynamic: (d) => { const v = M.word(d, 2 * i); return SETUPS.some(([n]) => n === v) ? { options: SETUPS } : { options: [...SETUPS, [v, `Program ${v}`]] }; } })),
  sendParam: (p, v, _d, ctx) => M.valueMessage(p.lex[0], p.lex[1], v === NONE ? 0xffff : v, chOf(ctx)),
  note: `What each program change loads into machine ${at}. The unit uses it when "Program changes" is "Program map" (Settings).`,
  sendAll: { label: 'Send', title: 'Write the whole program map to the unit', memory: true, build: (d, ctx) => [M.mapMessage(mapOf(d), at, chOf(ctx))] },
  toSyx: (d, ctx) => M.mapMessage(mapOf(d), at, chOf(ctx)), fromSyx: (msgs) => { for (const raw of msgs) { const m = parse(raw); if (m?.ok && m.kind === 'map' && m.at === at) return mapData(m.map); } return null; },
});

/** The 11 words of the unit, then what it takes for each machine but never sends: MIDI channel, mode, power-up program (4 bytes each). */
const UNKNOWN = 255, wordsData = (words, old = null) => { const d = old ? Uint8Array.from(old) : new Uint8Array(30).fill(UNKNOWN); if (!old) d.fill(0, 0, 22); words.forEach((v, i) => M.setWord(d, 2 * i, v)); return d; }, wordsOf = (d) => range(M.GLOBALS).map((i) => M.word(d, 2 * i));
const word = (i, label, list, help = '', more = {}) => ({ key: `w${i}`, group: 'Unit', label, offset: 2 * i, size: 2, get: (d) => M.word(d, 2 * i), set: (d, v) => M.setWord(d, 2 * i, v), options: list.map((t, v) => [v, t]), lex: [2, i], help, ...more });
const machine = (at) => {
  const o = at === 'B' ? 26 : 22, sub = live(at, 7), group = `Machine ${at} (the unit does not send these)`, unknown = [UNKNOWN, 'Not known'], p = (key, label, offset, list, n, help) => ({ key: key + at, group, label, offset, options: [unknown, ...list], lex: [sub, n], help });
  return [
    p('ch', 'MIDI channel', o, range(17).map((v) => [v, v === 16 ? 'Omni' : `Channel ${v + 1}`]), 3, 'For program changes, notes and controllers'),
    p('mode', 'Program changes', o + 1, [[0, 'Ignored'], [1, 'Fixed'], [2, 'Program map']], 4, 'Fixed: 1 to 50 load the registers, 51 to 100 the cartridge, 101 to 128 the first 28 programs'),
    { ...p('def', 'Program after power on', o + 2, [], 5, 'Off: the last one comes back'), size: 2, get: (d) => M.word(d, o + 2), set: (d, v) => M.setWord(d, o + 2, v), options: [[0xffff, 'Not known'], [0, 'Off'], ...SETUPS.slice(1)], control: 'list' },
  ];
};
const settings = {
  key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: 30, cols: 4, init: () => wordsData([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  request: (ctx) => M.askGlobals(chOf(ctx)), match: (raw) => { const m = parse(raw); return m?.kind === 'globals' && !!m.ok; }, decode: (raw) => wordsData(parse(raw).words),
  receive: (raw, d) => { const m = parse(raw); if (m?.kind === 'globals' && m.ok) return wordsData(m.words, d); if (m?.kind === 'value' && m.ok && m.sub === 2 && d && m.param < M.GLOBALS) { const o = Uint8Array.from(d); M.setWord(o, 2 * m.param, m.value); return o; } return null; },
  params: [
    word(0, 'Configuration', ['Single', 'Mono split', 'Stereo split', 'Cascade'], 'Split and Cascade give two machines, A and B. The sound stops for a moment'),
    word(1, 'Sample rate', ['44.1 kHz', '48 kHz'], 'The sound stops for a moment'), word(2, 'Clock source', ['Internal', 'External'], 'External: from the digital input'), word(3, 'Input', ['Analogue', 'Digital']), word(4, 'Audio mute', ['Off', 'On']),
    word(5, 'Register protection', ['Off', 'Registers', 'Cartridge', 'Registers and cartridge'], 'Off is needed for storing'), word(10, 'Dumps go to', ['Where they come from', 'Machine A', 'Machine B', ...range(5).map((i) => `Registers, bank ${i + 1}`), ...range(5).map((i) => `Cartridge, bank ${i + 1}`)], 'Leave it on "Where they come from": then Store writes the register that you choose'),
    word(9, 'Changes on the unit', ['Are not sent', 'Are sent'], 'Are sent: the editor follows the LARC. Switch it off before you read or send many registers'),
    word(8, 'SysEx channel', range(16).map((i) => `Channel ${i + 1}`), 'Change it on the unit: page 5 of CONTROL mode', { readOnly: true }), word(6, 'Cartridge', ['None', 'Not formatted', 'Formatted', 'Write protected'], '', { readOnly: true }), word(7, 'External clock', ['None', 'Not locked', 'Locked'], '', { readOnly: true }),
    ...machine('A'), ...machine('B'),
  ],
  sendParam: (p, v, _d, ctx) => (p.lex && !p.readOnly && v !== UNKNOWN && v !== 0xffff ? M.valueMessage(p.lex[0], p.lex[1], v, chOf(ctx)) : null),
  note: 'Each change is stored in the unit at once.',
  sendAll: { label: 'Send', title: 'Write the settings of the unit', memory: true, build: (d, ctx) => [M.globalsMessage(wordsOf(d).map((v, i) => (i === 8 ? chOf(ctx) : v)), chOf(ctx))] },
  toSyx: (d, ctx) => M.globalsMessage(wordsOf(d), chOf(ctx)), fromSyx: (msgs) => { for (const raw of msgs) { const m = parse(raw); if (m?.ok && m.kind === 'globals') return wordsData(m.words); } return null; },
};
const def = {
  coverage: 'Edits the programs of machines A and B live: all settings of 29 algorithms, the ten MIDI patches and the name. Reads and writes the 50 registers and the 50 of a cartridge, the program maps and the settings of the unit. Reads the factory programs. Checked with its own software (V4.10) in an emulator, not on hardware.',
  unitSetup: [
    { name: 'SysEx channel (CHL)', value: 'The channel chosen here', where: 'CTRL, page 5', need: 'everything this editor reads and sends.', required: true, more: '"Find the channel" on the Program page tries all 16. The MIDI channel for notes is another setting.' },
    { name: 'RCV', value: 'ORIGINAL SRC', where: 'CTRL, page 6', need: 'storing in the register that you choose.', required: true, more: 'The Settings page shows it as "Dumps go to" and can change it.' },
    { name: 'PRO', value: 'OFF', where: 'CTRL, page 2', need: 'storing in a register that is in use.', required: true, more: 'With protection on, the unit ignores the store. The editor reads the register back and tells you.' },
  ],
  midiNotes: [
    'SysEx F0 06 01 <class and channel> ... F7. Class 0: a program that plays, or the settings; 1: a stored program; 2: one value; 3: an event; 4: a request; 7: a program map.',
    'A program is 144 bytes, each as two nibbles, the high one first, then 0B 09 06 0D 0B 06 09 0D and a 7-bit sum from the index on.',
    'A request gives the number of the program with the low nibble first; all other messages give it with the high nibble first. The manual says otherwise.',
    'Numbers: 1-923 factory programs, 924-973 the registers, 974-1023 the cartridge.',
    'The unit answers a request for machine B only with a split or Cascade configuration.',
    'Never send events of class 3 to table 2: they clear, copy and format memory without a question.',
  ],
  sysex: { manufacturer: [0x06], model: 0x01 }, keyboard: false, identity: false, minGap: 20, gapAfter,
  requests: [{ label: 'Program of machine A', bytes: (ctx) => M.askLive('A', chOf(ctx)), timeout: 2500 }, { label: 'Settings', bytes: (ctx) => M.askGlobals(chOf(ctx)), timeout: 2500 }, { label: 'Program map', bytes: (ctx) => M.askMap('A', chOf(ctx)), timeout: 2500 }, ...range(REGS).map((r) => ({ label: `Register ${place(r)}`, bytes: (ctx) => M.askSetup(FIRST_REG + r, chOf(ctx)), timeout: 2500 }))],
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry),
  isOwn: (raw) => !!parse(raw), isRequest: (raw) => parse(raw)?.kind === 'request', recognise: (raw) => { const m = parse(raw); return !!m && m.kind !== 'other'; },
  describe, libraryItems, simulate, neverSend, skipOnSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend, objects: [program, programB, mapObject('A'), mapObject('B'), settings],
};
export default def;
export const _test = { unit, simulate, describe, libraryItems, gapAfter, beforeWrite, afterSend, putBack, findChannel, toCommon, fromCommon, dumpSpec, wordsData, mapData };
