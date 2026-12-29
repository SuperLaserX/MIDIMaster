// DigiTech GSP-5 (guitar effects processor, 1990; HD6303, 32 KB EPROM), from its program v1.02 run in an emulator
// (tools/digitech/gsp5/board.mjs); no unit was connected. docs/devices/digitech-gsp5.md.
//
// A sister of the DSP-128 Plus (digitech-dsp128plus.js): the same message, other sizes, tables and product number (04).
//   F0 00 00 10 <channel - 1> 04 00 F7            request: the unit sends its memory
//   F0 00 00 10 <channel - 1> 04 41 <pairs> F7    memory: 99 programs of 22 bytes, then the settings; bit 7, then bits 6-0
// - The unit stores each byte as it comes, so a message cut after program n writes programs 1 to n. Then it restarts (about a
//   second). It has no message for one program and no edit buffer: its own panel edits the stored program too.
// - A controller moves a page of the program it plays, without a restart, when the page's link has that controller. Edits go that
//   way when they can (live()), else as programs 1 to n.
// - A program with a configuration above 13 makes the unit show errors for ever, also after power on: fit() and neverSend().
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { pairs, unpairs } from './digitech-dsp128plus.js';
import { programList } from '../generic/program-list.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { firmwarePresets, findBytes, withFirmware } from './firmware-presets.js';
import { CONFIGS, TABLES, MIDI, FOOT, SCROLL, STARTS } from './digitech-gsp5-fw.js';

const UNIT = 'GSP-5', FAMILY = 'digitech-gsp5';
export const MODEL = 0x04, PROG = 22, COUNT = 99, SIZE = 2291; // 403Ah-492Ch
/** Places in the memory (its address less 403Ah). */
export const AT = { fsLast: 2178, fsPrograms: 2179, current: 2185, channel: 2186, demo: 2286, foot: 2287, showMoved: 2288, still: 2289, scroll: 2290 };
export const LINKS = 58, HOLD = 56, BYPASS = 57; // link k at AT.channel + k
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
export const programText = (i) => `Program ${i + 1}`;

// ------------------------------------------------------------------ what the pages are
// The unit shows two characters for a page and nothing more. The names are those of the owner's manual (Appendix A, Effects chains).
const NAMES = {
  1: 'Balls', 2: 'Level', 3: 'Band 1 frequency', 4: 'Band 2 frequency', 5: 'Band 1 level', 6: 'Band 2 level', 7: 'Delay level', 8: 'Delay feedback', 9: 'Delay time', 10: 'Delay pan', 11: 'Diffusion', 12: 'Roll-off',
  13: 'Flange level', 14: 'Flange delay', 15: 'Flange feedback', 16: 'Flange pan', 17: 'Speed', 18: 'Depth', 19: 'Chorus level', 20: 'Chorus delay', 21: 'Chorus pan', 22: 'Reverb level', 23: 'Pre-delay', 24: 'Reverb decay',
  25: 'Cut-off frequency', 26: '1 kHz level', 27: '3.3 kHz level', 28: '10 kHz level', 29: 'Amplifier voicing', 30: 'Enhancement volume', 31: 'Enhancement', 32: 'Slapback volume', 33: 'Slapback delay',
  34: 'Tap 1 time', 35: 'Tap 2 time', 36: 'Tap 4 time', 37: 'Feedback delay', 38: 'Tap 1 level', 39: 'Tap 2 level', 40: 'Tap 3 level', 41: 'Tap 4 level', 42: 'Tap 5 level', 43: 'Tap 6 level', 44: 'Tap 7 level', 45: 'Tap 8 level',
  46: 'Early reflection diffusion', 47: 'Early reflection delay', 48: 'Early reflection level', 49: 'Subsequent reverb diffusion', 50: 'Subsequent reverb delay', 51: 'Subsequent reflection level', 52: 'Envelopment', 53: 'Damping', 54: 'Room volume', 55: 'Reflectivity', 58: 'Envelope',
};
const GRAPHIC = 8, ROOM = 7; // the chain with the graphic equalizer; the ultimate reverb: all its pages but the last are the reverb's
const OWN = { [GRAPHIC]: { 5: '100 Hz level', 6: '330 Hz level' }, [ROOM]: { 2: 'Dry signal level' } };
const HELP = {
  10: '-5 right, 5 left.', 16: '-5 right, 5 left.', 21: '-5 right, 5 left.', 46: 'Higher in a large room or with many reflecting surfaces.', 47: 'Set it lower than the subsequent reverb delay.', 48: 'High: the source sounds near. Low: far.', 49: 'High makes short decays smooth. Too high with a long decay sounds metallic.',
  52: 'Width and depth of the stereo picture.', 53: 'Loss of high frequencies: low is a bright room, high a dark one.', 54: 'From a bathroom (.1) to a large station (1.0). Decay time = room volume x reflectivity, in seconds.', 55: 'High: hard surfaces. Low: soft surfaces.',
};
const MOD = { 1: 'Chorus', 6: 'Chorus', 9: 'Chorus', 11: 'Chorus', 2: 'Flange', 12: 'Flange' };
function groupOf(c, link) {
  if (link === 29) return 'Output';
  if (c === ROOM) return 'Ultimate reverb';
  if (link <= 2) return link === 2 && c > 10 && c < 13 ? 'Low-pass filter' : 'Distortion';
  if (link <= 6 || (link >= 26 && link <= 28)) return 'Equalizer';
  if (link === 25) return 'Low-pass filter';
  if (link >= 13 && link <= 21) return MOD[c];
  if (link >= 30 && link <= 33) return link < 32 ? 'Spectral enhancer' : 'Slapback delay';
  if (link >= 34 && link <= 45 || (link === 8 && c > 10) || (link === 9 && c > 10)) return 'Taps';
  if (link >= 22 && link <= 24 || link === 58) return 'Reverb';
  return 'Delay';
}
const LAYOUT = ['Effects chain', 'Distortion', 'Low-pass filter', 'Equalizer', 'Spectral enhancer', 'Chorus', 'Flange', 'Slapback delay', 'Delay', 'Taps', 'Reverb', 'Ultimate reverb', 'Output'];
const TAPS = [34, 38, 35, 39, 9, 40, 36, 41, 42, 43, 44, 45, 37, 8]; // (time and level of each tap together)
const BLOCKS = { 4: { Taps: '8-tap delay' }, 5: { Delay: 'Analog delay' }, [GRAPHIC]: { Equalizer: 'Graphic equalizer' }, 10: { Reverb: 'Gated reverb' }, 11: { Taps: '4-tap delay' }, 12: { Taps: '4-tap delay' }, 13: { Taps: '4-tap delay' } };
const pagesOf = (c) => CONFIGS[c]?.params ?? [];
export const pageOf = (c, link) => pagesOf(c).find((x) => x.link === link) ?? null;
/** The effects of a configuration in the order of its pages. */
export const blocksOf = (c) => [...new Set(pagesOf(c).map((x) => groupOf(c, x.link)))].map((b) => BLOCKS[c]?.[b] ?? b);
const short = (c) => blocksOf(c).filter((b) => b !== 'Output').join(', ') || 'Mute';
export const configName = (d) => (CONFIGS[d[0]] ? `${CONFIGS[d[0]].name.replace(/ +/, ' ')}: ${short(d[0])}` : `Effects chain ${d[0]}`);
export const start = (c) => hex(STARTS[c]);

