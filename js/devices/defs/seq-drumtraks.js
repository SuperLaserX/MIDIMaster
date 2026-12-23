// Sequential Circuits Drumtraks (Model 400, 1983-1984): 13 sampled drums on six channels, 99 patterns and 99 songs
// in 7680 bytes of battery-backed memory, MIDI from the first units. OS v0.5 (8 KB, Z80; v0.4's dump reads as the
// same program with bits missing, so v0.5 is the one followed); the "400 DRUMTRAKS MIDI IMPLEMENTATION" (December
// 1983) at the end of the Operation Manual CM400A. docs/devices/seq-drumtraks.md.
//
// Over MIDI the Drumtraks sends and takes its whole program (all songs and patterns: `F0 01 00 F7` asks, `F0 01 06
// <7680 bytes as 15360 nibbles> F7` answers or loads; a load restarts it), plays its drums from notes 35-58 (velocity
// = the hit's volume, keys 65-80 held = its tuning), keeps CC 1 / pitch bend as the volume / tuning of the next
// instrument played (its mix), selects songs (Song Select), runs from MIDI Start / Clock / Stop, sends its pad hits
// (Pads Out, ENTER + 4), a Pattern Marker (`F0 01 7F F7`) at each pattern's end, Start / Clock / Stop / Song Select.
// The mix (each instrument's volume and tuning) and the MIDI channel are not in the dump: nothing reads them.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { padLabel } from './drum-pads.js';
import * as D from './seq-drumtraks-data.js';

export * from './seq-drumtraks-data.js';

/** A drum named as the panel's key and Table 7 name it, its channel and keys in the tooltip (drum-pads.js). */
export function drumLabel(d) {
  const x = D.DRUMS[d];
  const l = padLabel(x.name, '', '');
  return { ...l, text: `${l.label} (CH ${x.ch}; MIDI key${x.keys.length > 1 ? 's' : ''} ${x.keys.join(', ')})` };
}
const pp2 = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ summaries
export function patternSummary(p) {
  if (!p.events.length && p.length === 0) return 'empty';
  return `${p.beats}/${D.BEAT_NOTES[p.beatNote]?.slice(2) ?? '?'}, ${p.measures} meas., ${p.events.length} note${p.events.length === 1 ? '' : 's'}`;
}
export function songSummary(s) {
  if (!s.steps.length) return 'empty';
  return `${s.steps.length} step${s.steps.length === 1 ? '' : 's'}${s.tempo != null ? `, ${D.TEMPO_BPM[s.tempo]} BPM` : ''}`;
}
export function memorySummary(mem) {
  const p = D.parseMemory(mem);
  const pats = p.patterns.filter((x) => x.events.length || x.length).length;
  const songs = p.songs.filter((x) => x.steps.length).length;
  return { patterns: pats, songs, percent: D.percentFree(mem), free: p.free, valid: p.valid };
}

// ------------------------------------------------------------------ the mix (each instrument's volume and tuning)
// 2100-210C volumes and 210D-2119 tunings in the unit (00-15, the PER INSTRUMENT knobs; 12 and 8 when its memory is
// cleared, 1130): outside the dump, so the editor only sets them. A note sets the instrument it plays to the volume
// of the CC 1 before it (0C41: the value / 8 once any value of 64 or more has come, else / 2) and to the tuning of
// the pitch bend before it (0C8D: 15 - MSB / 8) or of a held key 65-80; its note off ends that (0C38).
export const MIX_SIZE = 26;
export const initMix = () => Uint8Array.from({ length: MIX_SIZE }, (_, i) => (i < 13 ? 12 : 8));
const noteOff = (c, k) => [0x90 | c, k, 0];
/** The messages that set drum d's volume (0-15) on the Drumtraks: CC 1 at 127 first (the OS then reads the value / 8),
 *  the volume x 8 + 4, the drum's key, its release. */
