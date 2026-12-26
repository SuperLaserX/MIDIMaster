// ADA MP-2 (OS 1.41), a MIDI guitar preamp with tubes: the editor from its own OS; see docs/devices/ada-mp2.md.
//
// A program is 140 bytes. SysEx reads and writes the edit buffer (whole or a few bytes) and the 128 user programs. A program change goes
// through the unit's MIDI map and answers with the number of the user program.
import { emptyReport } from '../../core/mainlib/common.js';
import { ccName } from '../../core/music.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { partsDump } from '../generic/partsdump.js';
import { programChoices, programList } from '../generic/program-list.js';

export const UNIT = 'MP-2', N = 128, SIZE = 140, NAME = 16, SLOTS = 16, OFF = 0x80, EDIT = 0x7f, MAP = 0x70;
export const F = { name: 0, voice: 16, drive: 17, od: 18, master: 19, comp: 20, ratio: 23, tone: 24, eq: 28, nr: 37, nrMode: 38, gate: 39, fader: 40, trem: 41, tremRate: 43, wah: 45, wahMode: 46, wahRate: 51, chorus: 54, loop: 57, ctl: 60, par: 76, sense: 92, min: 108, max: 124 };
const range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15, clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
/** The highest value of each byte. The unit refuses a program with a value above it. */
export const MAX = Uint8Array.from([...Array(NAME).fill(0x7a), 9, 100, 100, 100, 1, 100, 100, 8, ...Array(13).fill(12), 1, 1, 100, 100, 1, 100, 100, 2, 1, 2, 100, 100, 100, 100, 100, 100, 1, 1, 100, 100, 1, 100, 100, ...Array(SLOTS).fill(OFF), ...Array(SLOTS).fill(38), ...Array(SLOTS).fill(1), ...Array(2 * SLOTS).fill(255)]);
export const VOICES = ['Crystal Clean', 'Spanky Clean', 'Fat Clean', 'Vintage Brown', 'Warm Vintage', 'Dynamic Vintage', 'Warm Hi Gain', 'Dynamic Hi Gain', 'Ultimate Hi Gain', 'Fat Hi Gain'], FIRST_OD = 6;
export const HZ = [100, 170, 280, 470, 800, 1300, 2200, 3800, 6300], RATIOS = ['1.5:1', '2:1', '3:1', '4:1', '6:1', '8:1', '10:1', '15:1', '30:1'];
const hzText = (hz) => (hz < 1000 ? String(hz) : `${hz / 1000}k`);

// ------------------------------------------------------------------ a program
const CHARS = ' !"#$%&\'()*+,-./0123456789:;<=>?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const rawName = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME), (v) => (v < 32 || v > 126 ? 32 : v))).trimEnd(), nameOf = (d) => rawName(d).trim();
export const setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => (CHARS.includes(c) ? c.charCodeAt(0) : 32)), 0); return d; };
/** A clean sound without effects, no controllers. */
export function initProgram(name = 'Init') { const d = new Uint8Array(SIZE); d.set([0, 50, 100, 50, 0, 100, 0, 0, ...Array(13).fill(6), 0, 0, 50, 50, 0, 50, 30, 0, 0, 0, 70, 50, 50, 50, 30, 100, 0, 0, 50, 3, 0, 25, 25], F.voice); d.fill(OFF, F.ctl, F.par); d.fill(255, F.max); return setName(d, name); }
export const wellFormed = (d) => d?.length === SIZE && Array.prototype.every.call(d, (v, i) => v <= MAX[i]);
/** The tremolo and the auto wah have one rate: when it loads a program the unit takes the one of the auto wah if the wah is in that mode, else the one of the tremolo. */
export const joined = (d0) => { const d = Uint8Array.from(d0); d[F.tremRate] = d[F.wahRate] = d[d[F.wahMode] === 2 ? F.wahRate : F.tremRate]; return d; };