// ------------------------------------------------------------------ keeping data within what the unit takes
/** A program with every byte in its page's range (the unit shows an error and takes 0 for a byte above it). */
export function fitProgram(d) {
  const x = Uint8Array.from({ length: PROG }, (_, i) => d[i] ?? 0);
  if (x[0] >= CONFIGS.length) return start(0);
  for (const p of pagesOf(x[0])) if (x[p.p] > p.max) x[p.p] = 0;
  return x;
}
/** Why the unit must not get this memory (or the first part of it), or null. */
function wrong(d) {
  const at = (i) => d[i] ?? 0;
  if (upTo(Math.floor((d.length + PROG - 1) / PROG)).some((i) => i < COUNT && at(i * PROG) >= CONFIGS.length)) return `A program here has a configuration that the ${UNIT} does not have. The ${UNIT} would show errors without end, also after power on.`;
  if (upTo(7).some((i) => at(AT.fsPrograms + i) >= COUNT) || at(AT.fsLast) > 6) return `A foot switch program here is above ${COUNT}. The ${UNIT} would hang when it is selected.`;
  if (at(AT.foot) >= FOOT.length) return `The foot switch setting here does not exist. The ${UNIT} would restart or hang when a switch is pressed.`;
  if (at(AT.demo) || at(AT.scroll) >= SCROLL.length) return `This starts the ${UNIT}'s demo text, which waits for a key, or a display setting that does not exist.`;
  return null;
}
export function fit(d) {
  const x = Uint8Array.from({ length: SIZE }, (_, i) => d[i] ?? 0);
  for (const i of upTo(COUNT)) x.set(fitProgram(x.subarray(i * PROG, i * PROG + PROG)), i * PROG);
  for (const i of upTo(7)) if (x[AT.fsPrograms + i] >= COUNT) x[AT.fsPrograms + i] = 0;
  if (x[AT.fsLast] > 6) x[AT.fsLast] = 0;
  if (x[AT.foot] >= FOOT.length) x[AT.foot] = 1;
  if (x[AT.scroll] >= SCROLL.length) x[AT.scroll] = 0;
  if (x[AT.channel] > 17) x[AT.channel] = 17;
  for (let k = 1; k <= LINKS; k++) if (x[AT.channel + k] > 100) x[AT.channel + k] = 0;
  x[AT.demo] = 0;
  setScroll(x, x[AT.scroll]);
  return x;
}
/** The scroll page (E7DEh) keeps its value and the two flags the program uses. */
function setScroll(d, v) { d[AT.scroll] = v; d[AT.still] = v & 1; d[AT.showMoved] = v & 2; }
export const programIn = (dump, n) => Uint8Array.from(dump.subarray(n * PROG, n * PROG + PROG));
/** A memory of our own: the start programs of the configurations in turn; else as after the first power-up. */
export function initMemory(programs = null) {
  const x = new Uint8Array(SIZE);
  for (const i of upTo(COUNT)) x.set(programs ? programs.subarray(i * PROG, i * PROG + PROG) : start(1 + (i % (CONFIGS.length - 1))), i * PROG);
  x.set([24, 9, 45, 83, 72, 65], AT.fsPrograms); x[AT.foot] = 1;
  return x;
}
export const firmware = firmwarePresets({
  id: FAMILY, unit: UNIT, what: 'factory programs', file: "the GSP-5's program EPROM (32 KB)", size: PROG * COUNT,
  find: (b) => { const at = findBytes(b, hex(STARTS.join(''))) - PROG * COUNT; return at < 0 ? null : b.slice(at, at + PROG * COUNT); }, // the start programs follow them
});
const factoryOf = (i) => { const t = firmware.whole(); return t ? fitProgram(t.subarray(i * PROG, i * PROG + PROG)) : null; };