export function volumeMessages(d, v, ch = 0) {
  const c = ch & 15, k = D.DRUMS[d].send;
  return [[0xb0 | c, 1, 127], [0xb0 | c, 1, (v & 15) * 8 + 4], [0x90 | c, k, 64], noteOff(c, k)];
}
/** The messages that set drum d's tuning (0-15): pitch bend with MSB (15 - tuning) x 8 + 4, the key, its release (which
 *  ends the bend's hold on the next notes, 0C38; no bend back to the centre: the OS would take that as tuning 07). */
export function tuningMessages(d, t, ch = 0) {
  const c = ch & 15, k = D.DRUMS[d].send;
  return [[0xe0 | c, 0, (15 - (t & 15)) * 8 + 4], [0x90 | c, k, 64], noteOff(c, k)];
}
const MIX_PARAMS = D.DRUMS.flatMap((x, d) => [
  { key: `vol${d}`, label: 'Volume', group: `CH ${x.ch}`, offset: d, min: 0, max: 15, format: (v) => pp2(v), control: 'knob',
    help: `${x.name}: PER INSTRUMENT VOLUME (00-15). Sent as CC 1 and the ${x.name} key: the Drumtraks keeps it and plays it once.`,
    send: (v, ctx) => volumeMessages(d, v, ctx?.channel) },
  { key: `tune${d}`, label: 'Tuning', group: `CH ${x.ch}`, offset: 13 + d, min: 0, max: 15, format: (v) => pp2(v), control: 'knob',
    help: `${x.name}: PER INSTRUMENT TUNING (00-15). Sent as pitch bend and the ${x.name} key: the Drumtraks keeps it and plays it once.`,
    send: (v, ctx) => tuningMessages(d, v, ctx?.channel) },
]);
const MIX_LAYOUT = [1, 2, 3, 4, 5, 6].map((ch) => ({
  group: `CH ${ch}`,
  rows: D.DRUMS.map((x, d) => [x, d]).filter(([x]) => x.ch === ch).map(([, d]) => ({ label: drumLabel(d).label, keys: [`vol${d}`, `tune${d}`] })),
}));

const MIX_FAMILY = 'sequential-drumtraks-mix';
function mixToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: 'Drumtraks mix',
    notes: D.DRUMS.map((x, i) => ({ note: x.send, name: x.name, level: d[i] / 15, coarse: 0, tuning: d[13 + i] })),
    extra: { family: MIX_FAMILY, model: MIX_FAMILY, mix: toBase64(d), match: hashBytes(d) },
  };
}
function mixFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === MIX_FAMILY && c.extra.mix) { r.mapped.push('the whole mix (same family)'); return { data: fromBase64(c.extra.mix).slice(0, MIX_SIZE), report: r }; }
  const d = base && base.length === MIX_SIZE ? Uint8Array.from(base) : initMix();
  let n = 0;
  for (const nt of c?.notes || []) {
    const k = nt?.note, drum = typeof k === 'number' ? D.drumOfKey(k) : null;
    if (drum == null) continue;
    if (typeof nt.level === 'number') { d[drum] = Math.max(0, Math.min(15, Math.round(nt.level * 15))); n++; }
  }
  if (n) r.mapped.push(`${n} drum level(s) by their MIDI keys (Table 1)`);
  if ((c?.notes || []).some((nt) => typeof nt?.note === 'number' && D.drumOfKey(nt.note) == null)) r.dropped.push('keys the Drumtraks has no drum on');
  r.dropped.push('samples, pan, filters (13 fixed sounds; only volume and tuning)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the memory object (all patterns and songs)
const MEM_FAMILY = 'sequential-drumtraks';
function memToCommon(d) {
  const s = memorySummary(d);
  return { model: COMMON_MODEL, kind: 'sequence', name: `Patterns and songs (${s.patterns} patterns, ${s.songs} songs)`, extra: { family: MEM_FAMILY, model: MEM_FAMILY, memory: toBase64(d), match: hashBytes(d) } };
}
function memFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === MEM_FAMILY && c.extra.memory) { r.mapped.push('every pattern and song (same family)'); return { data: fromBase64(c.extra.memory).slice(0, D.SIZE), report: r }; }
  r.dropped.push('patterns and songs of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length === D.SIZE ? base : D.emptyMemory()), report: tidy(r) };
}
const INFO = [
  { key: 'percent', label: 'Remaining', get: (d) => D.percentFree(d), unit: ' %', help: 'As the Drumtraks shows it (hold INC and DEC): 1 % for every 66 free bytes, 99 at most.' },
  { key: 'free', label: 'Free bytes', get: (d) => D.parseMemory(d).free, help: 'Between the last song and the first pattern: a note takes 2 bytes, a note with its own volume and tuning 3 (a cleared Drumtraks has 6578: 3289 notes).' },
  { key: 'patterns', label: 'Patterns with notes', get: (d) => memorySummary(d).patterns, help: 'Of 99 (00-98; 99 is always empty, the stop pattern).' },
  { key: 'songs', label: 'Songs built', get: (d) => memorySummary(d).songs, help: 'Of 99 (00-98; 99 is always empty, the stop song).' },
].map((p) => ({ ...p, group: 'Program memory', readOnly: true, offset: 0, size: 1, min: 0, max: 7680, set: () => {} }));