// ------------------------------------------------------------------ messages
export const OP = { status: 0x03, channel: 0x04, setup: 0x02, part: 0x06, askPart: 0x07, askOne: 0x08, one: 0x09, askLibrary: 0x0a, library: 0x0b }, PROGRAM = 3, SPEED = { fast: 2, normal: 4 };
/** Values as the unit sends them: 0-3Fh is one byte, 40h-7Fh is 41h and the byte, 80h-FFh is 42h 01h and the low 7 bits. */
export const coded = (a) => Array.from(a).flatMap((v) => (v < 0x40 ? [v] : v < 0x80 ? [0x41, v] : [0x42, 1, v & 127]));
export function decoded(a) {
  const out = []; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v < 0x40) out.push(v); else if (v === 0x41 && a[i + 1] < 0x80) out.push(a[++i]); else if (v === 0x42 && a[i + 1] === 1 && a[i + 2] < 0x80) { out.push(a[i + 2] | 0x80); i += 2; } else return null; } return out;
}
const sumOf = (a) => -a.reduce((n, v) => n + v, 0) & 127;
export const msg = (ch, op, data = []) => { const a = [0x0d, ch & 15, op, ...data]; return Uint8Array.from([0xf0, ...a, sumOf(a), 0xf7]); };
const ALL = 0x7f; // as a count: from the position to the end
/** Reads with command 07. The OS makes a mistake with command 08: when its answer starts at some places of the output buffer, it stops and the unit sends nothing for a while. */
export const askEdit = (ch) => msg(ch, OP.askPart, [EDIT, ALL, 0]), askOne = (ch, n) => msg(ch, OP.askPart, [...coded([n]), ALL, 0]), askMap = (ch) => msg(ch, OP.askPart, [MAP, ALL, 0]), askStatus = (ch) => msg(ch, OP.status);
export const editMessage = (ch, d) => msg(ch, OP.one, [PROGRAM, EDIT, ...coded(d)]), oneMessage = (ch, n, d) => msg(ch, OP.one, [PROGRAM, ...coded([n]), ...coded(d)]);
/** A few bytes of the edit buffer: heard at once. */
export const partMessage = (ch, at, data) => msg(ch, OP.part, [EDIT, ...coded([data.length, at, ...data])]);
/** The whole MIDI map. The unit resets the map when a value is above 127. */
export const mapMessage = (ch, map) => msg(ch, OP.part, [MAP, ...coded([N, 0, ...map])]);
export const isOurs = (b) => b?.length > 5 && b[0] === 0xf0 && b[1] === 0x0d && b[2] < 16 && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
const LIBRARY = N + N + 5; // the map, the checksums, the settings; then the programs
export const goodMap = (m) => m?.length === N && Array.prototype.every.call(m, (v) => v < N);
/** {ch, what: edit, one, map, part, library, ask, status, ack, speed, broken, other; n, at, data, list} */
export function parse(raw) {
  if (!isOurs(raw)) return null; const ch = raw[2], a = Array.from(raw.slice(3, -2)), broken = { ch, op: a[0], what: 'broken' }; if (raw.slice(1, -1).reduce((n, v) => n + v, 0) & 127) return broken;
  const answer = a[0] === 0 && a.length > 1; if (answer) a.shift(); const op = a.shift(), out = (what, more) => ({ ch, op, what, answer, ...more });
  if (op === OP.askOne || (op === OP.askPart && !answer) || op === OP.askLibrary) { const from = op === OP.askPart ? a : a.slice(1); return out('ask', { n: from[0] === EDIT ? null : from[0] === 0x41 ? from[1] : from[0], map: op === OP.askPart && a[0] === MAP, library: op === OP.askLibrary }); }
  if (op === OP.status) return out('status', { error: answer && a.some((v) => v) }); if (op === OP.setup && a.length === 1 && Object.values(SPEED).includes(a[0])) return out('speed', { fast: a[0] === SPEED.fast });
  if (op === OP.part && answer) return out('ack', { good: a[0] === 0 });
  if (op === OP.one) { const n = a[1] === EDIT ? null : decoded(a.slice(1, a[1] < 0x40 ? 2 : 3))?.[0], data = decoded(a.slice(n === null || n < 0x40 ? 2 : 3)); return a[0] === PROGRAM && n !== undefined && data && wellFormed(data) ? out(n === null ? 'edit' : 'one', { n, data: Uint8Array.from(data) }) : broken; }
  if (op === OP.part || op === OP.askPart) {
    const map = a[0] === MAP, edit = a[0] === EDIT, d = decoded(edit || map ? a.slice(1) : a); if (!d) return broken; const n = edit || map ? null : d.shift(), count = d.shift(), at = answer ? 0 : d.shift(), data = Uint8Array.from(d); if (answer) { const good = data.length === count; if (good && !map && count === SIZE && wellFormed(data)) return out(edit ? 'edit' : 'one', { n, data }); if (good && !(map && count === N)) return out('values', { data }); } // an answer has no position
    if (!count || data.length !== count || at + count > (map ? N : SIZE) || !Array.prototype.every.call(data, (v, i) => v <= (map ? N - 1 : MAX[at + i]))) return broken; return map ? out(count === N ? 'map' : 'mapPart', { at, data }) : out('part', { n, at, data });
  }
  if (op === OP.library) {
    const d = decoded(a.slice(1)); if (a[0] !== PROGRAM || d?.length !== LIBRARY + SIZE * N) return broken; const map = Uint8Array.from(d.slice(0, N)), list = range(N).map((n) => Uint8Array.from(d.slice(LIBRARY + SIZE * n, LIBRARY + SIZE * (n + 1)))); return goodMap(map) && list.every(wellFormed) ? out('library', { data: map, list }) : broken;
  }
  return out('other');
}
/** Why a message from a file stays out. */
const refused = (raw) => { const m = parse(raw); return m?.what === 'broken' ? 'message(s) that are damaged' : ['other', 'values', 'ack'].includes(m?.what) ? 'message(s) that restart or test the unit, change its MIDI channel, or are only an answer' : null; };
const loadMessage = (ch, pc) => Uint8Array.from([0xc0 | ch, pc]);

// ------------------------------------------------------------------ what the editor knows of the unit, for one connection
const oneToOne = () => Uint8Array.from(range(N));
export const unit = { target: 0, map: null, saved: false, undo: [], own: 0, dirty: false };
let session; const watched = new WeakSet(), forget = () => { unit.map = null; unit.saved = false; unit.undo = []; unit.own = 0; unit.dirty = false; };
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
/** Take in what the unit sends and what goes out to it. */
export function seen(raw) { const m = parse(raw); if (m?.what === 'map' || m?.what === 'library') unit.map = Uint8Array.from(m.data); else if (m?.what === 'mapPart' && unit.map) unit.map.set(m.data, m.at); return m; }
/** The program change that loads user program n, by the MIDI map; null when no number does. */
export const pcFor = (n) => { const m = unit.map; if (!m || m[n] === n) return n; const i = m.indexOf(n); return i < 0 ? null : i; };
/**
 * The unit sent a program change without one from the editor: a choice on the panel, or an error. A message whose first byte lands on the last place of
 * the unit's input buffer (1 in 1024) is lost; the unit shows SYSEX ERROR, loads the program again after a second and names it. Then the editor sends its page again.
 */