// ------------------------------------------------------------------ messages
export const isOwn = (b) => b?.[0] === 0xf0 && b.length > 7 && b[1] === 0 && b[2] === 0 && b[3] === 0x10 && b[5] === MODEL;
const hdr = (ch) => [0xf0, 0x00, 0x00, 0x10, ch & 15, MODEL];
export const requestAll = (ch = 0) => Uint8Array.from([...hdr(ch), 0x00, 0xf7]);
/** The first data.length bytes of the memory: programs 1 to n, or all of it. */
export const memoryMessage = (data, ch = 0) => Uint8Array.from([...hdr(ch), 0x41, ...pairs(data), 0xf7]);
export const programChange = (n, ch = 0) => Uint8Array.from([0xc0 | (ch & 15), n]);
export function parse(raw) {
  const b = Uint8Array.from(raw ?? []);
  if (!isOwn(b) || b.at(-1) !== 0xf7) return null;
  const ch = b[4], body = b.subarray(7, -1);
  if (b[6] === 0x00) return body.length ? null : { kind: 'request', ch };
  if (b[6] !== 0x41 || !body.length || body.length & 1 || body.length > 2 * SIZE) return null;
  const data = unpairs(body);
  return { kind: 'memory', ch, data, complete: data.length === SIZE, programs: Math.min(COUNT, Math.floor(data.length / PROG)) };
}
const memoryOf = (raw) => { const m = parse(raw); return m?.kind === 'memory' && m.complete ? fit(m.data) : null; };

// ------------------------------------------------------------------ what this session knows of the unit
export const edit = { target: 0 }; // the program that edits go into
const states = new WeakMap(); // by the open device's objects: { memory: as read and written since, plays: the program the unit plays }
export const stateOf = (ctx) => { const key = ctx?.data ?? ctx?.objectData ?? states; if (!states.has(key)) states.set(key, { memory: null, plays: null }); return states.get(key); };
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
/** A controller (100: channel pressure) as the unit works it off (E42Bh): the pages of the program it plays that have it. */
function moved(memory, n, cc, x) {
  const at = n * PROG;
  for (const p of pagesOf(memory[at])) if (memory[AT.channel + p.link] === cc) memory[at + p.p] = (x * 2 * (p.max + 1)) >> 8;
}
/** What went out to the unit, whatever sent it: the memory and the program played as they are after it. */
export function track(b, ctx) {
  const s = stateOf(ctx), kind = b[0] & 0xf0;
  if (kind === 0xc0 && b[1] < COUNT) { s.plays = b[1]; if (s.memory) s.memory[AT.current] = b[1]; }
  if (!s.memory) return;
  if (kind === 0xb0 && b[1] && s.plays !== null) moved(s.memory, s.plays, b[1], b[2]);
  if (kind === 0xd0 && s.plays !== null) moved(s.memory, s.plays, 100, b[1]);
  const m = parse(b);
  if (m?.kind === 'memory') { s.memory.set(m.data); if (m.complete) s.plays = m.data[AT.current]; }
}
function opened(g) { g.offs.push(g.transport.on('traffic', (e) => { if (e.dir === 'out') track(e.data, g); })); }

/** The controller that moves this page alone in configuration c, or 0: none (100: channel pressure). */
export function controllerOf(memory, c, link) {
  const n = memory[AT.channel + link], others = [HOLD, BYPASS, ...pagesOf(c).map((x) => x.link).filter((k) => k !== link)];
  return n >= 1 && n <= 100 && !others.some((k) => memory[AT.channel + k] === n) ? n : 0;
}
/** The controller value that gives a page the value v (it takes value x 2 x (highest + 1) / 256), or -1: none does. */
export function controllerValue(v, max) { const x = Math.ceil((v * 128) / (max + 1)); return x < 128 && (2 * x * (max + 1)) >> 8 === v ? x : -1; }