// ------------------------------------------------------------------ demo mode: a unit answering as its OS does
export function demoMemory() {
  const P = (beats, measures, hits, extra = {}) => D.encodePattern({ beats, beatNote: 1, errorCorrect: 5, swing: 0, measures, events: hits, ...extra });
  const rock = [];
  for (let m = 0; m < 2; m++) for (let e = 0; e < 8; e++) {
    const t = m * 96 + e * 12;
    rock.push({ tick: t, drum: 7, accent: e % 2 === 0 });
    if (e % 4 === 0) rock.push({ tick: t, drum: 0, accent: false });
    if (e % 4 === 2) rock.push({ tick: t, drum: 1, accent: e === 6 && m === 1 });
  }
  const fill = [0, 12, 24, 36, 48, 54, 60, 66, 72, 78, 84, 90].map((t, i) => ({ tick: t, drum: i < 4 ? 1 : i < 8 ? 3 : 4, accent: i % 4 === 0 }));
  fill.push({ tick: 0, drum: 5, accent: true, volume: 15, pitch: 8 });
  const latin = [0, 18, 36, 48, 66, 84].map((t) => ({ tick: t, drum: 11, accent: false })).concat([12, 36, 60, 84].map((t) => ({ tick: t, drum: 10, accent: false, volume: 9, pitch: 10 })));
  const pats = [P(4, 2, rock), P(4, 1, fill), P(4, 1, latin, { swing: 3 })];
  const songs = [D.encodeSong({ tempo: 26, steps: [{ kind: 'pattern', pattern: 0 }, { kind: 'pattern', pattern: 0 }, { kind: 'pattern', pattern: 1 }, { kind: 'volume', amount: -2 }, { kind: 'pattern', pattern: 0 }, { kind: 'tempo', amount: 3 }, { kind: 'pattern', pattern: 1 }] })];
  return D.buildMemory(songs, pats);
}
function simulate() {
  const st = { mem: demoMemory(), mix: initMix() };
  return {
    state: st,
    handle(b) {
      if (D.isRequest(b)) return [D.dumpFrame(st.mem)];
      if (b[0] === 0xf0 && b[1] === 0x01 && b[2] === 0x06 && b.length >= 3 + 2 * D.SIZE) {
        const m = D.decodeDump(b);
        st.mem = D.parseMemory(m).valid ? m : D.emptyMemory(); // the restart keeps only a memory that passes its check
      }
      return [];
    },
  };
}

function libraryItems(msgs) {
  return msgs.flatMap((m, i) => {
    if (!D.isDump(m)) return [];
    const data = D.decodeDump(m), s = memorySummary(data);
    return [{ key: String(i), label: `Patterns and songs: ${s.patterns} patterns, ${s.songs} songs, ${s.percent} % free`, name: '', object: 'memory', data, msgs: [m] }];
  });
}