async function follow(g) {
  const ch = chOf(g.ctx), page = g.objectData?.program; let failed = false;
  try { const r = await g.client.request(askStatus(ch), { match: (_m, raw) => parse(raw)?.what === 'status', timeout: 800 }); failed = parse(r.raw ?? r).error; } catch { /* then it is read */ }
  if (failed && unit.dirty && page && wellFormed(page)) { await g.client.send(editMessage(ch, joined(page))); return; }
  unit.dirty = false; await g.client.send(askEdit(ch));
}
function watch(g) {
  if (!g?.transport?.on || watched.has(g)) return; watched.add(g);
  const off = g.transport.on('connection', forget), lost = g.transport.on('traffic', (e) => {
    const b = e?.data; if (b?.[0] === 0xf0) { const m = seen(b); if (e.dir === 'out' && (m?.what === 'edit' || (m?.what === 'part' && m.n === null))) unit.dirty = true; return; } if ((b?.[0] & 0xf0) !== 0xc0) return;
    if (e.dir === 'out') { unit.own = Date.now(); unit.dirty = false; return; } if (e.dir !== 'in') return; unit.target = b[1]; // the unit answers a program change with the user program, and sends the same after a choice on the panel
    const mine = Date.now() - unit.own < 1500; unit.own = 0; if (!mine) follow(g).catch(() => {});
  });
  g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
}
const NO_ANSWER = `No answer. On the ${UNIT}, check the MIDI channel, and that Memory Protect is off.`;
/** Ask, up to three times: about one answer in 1000 loses its last byte (F7) at the end of the unit's output buffer, and the next one its first. */
async function ask(api, bytes, ok, timeout = 1000) {
  same(api.ctx); watch(api.g);
  for (let k = 0; k < 3; k++) { try { const r = await api.g.client.request(bytes, { match: (_m, raw) => { const m = parse(raw); return !!m && ok(m); }, timeout }); return seen(r.raw ?? r); } catch { /* once more */ } }
  throw new Error(NO_ANSWER);
}
export const readEdit = async (api) => Uint8Array.from((await ask(api, askEdit(chOf(api.ctx)), (m) => m.what === 'edit')).data);
export const readOne = async (api, n) => Uint8Array.from((await ask(api, askOne(chOf(api.ctx), n), (m) => m.what === 'one' && m.n === n)).data);
export const readMap = async (api) => Uint8Array.from((await ask(api, askMap(chOf(api.ctx)), (m) => m.what === 'map')).data);
const equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
/** Load user program n on the unit and read what plays. Where the unit does not load it (no number in the map, a preset or an edit page on the panel), the editor sends it as an edit. */
async function loadAndRead(api, n) {
  same(api.ctx); if (!unit.map) await readMap(api); const ch = chOf(api.ctx), pc = pcFor(n), want = joined(await readOne(api, n)); if (pc !== null) { unit.own = Date.now(); await api.g.client.send(loadMessage(ch, pc)); }
  let d = await readEdit(api); if (!equal(d, want)) { await api.g.client.send(editMessage(ch, want)); d = await readEdit(api); } unit.target = n; return d;
}

// ------------------------------------------------------------------ controls
const ON = [[0, 'Off'], [1, 'On']], names = (l) => l.map((t, i) => [i, t]), dbText = (v) => { const x = 2 * v - 12; return `${x > 0 ? '+' : ''}${x} dB`; }, hz = (v) => `${(v / 10).toFixed(1)} Hz`, num = (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? v : null; };
const parseWith = (f, max) => (t) => { const v = num(t); return v === null ? null : clampTo(f(v), 0, max); };
const pct = (key, label, offset, group, section, help, more = {}) => ({ key, label, group, section, offset, min: 0, max: 100, help, ...more }), db = (key, label, offset, group, help) => ({ key, label, group, section: 'preamp', control: 'fader', offset, min: 0, max: 12, format: dbText, parse: parseWith((v) => (v + 12) / 2, 12), help });
const list = (key, label, offset, group, section, options, help, more = {}) => ({ key, label, group, section, offset, options, help, ...more }), percent = { format: (v) => `${v} %`, parse: parseWith((v) => v, 100) };
/** Both rates are one on the unit. */
const rate = (key, group, offset, more = {}) => ({ key, label: 'Rate', group, section: 'effects', min: 0, max: 100, get: (d) => d[offset], set: (d, v) => { if (offset === F.chorus + 2) d[offset] = v; else d[F.tremRate] = d[F.wahRate] = v; }, format: hz, parse: parseWith((v) => 10 * v, 100), index: offset, ...more });
const inMode = (at, ...modes) => ({ dynamic: (d) => ({ hidden: !modes.includes(d[at]) }) });
/** What a controller can move: name, kind, byte. */
export const TARGETS = [['Not assigned'], ['Drive', 'pct', 17], ['OD', 'pct', 18], ['Master', 'pct', 19], ['Compressor on/off', 'sw', 20], ...['Low', 'Mid', 'High', 'Presence'].map((t, i) => [`Tone: ${t}`, 'db', 24 + i]), ...HZ.map((h, i) => [`Graphic EQ: ${hzText(h)}`, 'db', 28 + i]), ['Noise reduction on/off', 'sw', 37], ['Gate threshold', 'pct', 39], ['Fader threshold', 'pct', 40],
  ['Tremolo on/off', 'sw', 41], ['Tremolo depth', 'pct', 42], ['Tremolo rate', 'hz', 43], ['Wah on/off', 'sw', 45], ['Wah pedal', 'pct', 47], ['Wah sensitivity', 'pct', 48], ['Wah start point', 'pct', 47], ['Wah delay', 'pct', 49], ['Wah depth', 'pct', 50], ['Wah rate', 'hz', 51], ['Wah end point', 'pct', 52], ['Chorus on/off', 'sw', 54], ['Chorus depth', 'pct', 55], ['Chorus rate', 'hz', 56], ['Loop on/off', 'sw', 57], ['Loop A mix', 'pct', 58], ['Loop B mix', 'pct', 59], ['Effects send mute', 'sw']];