/** Programs 1 to n: those before n as read, then the bytes d. Null when the memory was not read. */
function upToProgram(d, n, ctx) {
  const m = stateOf(ctx).memory;
  if (!m) return null;
  const x = Uint8Array.from(m.subarray(0, (n + 1) * PROG));
  x.set(fitProgram(d), n * PROG);
  return x;
}
/** Program n with the bytes d into the unit's memory. */
const write = (d, n, ctx) => { const x = upToProgram(d, n, ctx); return x && memoryMessage(x, chOf(ctx)); };
/** Program n written and played. The program change goes first: after its restart the unit plays the program it had before. */
export function writeAndPlay(d, n, ctx) { const m = write(d, n, ctx); return m && [programChange(n, chOf(ctx)), m]; }
/** An edit: a controller when one moves just that page, else the program. */
function live(d, ctx) {
  const s = stateOf(ctx), n = edit.target;
  if (!s.memory) return null;
  const was = programIn(s.memory, n), now = fitProgram(d), changed = upTo(PROG).filter((i) => was[i] !== now[i]);
  if (!changed.length && s.plays === n) return null;
  const page = changed.length === 1 && changed[0] > 0 ? pagesOf(now[0]).find((x) => x.p === changed[0]) : null;
  const cc = page ? controllerOf(s.memory, now[0], page.link) : 0, x = cc ? controllerValue(now[page.p], page.max) : -1;
  if (x < 0) return writeAndPlay(now, n, ctx);
  const move = Uint8Array.from(cc === 100 ? [0xd0 | chOf(ctx), x] : [0xb0 | chOf(ctx), cc, x]);
  return s.plays === n ? [move] : [programChange(n, chOf(ctx)), move];
}
/** Pauses, on top of the time on the cable. A memory message: the restart (1.0 s). A program change: the load (0.1 s) loses bytes
 *  of a long message that follows, when the program has a chorus or flange, and the unit then stores wrong programs. */
export function gapAfter(b) {
  if (parse(b)?.kind === 'memory') return 1400;
  return (b[0] & 0xf0) === 0xc0 ? 300 : (b[0] & 0xf0) === 0xb0 || (b[0] & 0xf0) === 0xd0 ? 10 : 0;
}
async function readMemory(api) {
  const ctx = api.ctx ?? api.g.ctx, s = stateOf(ctx);
  const reply = await api.g.client.request(requestAll(chOf(ctx)), { match: (_m, r) => !!memoryOf(r), timeout: 8000 });
  s.memory = memoryOf(reply.raw ?? reply); s.plays = s.memory[AT.current];
  return Uint8Array.from(s.memory);
}
const received = (raw, ctx) => { const m = memoryOf(raw); if (m && ctx) { const s = stateOf(ctx); s.memory = Uint8Array.from(m); s.plays = m[AT.current]; } return m; };

// ------------------------------------------------------------------ the program page
const found = new Map(); // one control per effect and link; the configuration says which are there
for (const c of CONFIGS) for (const p of c.params) { const group = groupOf(c.v, p.link), key = `${group.split(' ')[0].toLowerCase()}${p.link}`; if (!found.has(key)) found.set(key, { key, group, link: p.link, label: p.label, pages: [] }); found.get(key).pages[c.v] = p; }
const nameOf = (group, link, c) => OWN[c]?.[link] ?? (group === 'Taps' && link === 9 ? 'Tap 3 time' : group === 'Taps' && link === 8 ? 'Feedback' : NAMES[link]);
const optionsOf = (p) => TABLES[p.t].slice(0, p.max + 1).map((t, v) => [v, t]);
export const params = [
  { key: 'config', label: 'Effects chain', group: 'Effects chain', offset: 0, options: CONFIGS.map((c) => [c.v, configName([c.v])]), relayout: true, get: (d) => d[0], set: (d, v) => { if (v !== d[0]) d.set(start(v)); },
    help: 'The first page of a program (EC). A new chain starts with the values that the unit has for it after its first power-up' },
  ...[...found.values()].sort((a, b) => (a.group === 'Taps' && b.group === 'Taps' ? TAPS.indexOf(a.link) - TAPS.indexOf(b.link) : LAYOUT.indexOf(a.group) - LAYOUT.indexOf(b.group))).map(({ key, group, link, label, pages }) => {
    const one = pages.find(Boolean), now = (d) => pages[d[0]], labelOf = (p, c) => `${p.label} ${nameOf(group, link, c)}`;
    return {
      key, group, label: labelOf({ label }), options: optionsOf(one),
      get: (d) => { const p = now(d); return p ? Math.min(d[p.p], p.max) : 0; }, set: (d, v) => { const p = now(d); if (p) d[p.p] = v; },
      help: `${HELP[link] ? `${HELP[link]} ` : ''}MIDI link ${MIDI.links[link - 1].name}`,
      dynamic: (d) => { const p = now(d); return p ? { label: labelOf(p, d[0]), options: optionsOf(p) } : { hidden: true }; },
    };
  }),
];
const named = (n, ctx) => { const m = stateOf(ctx).memory; return m ? configName(programIn(m, n)) : ctx?.names?.program?.get(`0:${n}`) ?? null; };
const replaceQuestion = (verb, n, d, ctx) => `${verb} this program (${configName(d)}) into program ${n + 1}? This replaces ${named(n, ctx) ?? 'the program there'}.`;
const NEED = `Press Get first. The ${UNIT} takes programs only together with all programs before them.`;
const needMemory = (ctx) => { if (!stateOf(ctx).memory) throw new Error(NEED); };