const page = (key, label, icon, file, fn) => ({
  key, label, icon,
  view: (root, g) => {
    let v = null;
    import(file).then((m) => { v = m[fn](root, g); }).catch((err) => g.error(err, `${label} page`));
    return { destroy: () => v?.destroy?.() };
  },
});

export default {
  simulate,
  unitSetup: [
    { name: 'Received notes', value: 'on', where: 'ENTER + 5 (switches them off and on)', need: 'playing its sounds and setting the mix from here.' },
  ],
  coverage: 'Reads and sends the Drumtraks\'s whole program (its 99 patterns and 99 songs, as its program dump carries them), edits every pattern (time signature, measures, error correct, swing, every note with its accent, volume and tuning) and song (initial tempo, pattern, volume and tempo steps), sets each instrument\'s volume and tuning, plays its drums, and keeps the program in the Branch Library. Checked by running its v0.5 OS in an emulator.',
  sysex: { manufacturer: [0x01] },
  recognise: (raw) => D.isDump(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && [0x00, 0x06, 0x7f].includes(raw[2]),
  isRequest: (raw) => D.isRequest(raw),
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (D.isRequest(raw)) return 'Drumtraks program dump request';
    if (D.isDump(raw)) { const s = memorySummary(D.decodeDump(raw)); return `Drumtraks program dump: ${s.patterns} patterns, ${s.songs} songs, ${s.percent} % free`; }
    if (D.isMarker(raw)) return 'Drumtraks pattern marker (a pattern ended)';
    return null;
  },
  libraryItems,
  requests: [{ label: 'Patterns and songs (program dump)', bytes: () => D.REQUEST, needs: 'reply' }],
  fullDump: [{ label: 'Patterns and songs', bytes: () => D.REQUEST, expect: 1, timeout: 12000, seconds: 5, accept: (raw) => D.isDump(raw), entry: 'Patterns and songs' }],
  pages: [
    page('dt-patterns', 'Patterns', '▦', './seq-drumtraks-patterns.js', 'patternsPage'),
    page('dt-songs', 'Songs', '♫', './seq-drumtraks-songs.js', 'songsPage'),
  ],
  objects: [
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Patterns and songs', size: D.SIZE, init: () => D.emptyMemory(), params: INFO, cols: 4,
      name: () => '',
      notLive: true,
      request: () => D.REQUEST, match: (raw) => D.isDump(raw), decode: (raw) => D.decodeDump(raw),
      warning: () => 'The Drumtraks sends and takes all its patterns and songs at once (about 5 seconds). Edit them on the Patterns and Songs pages; Send replaces everything on the unit, which then restarts. Stop it first.',
      sendAll: { label: 'Send all patterns and songs (replaces them, the Drumtraks restarts)', build: (data) => { if (!D.parseMemory(data).valid) throw new Error('This memory would not pass the Drumtraks\'s check: it would clear itself.'); return D.dumpFrame(data); } },
      toSyx: (data) => D.dumpFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (D.isDump(m)) return D.decodeDump(m); return null; },
      toCommon: memToCommon, fromCommon: memFromCommon,
    },
    {
      key: 'mix', page: 'Instruments', icon: '◎', label: 'Instrument mix', size: MIX_SIZE, init: initMix, params: MIX_PARAMS, cols: 3, layout: MIX_LAYOUT,
      name: () => '',
      warning: () => 'The Drumtraks cannot send its mix (it is not in its program dump): the knobs start at the values of a cleared Drumtraks (volume 12, tuning 08) and set an instrument on the unit when turned, playing it once. Not while recording; received notes must be on (ENTER + 5 switches them off and on).',
      sendAll: { label: 'Set all 13 instruments', build: (data, ctx) => D.DRUMS.flatMap((_, d) => [...volumeMessages(d, data[d], ctx?.channel), ...tuningMessages(d, data[13 + d], ctx?.channel)]) },
      toCommon: mixToCommon, fromCommon: mixFromCommon,
    },
  ],
};

export const _test = { simulate, libraryItems, memToCommon, memFromCommon, mixToCommon, mixFromCommon, MIX_PARAMS };