const CCS = [[OFF, 'Off'], ...range(128).map((n) => { const t = ccName(n); return [n, t && !/^CC/i.test(t) ? `${n} ${t}` : String(n)]; })];
const edge = (top) => (d, i) => { const kind = TARGETS[d[F.par + i]]?.[1], most = kind === 'db' ? 12 : 100, at = (v) => Math.round((v * most) / 256), text = kind === 'db' ? (v) => dbText(at(v)) : kind === 'hz' ? (v) => hz(at(v)) : (v) => String(at(v)); return { hidden: d[F.ctl + i] === OFF || !kind || kind === 'sw', format: text, parse: (t) => { const v = num(t); return v === null ? null : clampTo(((kind === 'db' ? (v + 12) / 2 : kind === 'hz' ? 10 * v : v) * 256) / most, 0, 255); }, label: top ? 'To' : 'From' }; };
const slotParams = range(SLOTS).flatMap((i) => {
  const base = { group: 'Controllers', section: 'rtm' }, lo = edge(false), hi = edge(true), used = (d) => ({ hidden: d[F.ctl + i] === OFF });
  return [
    { ...base, key: `s${i}_ctl`, label: 'Controller', offset: F.ctl + i, options: CCS, control: 'list', relayout: true, help: 'The MIDI controller that moves this setting' },
    { ...base, key: `s${i}_par`, label: 'Moves', offset: F.par + i, options: names(TARGETS.map((t) => t[0])), control: 'list', relayout: true, help: 'What it moves', dynamic: used },
    { ...base, key: `s${i}_sense`, label: 'Direction', offset: F.sense + i, options: [[0, 'Forward'], [1, 'Reverse']], help: 'Reverse: a higher controller value gives a lower setting', dynamic: used },
    { ...base, key: `s${i}_min`, label: 'From', min: 0, max: 255, get: (d) => d[F.min + i], set: (d, v) => { d[F.min + i] = Math.min(v, d[F.max + i]); }, index: F.min + i, help: 'The lowest value that the controller gives', dynamic: (d) => lo(d, i) },
    { ...base, key: `s${i}_max`, label: 'To', min: 0, max: 255, get: (d) => d[F.max + i], set: (d, v) => { d[F.max + i] = Math.max(v, d[F.min + i]); }, index: F.max + i, help: 'The highest value that the controller gives', dynamic: (d) => hi(d, i) },
  ];
});
const G = { voice: 'Voice', tone: 'Tone', eq: 'Graphic equalizer', comp: 'Compressor', nr: 'Noise reduction', trem: 'Tremolo', wah: 'Wah', chorus: 'Chorus', loop: 'Effects loop' };
export const params = [
  list('voice', 'Voice', F.voice, G.voice, 'preamp', names(VOICES), 'The kind of preamp', { relayout: true }), pct('drive', 'Drive', F.drive, G.voice, 'preamp', 'Gain of the first stage'),
  pct('od', 'OD', F.od, G.voice, 'preamp', 'Overdrive of the second stage', { dynamic: (d) => ({ hidden: d[F.voice] < FIRST_OD }) }), pct('master', 'Master', F.master, G.voice, 'preamp', 'Level of the preamp'),
  ...['Low', 'Mid', 'High', 'Presence'].map((t, i) => db(`tone${i}`, t, F.tone + i, G.tone, `Tone control: ${t.toLowerCase()}`)), ...HZ.map((h, i) => db(`eq${i}`, hzText(h), F.eq + i, G.eq, h < 1000 ? `${h} Hz` : `${h / 1000} kHz`)),
  list('comp', 'Compressor', F.comp, G.comp, 'dynamics', ON, 'The compressor'), pct('compthr', 'Threshold', F.comp + 1, G.comp, 'dynamics', 'The level from which it works'), pct('compgain', 'Gain', F.comp + 2, G.comp, 'dynamics', 'Level after the compressor'), list('ratio', 'Ratio', F.ratio, G.comp, 'dynamics', names(RATIOS), 'How much it holds loud notes back'),
  list('nr', 'Noise reduction', F.nr, G.nr, 'dynamics', ON, 'Takes away noise between the notes'), list('nrmode', 'Mode', F.nrMode, G.nr, 'dynamics', [[0, 'Fader'], [1, 'Gate']], 'Fader: the level goes down slowly. Gate: it closes', { relayout: true }),
  pct('fader', 'Threshold', F.fader, G.nr, 'dynamics', 'Below this level it works', inMode(F.nrMode, 0)), pct('gate', 'Threshold', F.gate, G.nr, 'dynamics', 'Below this level it works', inMode(F.nrMode, 1)),
  list('trem', 'Tremolo', F.trem, G.trem, 'effects', ON, 'The tremolo'), pct('tremdepth', 'Depth', F.trem + 1, G.trem, 'effects', 'How deep it is', percent), rate('tremrate', G.trem, F.tremRate, { help: 'The auto wah has the same rate' }), list('tremwave', 'Waveform', F.trem + 3, G.trem, 'effects', [[0, 'Sine'], [1, 'Triangle'], [2, 'Surf']], 'The shape of the tremolo'),
  list('wah', 'Wah', F.wah, G.wah, 'effects', ON, 'The wah'), list('wahmode', 'Mode', F.wahMode, G.wah, 'effects', [[0, 'Pedal'], [1, 'Triggered'], [2, 'Auto']], 'What moves the wah: a pedal, your playing, or its own rate', { relayout: true }),
  pct('wahpedal', 'Pedal', F.wah + 2, G.wah, 'effects', 'The position of the wah. In the mode Triggered the wah starts here', { dynamic: (d) => ({ hidden: d[F.wahMode] === 2, label: d[F.wahMode] ? 'Start point' : 'Pedal' }) }),
  pct('wahsens', 'Sensitivity', F.wah + 3, G.wah, 'effects', 'How much your playing moves it', inMode(F.wahMode, 1)), pct('wahdelay', 'Delay', F.wah + 4, G.wah, 'effects', 'How slowly it goes back', inMode(F.wahMode, 1)),
  pct('wahdepth', 'Depth', F.wah + 5, G.wah, 'effects', 'How far it moves', { ...percent, ...inMode(F.wahMode, 2) }), rate('wahrate', G.wah, F.wahRate, { help: 'The tremolo has the same rate', ...inMode(F.wahMode, 2) }),
  pct('wahend', 'End point', F.wah + 7, G.wah, 'effects', 'Where the movement ends', inMode(F.wahMode, 2)), list('wahwave', 'Waveform', F.wah + 8, G.wah, 'effects', [[0, 'Sine'], [1, 'Triangle']], 'The shape of the movement', inMode(F.wahMode, 2)),
  list('chorus', 'Chorus', F.chorus, G.chorus, 'effects', ON, 'The stereo chorus'), pct('chorusdepth', 'Depth', F.chorus + 1, G.chorus, 'effects', 'How deep it is', percent), rate('chorusrate', G.chorus, F.chorus + 2, { help: 'How fast it moves' }),
  list('loop', 'Loop', F.loop, G.loop, 'effects', ON, 'The effects loop on the back of the unit'), pct('loopa', 'Mix A', F.loop + 1, G.loop, 'effects', 'How much of the loop is in output A', { ...percent, format: (v) => `${v} % wet` }), pct('loopb', 'Mix B', F.loop + 2, G.loop, 'effects', 'How much of the loop is in output B', { ...percent, format: (v) => `${v} % wet` }),
  ...slotParams,
];
const byteAt = (p) => p.offset ?? p.index;
const sendParam = (p, _v, d, ctx) => { const at = byteAt(p); return at === undefined ? null : [partMessage(chOf(ctx), at, [d[at]])]; };