// ------------------------------------------------------------------ the translator
const seconds = (t) => Number((t.match(/[\d.]+$/) ?? ['0'])[0]);
const shown = (d, link) => { const p = pageOf(d[0], link); return p ? TABLES[p.t][Math.min(d[p.p], p.max)] : null; };
const part = (d, link) => { const p = pageOf(d[0], link); return p ? Math.min(d[p.p], p.max) / p.max : undefined; };
function toCommon(data) {
  const d = fitProgram(data), name = configName(d), effects = {}, put = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)), has = pagesOf(d[0]).map((x) => groupOf(d[0], x.link));
  if (has.includes('Ultimate reverb')) effects.reverb = put({ type: 'ROOM', time: part(d, 55), level: part(d, 2) });
  if (has.includes('Reverb')) effects.reverb = put({ type: d[0] === 10 ? 'GATED' : 'REVERB', time: part(d, 24), seconds: d[0] === 10 ? undefined : seconds(shown(d, 24)), level: part(d, 22), ...(pageOf(d[0], 23) ? { preDelayMs: d[pageOf(d[0], 23).p] } : {}) });
  if (pageOf(d[0], 9)) { const ms = Math.round(seconds(shown(d, 9)) * 1000); effects.delay = put({ type: has.includes('Taps') ? 'MULTI TAP' : 'DELAY', ms, time: ms / 1800, feedback: pageOf(d[0], 8) ? Math.min(d[pageOf(d[0], 8).p], 10) / 10 : 0, level: part(d, 7) ?? part(d, 38) }); }
  if (MOD[d[0]]) effects.modulation = put({ type: MOD[d[0]] === 'Chorus' ? 'CHORUS' : 'FLANGER', rate: part(d, 17), depth: part(d, 18), feedback: part(d, 15), level: part(d, 19) ?? part(d, 13) });
  if (pageOf(d[0], 1) && d[pageOf(d[0], 2).p]) effects.distortion = { type: 'DISTORTION', level: part(d, 2) };
  return { model: 1, kind: 'effect', name, effects, extra: { family: FAMILY, configuration: name, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === PROG) { r.mapped.push('Program (exact)'); return { data: fitProgram(x.data), report: tidy(r) }; }
  const fx = c?.effects ?? {}, on = (e) => !!e && (e.level ?? 1) > 0, mod = [fx.chorus, fx.modulation, fx.flanger].find(on), flange = !!mod && /flang/i.test(mod.type ?? (mod === fx.flanger ? 'flanger' : ''));
  const reverb = on(fx.reverb), echo = on(fx.delay), type = String(fx.reverb?.type ?? '');
  const alg = reverb ? (mod || echo ? 6 : /gate|non ?lin/i.test(type) ? 10 : 3) : mod ? (flange ? 2 : 1) : echo ? 5 : on(fx.distortion) ? 5 : null;
  if (alg === null) { r.dropped.push('No reverb, delay, chorus, flanger or distortion in the source: the program keeps its effect'); return { data: fitProgram(base?.length === PROG ? base : start(1)), report: tidy(r) }; }
  const d = start(alg), page = (link) => pageOf(alg, link);
  const put = (link, f, what) => { const p = page(link); if (!p || !Number.isFinite(f)) return; d[p.p] = Math.round(Math.max(0, Math.min(1, f)) * p.max); if (what) r.approximated.push(what); };
  const near = (link, secs, what) => { const p = page(link); if (!p || !Number.isFinite(secs)) return; let best = 0; for (let v = 0; v <= p.max; v++) if (Math.abs(seconds(TABLES[p.t][v]) - secs) < Math.abs(seconds(TABLES[p.t][best]) - secs)) best = v; d[p.p] = best; r.approximated.push(what); };
  r.approximated.push(`Effects chain ${configName(d)}`);
  if (!on(fx.distortion)) put(2, 0); else put(2, fx.distortion.level ?? 0.6, 'Distortion level');
  if (reverb) {
    if (Number.isFinite(fx.reverb.seconds) && alg !== 10) near(24, fx.reverb.seconds, 'Reverb time'); else put(24, fx.reverb.time ?? 0.4, 'Reverb time');
    put(22, fx.reverb.level ?? 0.6, 'Reverb level'); put(23, (fx.reverb.preDelayMs ?? 0) / 80, 'Pre-delay');
  }
  if (echo) { near(9, fx.delay.ms !== undefined ? fx.delay.ms / 1000 : (fx.delay.time ?? 0.25) * 1.8, 'Delay time'); put(8, Math.min(0.99, fx.delay.feedback ?? 0.2) * (10 / 11), 'Delay feedback'); put(7, fx.delay.level ?? 0.6, 'Delay level'); } else put(7, 0);
  if (mod) { const l = flange ? 13 : 19; put(17, mod.rate ?? 0.2, 'Modulation speed'); put(18, mod.depth ?? 0.4, 'Modulation depth'); put(l, mod.level ?? 0.6, 'Modulation level'); if (flange) put(15, mod.feedback ?? 0, 'Modulation feedback'); if (reverb && flange) r.dropped.push('Flanger: this chain has a chorus'); } else { put(19, 0); }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'chorus', 'modulation', 'flanger', 'distortion'].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: fitProgram(d), report: tidy(r) };
}

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROG, cols: 4, init: () => start(1), name: configName, category: () => 'none', patchKinds: ['effect'],
  params, sections: [{ key: 'pages', label: 'Settings' }], layout: LAYOUT.map((group) => ({ group })),
  fetch: async (api) => programIn(await readMemory(api), edit.target),
  receive: (raw, _d, ctx) => { const m = received(raw, ctx); return m ? programIn(m, edit.target) : null; },
  sendParam: (_p, _v, d, ctx) => live(d, ctx),
  target: {
    label: 'Program', title: 'The program that edits go into', options: (ctx) => upTo(COUNT).map((i) => { const n = named(i, ctx); return [i, n ? `${i + 1} ${n}` : String(i + 1)]; }),
    value: () => edit.target, set: (v) => { edit.target = Number(v); },
  },
  warning: (ctx) => (ctx && !stateOf(ctx).memory ? 'Press Get first: until then, changes stay in the editor.' : null),
  note: `Edits change the stored program, as on the unit's own panel. Most edits write all programs up to this one, and the ${UNIT} restarts for a second. Pages with a MIDI controller change at once (page Settings, Give every page a controller). If you select a program on the unit, press Get.`,
  sendAll: { label: 'Write', title: 'Write into the selected program and play it', memory: true, build: (d, ctx) => writeAndPlay(d, edit.target, ctx) ?? [], question: (d, ctx) => (stateOf(ctx).memory ? replaceQuestion('Write', edit.target, d, ctx) : NEED) },
  generator: fxGenerator({
    params, layout: LAYOUT.map((group) => ({ group })), alg: 'config',
    note: `The ${UNIT} plays a program only from its memory. Play writes the result into the program selected on the Program page. The editor keeps that program first and asks at the end whether to put it back.`,
    playInto: {
      slot: () => edit.target, bank: 0, label: (n) => `program ${n + 1}`, held: named,
      read: async (api, n) => programIn(await readMemory(api), n),
      write: (d, n, ctx) => writeAndPlay(d, n, ctx) ?? [],
      syx: (d, n, ctx) => [memoryMessage(upToProgram(d, n, ctx) ?? fitProgram(d), chOf(ctx))],
    },
  }),
  galleries: [{ key: 'configurations', page: 'Effects chains', icon: '▦', param: 'config', after: 'pages', note: 'The effects of each chain, in the order of its pages.', label: (v) => CONFIGS[v].name.replace(/ +/, ' '), draw: ({ value }) => blockChain(blocksOf(value)) }],
  slots: {
    label: 'Programs', banks: [[0, 'Programs 1-99'], [1, 'Factory 1-99']], count: () => COUNT, slotLabel: (_b, i) => String(i + 1), name: configName,
    names: (b) => (b && firmware.whole() ? upTo(COUNT).map((i) => configName(factoryOf(i))) : null),
    writable: (b, ctx) => b === 0 && (!ctx || !!stateOf(ctx).memory),
    cannotRead: (b) => (b && !firmware.own ? `The ${UNIT} sends only the programs it holds now. Click Load from firmware to open the factory programs.` : null),
    note: (b) => (b ? 'The programs of the first power-up. On the unit: press BYPASS, then value down, to put one back.' : 'Store writes all programs up to the one you choose, those before it as read. The names are the configurations: a program has no name.'),
    recall: (b, i, ctx) => { if (b) return []; edit.target = i; return [programChange(i, chOf(ctx))]; },
    fetch: async (api, b, i) => {
      if (b) { const d = factoryOf(i); if (!d) throw new Error('Click Load from firmware first.'); return d; }
      const s = stateOf(api.ctx), m = s.memory ?? await readMemory(api); edit.target = i; return programIn(m, i);
    },
    scanBank: async (api, b, onName) => { const m = b ? null : await readMemory(api); for (const i of upTo(COUNT)) { const d = b ? factoryOf(i) : programIn(m, i); if (d) onName(i, configName(d)); } },
    store: (_b, i, ctx, d) => { needMemory(ctx); return [write(d, i, ctx)]; },
    storeQuestion: (_b, i, ctx, d) => replaceQuestion('Store', i, d, ctx),
  },
  toSyx: (d, ctx) => memoryMessage(upToProgram(d, edit.target, ctx) ?? fitProgram(d), chOf(ctx)),
  fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.kind === 'memory' && m.programs) { const n = m.complete ? edit.target : m.programs - 1; return fitProgram(m.data.subarray(n * PROG, n * PROG + PROG)); } } return null; },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ the settings page: the whole memory
const LINK_NOTE = { [HOLD]: 'Above 64 sets the delay feedback to HOLD, else back', [BYPASS]: 'Above 64: effect. 64 or less: bypass' };
const used = [...new Set(CONFIGS.flatMap((c) => c.params.map((p) => p.link)))].sort((a, b) => a - b);
const linkLabel = (k) => { const n = k === HOLD ? 'Repeat hold' : k === BYPASS ? 'Bypass' : NAMES[k]; return n ? `${MIDI.links[k - 1].name} ${n}` : MIDI.links[k - 1].name; };
const picker = { object: 'program', count: COUNT, label: (v) => String(v + 1) };
export const settings = [
  { key: 'channel', label: 'MIDI channel', group: 'MIDI', section: 'main', offset: AT.channel, options: MIDI.channel.map((t, v) => [v, v < 16 ? String(v + 1) : v === 16 ? 'All (CH o)' : 'None (CH n)']), help: 'None: the unit ignores MIDI. Only its own MIDI page changes that. After a change, select the same channel in the top bar' },
  { key: 'current', label: 'Program after the restart', group: 'MIDI', section: 'main', offset: AT.current, ...programList(picker) },
  { key: 'scroll', label: 'Display', group: 'Display', section: 'main', get: (d) => d[AT.scroll], set: setScroll, options: SCROLL.map((t, v) => [v, `${t}: ${v & 1 ? 'no scroll' : 'scroll'}${v & 2 ? ', show each controller move' : ''}`]), help: 'Scroll moves the text when you change pages' },
  { key: 'foot', label: 'Foot switch', group: 'Foot switch', section: 'main', offset: AT.foot, options: [[0, `${FOOT[0]}: programs 1-5, bypass`], [1, `${FOOT[1]}: programs 1-3, up, down, bypass`], [2, `${FOOT[2]}: up, down, bypass, infinite repeat, 2 programs`]], help: 'What the switches of the foot controller do' },
  ...upTo(6).map((i) => ({ key: `fs${i + 1}`, label: `Foot program ${i + 1}`, group: 'Foot switch', section: 'main', offset: AT.fsPrograms + i, ...programList(picker) })),
  ...upTo(LINKS).map((i) => i + 1).map((k) => ({
    key: `link${k}`, label: linkLabel(k), group: k === HOLD || k === BYPASS ? 'Switches' : 'Pages', section: 'links', offset: AT.channel + k,
    options: upTo(101).map((v) => [v, v === 0 ? 'None' : v === 100 ? 'Channel pressure' : `CC ${v}`]), help: LINK_NOTE[k] ?? 'The controller that moves this page in each program that has it',
  })),
];
/** Controllers without a usual meaning, for links that have none. */
const FREE = [3, 8, 9, ...upTo(20).map((i) => 12 + i), ...upTo(25).map((i) => 39 + i), ...upTo(28).map((i) => 68 + i)];
export function giveControllers(d) {
  const x = Uint8Array.from(d), taken = new Set(upTo(LINKS).map((i) => x[AT.channel + 1 + i])), free = FREE.filter((n) => !taken.has(n));
  for (const k of used) if (!x[AT.channel + k] && free.length) x[AT.channel + k] = free.shift();
  return x;
}
const system = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: SIZE, cols: 4, notLive: true, mainlib: false, generator: false, namesFrom: ['program'], init: () => initMemory(),
  params: settings, sections: [{ key: 'main', label: 'Settings' }, { key: 'links', label: 'Controllers' }], layout: ['MIDI', 'Display', 'Foot switch', 'Pages', 'Switches'].map((group) => ({ group })),
  fetch: readMemory, receive: (raw, _d, ctx) => received(raw, ctx),
  note: `The ${UNIT} sends and takes its settings only together with all ${COUNT} programs. Send writes the programs back as they were read, and the ${UNIT} restarts.`,
  sendAll: { label: 'Send', title: 'Send the settings and all programs', memory: true, build: (d, ctx) => { const s = stateOf(ctx), m = fit(d); if (s.memory) m.set(s.memory.subarray(0, COUNT * PROG)); return [memoryMessage(m, chOf(ctx))]; },
    question: (_d, ctx) => (stateOf(ctx).memory ? `This writes the settings and all ${COUNT} programs, as read from the ${UNIT}. Go on?` : `This replaces all ${COUNT} programs of the ${UNIT}: they were not read yet. Press Get first to keep them. Go on?`) },
  actions: [{ label: 'Give every page a controller', title: 'Gives a free controller to each page that has none', run: (api) => api.setData(giveControllers(api.data)) }],
  toSyx: (d, ctx) => memoryMessage(fit(d), chOf(ctx)),
  fromSyx: (msgs) => { for (const r of msgs) { const m = memoryOf(r); if (m) return m; } return null; },
};