// ------------------------------------------------------------------ translator
// The voice becomes effects.distortion, the tone and the bands effects.eq, chorus and tremolo effects.chorus / modulation, the compressor effects.compressor.
const FAMILY = 'ada-mp2', TONES = [100, 700, 3000, 6000];
export function toCommon(d) {
  const effects = { distortion: { type: VOICES[d[F.voice]], drive: d[F.drive] / 100, level: d[F.master] / 100 }, eq: { type: 'Graphic EQ', bands: HZ.map((h, i) => ({ hz: h, name: hzText(h), gain: 2 * d[F.eq + i] - 12 })), level: 1 } }, moving = (type, at) => ({ type, depth: d[at + 1] / 100, rate: d[at + 2] / 100, level: 1 });
  if (d[F.comp]) effects.compressor = { type: 'Compressor', threshold: d[F.comp + 1] / 100, ratio: parseFloat(RATIOS[d[F.ratio]]), level: 1 }; if (d[F.chorus]) { effects.chorus = moving('CHORUS', F.chorus); effects.modulation = { ...effects.chorus }; } else if (d[F.trem]) effects.modulation = moving('TREMOLO', F.trem);
  return { model: 1, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } };
}
const voiceFor = (type, drive) => { const i = VOICES.findIndex((v) => v.toLowerCase() === String(type || '').toLowerCase()); return i >= 0 ? i : /clean|jazz|acoustic/i.test(type) ? 0 : /metal|high|hi |lead|fuzz|recti/i.test(type) ? 7 : /tube|blues|crunch|vintage|brown|over/i.test(type) ? 3 : drive > 0.7 ? 6 : 4; };
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && wellFormed(x.data)) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = Uint8Array.from(base || initProgram()), fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, u = (v, or) => clampTo(100 * (Number.isFinite(v) ? v : or), 0, 100), used = new Set(), done = (...k) => k.forEach((q) => used.add(q));
  if (on(fx.distortion)) { const e = fx.distortion; d[F.voice] = voiceFor(e.type, e.drive); d[F.drive] = u(e.drive, 0.5); r.approximated.push('Distortion: the nearest voice and its drive'); done('distortion'); }
  const src = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain));
  if (src.length) { HZ.forEach((h, i) => { const near = src.reduce((a, b) => (Math.abs(Math.log(b.hz / h)) < Math.abs(Math.log(a.hz / h)) ? b : a)); d[F.eq + i] = clampTo((near.gain + 12) / 2, 0, 12); }); r.approximated.push('Equalizer: each band from the nearest band of the source, in steps of 2 dB'); done('eq'); }
  const mod = fx.modulation, ch = on(fx.chorus) ? fx.chorus : on(mod) && /CHORUS/i.test(mod.type) ? mod : null; if (ch) { d.set([1, u(ch.depth, 0.5), u(ch.rate, 0.1)], F.chorus); r.approximated.push('Chorus: depth and rate'); done('chorus', ...(/CHORUS/i.test(mod?.type || '') ? ['modulation'] : [])); }
  if (on(mod) && /TREM/i.test(mod.type)) { d.set([1, u(mod.depth, 0.5), u(mod.rate, 0.3)], F.trem); d[F.wahRate] = d[F.tremRate]; r.approximated.push('Tremolo: depth and rate'); done('modulation'); }
  if (on(fx.compressor)) { d[F.comp] = 1; d[F.comp + 1] = u(fx.compressor.threshold, 0.5); d[F.ratio] = Math.max(0, RATIOS.findLastIndex((t) => parseFloat(t) <= (fx.compressor.ratio ?? 4))); r.approximated.push('Compressor'); done('compressor'); }
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that a guitar preamp has: the program keeps its values');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
export const two = (n) => String(n + 1).padStart(2, '0');
const nameIn = (ctx, n) => ctx?.names?.program?.get?.(`0:${n}`) || '';
const storeMessages = (n, ctx, d) => { if (!wellFormed(d)) throw new Error('This program has values the unit does not have.'); const pc = pcFor(n); return [oneMessage(chOf(ctx), n, d), ...(pc === null ? [] : [loadMessage(chOf(ctx), pc)])]; };
const storeText = (n, d, ctx) => { same(ctx); const was = nameIn(ctx, n); return `Store "${nameOf(d)}" as user program ${two(n)}? It replaces ${was ? `"${String(was).trim()}"` : 'that program'}.`; };
/** Read all programs and the MIDI map, and put them into the Branch Library. */
async function saveAll(g, name, step) {
  const api = { g, ctx: g.ctx }, ch = chOf(g.ctx), out = [mapMessage(ch, await readMap(api))]; for (const n of range(N)) { step?.(n); const d = await readOne(api, n); out.push(oneMessage(ch, n, d)); g.setSlotName?.('program', 0, n, nameOf(d)); }
  const bytes = Uint8Array.from(out.flatMap((m) => Array.from(m))); if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: the ${N} user programs and the MIDI map. Send it to put everything back.` }); g.emit?.('library'); }
  unit.saved = true; return bytes.length;
}
/** What these messages write into the memory: {programs: Map n -> data (null: a part of it), map}. */
function writes(msgs) {
  const programs = new Map(); let map = null; for (const m of msgs.map(parse)) { if (m?.what === 'one') programs.set(m.n, m.data); else if (m?.what === 'part' && m.n !== null) programs.set(m.n, null); else if (m?.what === 'map') map = m.data; else if (m?.what === 'mapPart') map = map || true; else if (m?.what === 'library') { map = m.data; m.list.forEach((d, n) => programs.set(n, d)); } }
  return { programs, map };
}
/** Before a write: everything once into the Branch Library, and what this write replaces for "Put back". */
async function beforeWrite(api, msgs) {
  same(api.ctx); const w = writes(msgs); if (!w.programs.size && !w.map) return true; const ch = chOf(api.ctx), undo = [];
  if (!unit.saved) { api.toast?.(`Saving the programs of the ${UNIT} first. It takes about 20 seconds.`, 'info', 20000); await saveAll(api.g, 'Backup of all programs before a store'); }
  if (w.map) undo.push(mapMessage(ch, await readMap(api))); for (const n of w.programs.keys()) undo.push(oneMessage(ch, n, await readOne(api, n))); unit.undo.push(undo); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  same(api.ctx); const w = writes(msgs), lost = [], unread = [], ch = chOf(api.ctx), check = async (label, want, read, again) => { try { if (equal(await read(), want)) return; await api.g.client.send(again()); if (!equal(await read(), want)) lost.push(label); } catch { unread.push(label); } };
  if (w.map && w.map !== true) await check('the MIDI map', w.map, () => readMap(api), () => mapMessage(ch, w.map)); for (const [n, d] of w.programs) if (d) { await check(`program ${two(n)}`, d, () => readOne(api, n), () => oneMessage(ch, n, d)); if (unread.length) break; } return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last);
    if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone. Load the program again to hear it.', 'good'); api.g.emit?.('refresh'); return true;
  },
};

// ------------------------------------------------------------------ the pages
const programObject = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, init: () => initProgram(), params, cols: 4, namesFrom: ['program'], category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, sendParam,
  sections: [{ key: 'preamp', label: 'Preamp' }, { key: 'dynamics', label: 'Dynamics' }, { key: 'effects', label: 'Effects' }, { key: 'rtm', label: 'Real-time MIDI' }],
  layout: [...Object.values(G).map((group) => ({ group, ...([G.tone, G.eq, G.wah].includes(group) ? { wide: true } : {}) })), { group: 'Controllers', wide: true, rows: range(SLOTS).map((i) => ({ label: String(i + 1), keys: ['ctl', 'par', 'sense', 'min', 'max'].map((k) => `s${i}_${k}`) })) }],
  groupInfo: { [G.eq]: { wide: true, eq: { range: 12, bands: HZ.map((h, i) => ({ type: 'peak', freq: h, gain: `eq${i}`, q: 1.8, label: hzText(h) })) } }, Controllers: { note: 'Each of the 16 slots lets one MIDI controller move one setting. A setting moves only after the controller passes its present value. "From" must be below "To".' } },
  name: nameOf, setName, nameField: { length: NAME, chars: CHARS, help: 'Letters, digits and the usual punctuation, but not @ [ ] ^ _', get: rawName, set: setName, send: (d, ctx) => [partMessage(chOf(ctx), F.name, d.slice(0, NAME))] },
  note: 'Changes play at once and are not stored. Store keeps them in a user program.',
  target: { label: 'Program', title: 'The user program for Send as a file', options: (ctx) => programChoices(ctx, { object: 'program', count: N, label: two }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: (api) => readEdit(api), receive: (raw) => { const m = parse(raw); return m?.what === 'edit' ? m.data : null; },
  toSyx: (d, ctx) => oneMessage(chOf(ctx), unit.target, d), fromSyx: (msgs) => { const l = msgs.map(parse); return l.find((q) => q?.what === 'one' || q?.what === 'edit')?.data || l.find((q) => q?.what === 'library')?.list[unit.target] || null; },
  sendAll: { label: 'Send', title: 'Send the whole program: heard at once, not stored', memory: false, build: (d, ctx) => [editMessage(chOf(ctx), joined(d))] },
  actions: [putBack],
  slots: {
    label: 'User programs', banks: [[0, `User 1-${N}`]], count: () => N, slotLabel: (_b, i) => two(i), name: nameOf, scanNote: () => 'It takes about 20 seconds.',
    fetch: (api, _b, i) => loadAndRead(api, i), scanBank: async (api, _b, onName, stop) => { if (!unit.map) await readMap(api); for (const n of range(N)) { if (stop?.()) return; onName(n, nameOf(await readOne(api, n))); } },
    recall: (_b, i, ctx) => { const pc = pcFor(i); return pc === null ? [] : [loadMessage(chOf(ctx), pc)]; }, play: async (api, _b, i) => { await loadAndRead(api, i); },
    store: (_b, i, ctx, d) => { const out = storeMessages(i, ctx, d); unit.target = i; return out; }, storeQuestion: (_b, i, ctx, d) => storeText(i, d, ctx),
    stored: async (api, _b, i, d) => { const r = await afterSend(api, [oneMessage(chOf(api.ctx), i, d)]); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
  },
};
const speed = (fast) => ({ label: fast ? 'Fast program changes' : 'Normal program changes', title: fast ? 'The unit loads programs without its pauses' : 'The unit loads programs with short pauses, as when it is new', run: async (api) => { await api.g.client.send(msg(chOf(api.ctx), OP.setup, [fast ? SPEED.fast : SPEED.normal])); api.toast(`Program changes are ${fast ? 'fast' : 'normal'} now.`, 'good'); return true; } });
const setChannel = {
  label: 'Set MIDI channel', title: 'Set the unit to the MIDI channel of the editor', run: async (api) => {
    const ch = chOf(api.ctx); if (!(await api.confirm('Set MIDI channel', `Set the ${UNIT} to MIDI channel ${ch + 1}? It then ignores the other channels.`, 'Set'))) return false;
    await ask(api, msg(ch, OP.channel, [ch]), (m) => m.op === OP.channel); api.toast(`The ${UNIT} is on MIDI channel ${ch + 1}.`, 'good'); return true;
  },
};
const mapObject = {
  key: 'map', page: 'MIDI map', icon: '⇄', label: 'MIDI map', size: N, init: oneToOne, cols: 6, mainlib: false, generator: false, notLive: true, namesFrom: ['program'], name: () => '',
  params: range(N).map((i) => ({ key: `m${i}`, label: `PC ${i + 1}`, group: `Program changes ${32 * (i >> 5) + 1}-${32 * (i >> 5) + 32}`, offset: i, ...programList({ object: 'program', count: N, label: two }), control: 'list', help: `The user program that program change ${i + 1} loads` })),
  note: 'Which user program each program change loads. Send stores the whole map in the unit.', fetch: (api) => readMap(api), receive: (raw) => { const m = parse(raw); return m?.what === 'map' ? m.data : null; },
  toSyx: (d, ctx) => mapMessage(chOf(ctx), d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'map' || m?.what === 'library')?.data || null,
  sendAll: { label: 'Send', title: 'Store this map in the unit', question: () => 'Replace the MIDI map of the unit?', build: (d, ctx) => { if (!goodMap(d)) throw new Error('This map has numbers the unit does not have.'); return [mapMessage(chOf(ctx), d)]; } },
  actions: [{ label: 'One to one', title: 'Program change 1 loads user program 01, and so on', run: (api) => { api.g.setObjectData('map', oneToOne(), { edit: true, key: 'one' }); return true; } }, putBack, speed(true), speed(false), setChannel],
};

// ------------------------------------------------------------------ simulator, files, the definition
/** A unit for demo mode and the tests, by the rules the OS follows. */
export function simulate() {
  const st = { channel: 0, omni: true, protect: false, preset: false, fast: false, programs: range(N).map(demo), map: oneToOne(), now: 0 }; st.edit = joined(st.programs[0]); const mine = (c) => st.omni || c === st.channel, back = (op, data) => { const a = [0x0d, st.channel, 0, op, ...data]; return Uint8Array.from([0xf0, ...a, sumOf(a), 0xf7]); };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { if (!mine(b[0] & 15) || st.preset) return []; st.now = st.map[b[1]]; st.edit = joined(st.programs[st.now]); return [Uint8Array.of(0xc0 | st.channel, st.now)]; }
      if ((b[0] & 0xf0) === 0xb0) { if (mine(b[0] & 15)) range(SLOTS).forEach((i) => { const [, kind, at] = TARGETS[st.edit[F.par + i]]; if (st.edit[F.ctl + i] !== b[1] || at === undefined) return; const v = st.edit[F.sense + i] ? 127 - b[2] : b[2], lo = st.edit[F.min + i], hi = st.edit[F.max + i]; st.edit[at] = kind === 'sw' ? +(v > 63) : Math.round(((lo + ((hi - lo) * v) / 127) * MAX[at]) / 256); }); return []; }
      const m = b[0] === 0xf0 && !st.protect && mine(b[2]) ? parse(b) : null, ok = (good) => (st.fast ? [] : [back(OP.part, [good ? 0 : 1])]); if (!m) return [];
      if (m.op === OP.channel) { st.omni = false; st.channel = b[4]; return [back(OP.channel, [st.channel])]; }
      if (m.what === 'status') { const f = st.failed; st.failed = false; return [back(OP.status, f ? [0x42, 1, 1] : [0])]; } if (m.what === 'speed') { st.fast = m.fast; return []; } if (m.n === null && st.lose && ['edit', 'part'].includes(m.what)) { st.lose = false; st.failed = true; st.edit = joined(st.programs[st.now]); return [Uint8Array.of(0xc0 | st.channel, st.now)]; }
      if (m.what === 'ask') { if (m.library) return [libraryMessage(st)]; if (m.map) return [back(OP.askPart, [MAP, ...coded([N, ...st.map])])]; return m.op === OP.askOne || b.length === (m.n > 63 ? 10 : 9) ? [back(OP.askPart, [...(m.n === null ? [EDIT] : coded([m.n])), ...coded([SIZE, ...(m.n === null ? st.edit : st.programs[m.n])])])] : []; }
      if (m.what === 'edit') st.edit = joined(m.data); if (m.what === 'one') st.programs[m.n] = m.data; if (m.what === 'map' || m.what === 'mapPart') { st.map.set(m.data, m.at); return ok(true); }
      if (m.what === 'part') { if (m.n !== null) st.programs[m.n].set(m.data, m.at); else { st.edit.set(m.data, m.at); for (const [i, j] of [[F.tremRate, F.wahRate], [F.wahRate, F.tremRate]]) if (m.at <= i && m.at + m.data.length > i) st.edit[j] = st.edit[i]; } return ok(true); } return [];
    },
  };
}
/** The message of "Send library" on the unit. */
export function libraryMessage({ channel = 0, programs, map }) { const head = new Uint8Array(LIBRARY); head.set(map); programs.forEach((d, n) => { head[N + n] = sumOf(Array.from(d)); }); head[2 * N] = sumOf(Array.from(map)); head.set([31, 64, OFF, 0], 2 * N + 1); return msg(channel, OP.library, [PROGRAM, ...coded(head), ...programs.flatMap((d) => coded(d))]); }
function demo(n) { const d = initProgram(`Demo ${two(n)}`); d[F.voice] = n % 10; d[F.drive] = 20 + (n * 7) % 80; range(9).forEach((i) => { d[F.eq + i] = 6 + Math.round(2 * Math.cos((i * (1 + (n % 3))) / 3)); }); d[F.chorus] = +(n % 4 === 1); d[F.trem] = +(n % 7 === 2); d[F.nr] = +(d[F.voice] > 5); if (n % 3 === 0) { d[F.ctl] = 7; d[F.par] = 3; } return d; }
function libraryItems(msgs) {
  const items = [], add = (ch, n, data, key) => items.push({ key, label: n === null ? 'Edit buffer' : `Program ${two(n)}`, name: nameOf(data), object: 'program', data, msgs: [n === null ? editMessage(ch, data) : oneMessage(ch, n, data)] }), addMap = (ch, data, key) => items.push({ key, label: 'MIDI map', name: '', object: 'map', data, msgs: [mapMessage(ch, data)] });
  msgs.forEach((raw, i) => { const m = parse(raw); if (m?.what === 'one' || m?.what === 'edit') add(m.ch, m.n, m.data, `p${m.n ?? 'e'}-${i}`); else if (m?.what === 'map') addMap(m.ch, m.data, `m-${i}`); else if (m?.what === 'library') { addMap(m.ch, m.data, `m-${i}`); m.list.forEach((d, n) => add(m.ch, n, d, `a${n}-${i}`)); } else items.push({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] }); });
  return items;
}
function describe(raw) {
  const m = parse(raw); if (!m) return null;
  return { ask: `${UNIT} request: ${m.library ? 'all programs' : m.map ? 'MIDI map' : m.n == null ? 'edit buffer' : `program ${two(m.n)}`}`, edit: `${UNIT} edit buffer "${m.data ? nameOf(m.data) : ''}"`, one: `${UNIT} program ${two(m.n)} "${m.data ? nameOf(m.data) : ''}"`, part: `${UNIT}: a part of ${m.n === null ? 'the edit buffer' : `program ${two(m.n)}`}`, map: `${UNIT} MIDI map`, mapPart: `${UNIT}: a part of the MIDI map`, library: `${UNIT}: all ${N} programs and the MIDI map`, status: `${UNIT} status`, values: `${UNIT}: a part of its memory`, ack: `${UNIT}: ${m.good ? 'received' : 'not accepted'}`, speed: `${UNIT}: ${m.fast ? 'fast' : 'normal'} program changes`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op.toString(16).toUpperCase().padStart(2, '0')}h`;
}
function sendQuestion(msgs) {
  const w = writes(msgs), n = w.programs.size, text = [n === N ? `all ${N} user programs` : n === 1 ? `user program ${two([...w.programs.keys()][0])}` : n ? `${n} user programs` : null, w.map ? 'the MIDI map' : null].filter(Boolean);
  return text.length ? { title: 'Store', ok: 'Send', text: `This replaces ${text.join(' and ')}.`, more: 'The editor saves all programs first, once for each connection.' } : null;
}
const dumpSpec = (g) => ({
  text: `The ${N} user programs and the MIDI map. It takes about 20 seconds.`, name: 'All programs', what: 'the programs', whole: () => { unit.saved = true; }, notes: `${UNIT}: the ${N} user programs and the MIDI map. Send it to put everything back.`,
  plan: () => {
    const api = { g, ctx: g.ctx }, ch = chOf(g.ctx);
    return [{ label: 'MIDI map', read: async () => mapMessage(ch, await readMap(api)) },
      ...range(N).map((n) => ({ label: `Program ${two(n)}`, read: async () => { const d = await readOne(api, n); g.setSlotName?.('program', 0, n, nameOf(d)); return oneMessage(ch, n, d); } }))];
  },
});
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
/** A file from a unit on another channel gets this one's. The message of "Send library" goes as single programs: the unit writes it into its memory while it arrives, so a break would leave damaged programs. */
function rewriteOnSend(raw, ctx) {
  const m = parse(raw), ch = chOf(ctx); if (!m) return null; if (m.what === 'library') return [mapMessage(ch, m.data), ...m.list.map((d, n) => oneMessage(ch, n, d))];
  if (m.ch === ch) return null; return [msg(ch, raw[3], Array.from(raw.slice(4, -2)))];
}
/** The time the unit works on a message: a change of the edit buffer is slow (measured with its OS). */
const gapAfter = (b) => { if ((b[0] & 0xf0) === 0xc0) return 130; if (b[0] !== 0xf0 || b[1] !== 0x0d) return 0; const edit = b[3] === OP.part ? b[4] === EDIT : b[3] === OP.one && b[5] === EDIT; return edit ? (b[3] === OP.part ? 210 : 140) : b[3] === OP.part || b[3] === OP.one ? 30 : 0; };
export const def = {
  unitSetup: [
    { name: 'Memory Protect', value: 'Off', where: 'The menu after MIDI FUNCTION MENU, MEMORY PROTECT', need: 'all SysEx: reading, live changes and storing.', required: true, more: 'With it on, the unit shows SYSEX FUNCTIONS ARE DISABLED.' },
    { name: 'MIDI channel', value: 'ALL, or the editor\'s MIDI channel', where: 'MIDI FUNCTION MENU, SET MIDI CHANNEL', need: 'everything.', required: true, more: 'It is ALL when the unit is new.' },
    { name: 'Page on the display', value: 'A user program, no preset, no edit page', where: 'Choose a user program', need: 'loading programs.', required: true, when: 'Every time', more: 'On a preset or an edit page the unit ignores program changes. Reading, live changes and storing work there too.' },
  ],
  coverage: `Edits every setting of a program live: voice, tone, equalizer, compressor, noise reduction, tremolo, wah, chorus, loop and the 16 MIDI controller slots. Reads, stores and loads all ${N} user programs, and edits the MIDI map. OS 1.41. The factory presets can be read when you choose them on the unit. The controller numbers for pedal edit, stereo volume and tuner mute are only on the panel. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x0d] }, deviceId: false, identity: false, keyboard: false, minGap: 4, gapAfter, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => ['ask', 'status'].includes(parse(raw)?.what),
  missingParts, completeDump, completeDumpTitle: 'Read all user programs and the MIDI map and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [programObject, mapObject],
  midiNotes: [
    'SysEx F0 0D <channel - 1> <command> <data> <checksum> F7. The sum of all bytes after F0 is 0 (7 bits).',
    'Values from 40h to 7Fh are sent as 41h and the byte, values from 80h as 42h 01h and the low 7 bits.',
    'Command 07 reads a program, the edit buffer or the MIDI map, 09 writes a program, 06 changes some bytes.',
    'A program change goes through the MIDI map. The unit answers with the number of the user program.',
    'Controller 64 mutes the output for tuning and controller 31 is the pedal edit when the unit is new. Notes do nothing.',
  ],
};
export default def;
export const M = { def, programObject, mapObject, toCommon, fromCommon, libraryItems, describe, sendQuestion, beforeWrite, afterSend, putBack, refused, watch, speed, setChannel, loadAndRead, gapAfter };