// ------------------------------------------------------------------ demo mode: the unit as its program acts
export function simulate() {
  const st = { memory: initMemory(), bypass: false, hold: false, restarts: 0 };
  const takes = (ch) => st.memory[AT.channel] === 16 || st.memory[AT.channel] === ch;
  const control = (n, v) => {
    const s = st.memory;
    if (n === s[AT.channel + HOLD]) st.hold = v > 0x40; else if (n === s[AT.channel + BYPASS]) st.bypass = v <= 0x40;
    moved(s, s[AT.current], n, v);
  };
  return {
    state: st,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (kind === 0xc0 || kind === 0xb0 || kind === 0xd0) {
        if (takes(b[0] & 15)) { if (kind === 0xc0) { if (b[1] < COUNT) st.memory[AT.current] = b[1]; } else if (kind === 0xb0) { if (b[1]) control(b[1], b[2]); } else control(100, b[1]); }
        return [];
      }
      const m = parse(b);
      if (!m || !takes(m.ch)) return [];
      if (m.kind === 'request') return [memoryMessage(st.memory, st.memory[AT.channel] & 15)];
      st.memory.set(m.data); st.restarts++;
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages
/** Why a message must not go to the unit, or null. */
export function neverSend(b) {
  if (!isOwn(b)) return null;
  const m = parse(b);
  if (!m) return b[6] === 0x40 ? `This message writes straight into the ${UNIT}'s sound processor.` : `This is not a whole message of the ${UNIT}. It can overwrite part of its memory.`;
  return m.kind === 'memory' ? wrong(m.data) : null;
}
function describe(b) {
  const m = parse(b);
  if (!m) return isOwn(b) ? `${UNIT} message that is not whole (never sent)` : null;
  return m.kind === 'request' ? `${UNIT} request for its memory` : m.complete ? `${UNIT} memory: ${COUNT} programs and settings` : `${UNIT} programs 1-${m.programs}`;
}
function libraryItems(msgs) {
  const out = [];
  msgs.forEach((raw, k) => {
    const m = parse(raw);
    if (m?.kind !== 'memory') return;
    for (const i of upTo(m.programs)) { const data = fitProgram(m.data.subarray(i * PROG, i * PROG + PROG)); out.push({ key: `${k}p${i}`, label: programText(i), name: configName(data), object: 'program', data, msgs: [] }); }
    if (m.complete) out.push({ key: `${k}all`, label: 'All programs and settings', name: '', object: 'system', data: fit(m.data), msgs: [raw] });
  });
  return out;
}
function sendQuestion(msgs) {
  const list = msgs.map(parse).filter((m) => m?.kind === 'memory');
  if (!list.length) return null;
  return list.some((m) => m.complete) ? `This replaces all ${COUNT} programs and the settings of the ${UNIT}. Go on?` : `This replaces programs 1 to ${Math.max(...list.map((m) => m.programs))} of the ${UNIT}. Go on?`;
}

const ASK = 'All programs and settings';
const def = {
  coverage: `Edits all pages of the 13 effects chains, the ${COUNT} programs, the foot switch, display and MIDI settings, with the texts that the ${UNIT} shows. Checked with the unit's own program v1.02 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x00, 0x10], model: MODEL }, deviceId: false, identity: false, keyboard: false,
  minGap: 20, gapAfter,
  requests: [{ label: ASK, bytes: (ctx) => requestAll(chOf(ctx)), timeout: 5000 }],
  fullDump: [{ request: ASK, timeout: 5000, quiet: 2000, expect: 1 }],
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel selected here', where: 'the MIDI button, first page (CH)', required: true, need: 'everything this editor sends.', when: 'or CH o (all)', more: 'With CH n, the unit ignores MIDI.' },
  ],
  recognise: (raw) => { const m = parse(raw); return m?.kind === 'memory'; }, isOwn, isRequest: (raw) => parse(raw)?.kind === 'request', describe, libraryItems, sendQuestion, neverSend, skipOnSend: neverSend,
  rewriteOnSend: (raw) => { const m = parse(raw); return m?.kind === 'memory' && m.complete && wrong(m.data) ? [memoryMessage(fit(m.data), m.ch)] : null; },
  simulate, opened,
  objects: [program, system],
  midiNotes: [
    'F0 00 00 10 <channel - 1> 04 <command> F7. 00: request. 41: memory, 99 programs of 22 bytes and 113 bytes of settings; each byte goes as two, bit 7 and then bits 6-0.',
    'The unit stores a memory message while it comes and then restarts for about a second. A shorter message writes only the first programs.',
    'Program change 1-99 selects a program. A controller (1-99) or channel pressure moves the pages that have it.',
  ],
};
export default withFirmware(def, firmware, ['program']);
export const _test = { program, system, live, write, factoryOf, groupOf, wrong, blocksOf };
