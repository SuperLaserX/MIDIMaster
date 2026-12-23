// Sequential Circuits TOM (Model 420, 1985): 8 sampled drums (two 32 KB sound ROMs) and up to 7 more from a 260-series
// cartridge on four voices, each with its own tuning (32 steps), volume (8) and pan (left, centre, right), reverse,
// 100 patterns and 100 songs in 8 KB of battery-backed RAM (up to 32 KB with Model 871 chips), MIDI. OS v1.6 (16 KB,
// Z80; the last OS, Tauntek's revision of 1.5 for the TOM16 cartridge) is followed; no owner's manual or MIDIGUIDE is
// online, so the names are the panel's and the display's. docs/devices/seq-tom.md.
//
// Over MIDI the TOM sends and takes its whole program (every pattern and song: `F0 01 00` asks, `F0 01 0E <the
// memory in use as nibbles> F7` answers or loads; a load restarts it), plays its sounds from notes (keys 35-60; 65-96
// held set the tuning; 61 reverse and 62-64 pan with Option 8), keeps the velocity (Option 2), CC 1 and pitch bend
// as the volume and tuning of the sound the next note plays (its instrument settings), selects patterns (program
// change, Option 4) and songs (Song Select), runs from MIDI Start / Clock / Stop (Control 8 at MIDI), sends its hits,
// Start / Clock / Stop and a Pattern Marker (`F0 01 7F F7`) at each pattern's end. The instrument settings, the MIDI
// channel and options are not in the dump.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { padLabel } from './drum-pads.js';
import * as D from './seq-tom-data.js';

export * from './seq-tom-data.js';

/** A sound named as the panel's pads name it (drum-pads.js), its MIDI keys in the tooltip. */
export function soundLabel(s) {
  const x = D.SOUNDS[s];
  const l = padLabel(x.pad, x.type || '', '');
  const where = x.trigger ? 'the Claps pad with CARTRIDGE lit' : x.cart ? `pad ${s - 7} with CARTRIDGE lit` : `pad ${s + 1}`;
  return { ...l, text: `${l.label} (${where}; MIDI key${x.keys.length > 1 ? 's' : ''} ${x.keys.join(', ')})` };
}
const pp2 = D.pp2;
/** RAM installed, as the device settings keep it (8 KB from the factory). */
export const ramOf = (ctx) => (D.RAM[ctx?.settings?.tomRamKB] ? ctx.settings.tomRamKB : 8);

// ------------------------------------------------------------------ summaries
export function patternSummary(p) {
  if (p.empty) return 'empty';
  return `${p.beats}/${Number(D.BEAT_NOTES[p.beatNote])}, ${p.measures} meas., ${p.events.length} note${p.events.length === 1 ? '' : 's'}`;
}
export function songSummary(s) {
  if (s.empty) return 'empty';
  return `${s.steps.length} step${s.steps.length === 1 ? '' : 's'}${s.tempoOn ? `, ${s.tempo} BPM` : ''}`;
}
export function memorySummary(mem, kb = 8) {
  const p = D.parseMemory(mem);
  return { patterns: p.patterns.filter((x) => !x.empty).length, songs: p.songs.filter((x) => !x.empty).length, percent: D.percentFree(mem, kb), free: D.freeBytes(mem, kb), valid: p.valid, fits: D.fits(mem, kb), bytes: mem.length };
}

// ------------------------------------------------------------------ the instrument settings (82A4-82C3)
// Two bytes a sound (0-15): pp000000 (pan) and ttttt vvv (tuning, volume), C0 85 (centre, 16, 05) when the TOM
// powers on (08AA, unless FUNCTION up and down are held) - below the dump, so the editor only sets them. A note sets
// the sound it plays to the pan of a pan key before it (62-64, Option 8), the tuning of the pitch bend before it
// (23FE: MSB / 4) and the volume of its velocity (2367, Option 2 on: 1-7) or of the CC 1 before it (2416, with
// Option 2 off: 0-7); the next note no longer (232C).
export const MIX_SIZE = 32;
export const MIX_SOUNDS = 15; // 0-14 (15, the Trigger Out, has no settings of its own)
export const initMix = () => Uint8Array.from({ length: MIX_SIZE }, (_, i) => (i & 1 ? 0x85 : 0xc0));
export const mixOf = (d, s) => ({ pan: d[2 * s] >> 6 || 3, tuning: d[2 * s + 1] >> 3, volume: d[2 * s + 1] & 7 });
/** The velocity that gives volume v (1-7) with Option 2 on (2367: velocity / 16 + 1, 7 at most). */
export const velocityOf = (v) => (v > 0 ? 16 * (v - 1) + 8 : 1);
/**
 * The messages that set sound s to pan / tuning / volume on the TOM (MIDI mode 1 or 3, channel ch) and play it once:
 * CC 1 at 127 then at 16 v - 8 (the volume with Option 2 off; the 127 makes the OS read later values / 16, 2435),
 * pitch bend with MSB 4 t + 2 (the tuning), the pan key (62 / 63 / 64), the sound's key at the velocity of its
 * volume (with Option 2 on), the releases. Volume 0 needs Option 2 off (a velocity gives 1-7).
 */
export function soundMessages(s, m, ch = 0) {
  const c = ch & 15, k = D.SOUNDS[s].key, pk = D.PAN_KEYS[m.pan] ?? 63;
  return [[0xb0 | c, 1, 127], [0xb0 | c, 1, Math.max(0, 16 * (m.volume & 7) - 8)], [0xe0 | c, 0, ((m.tuning & 31) << 2) | 2],
    [0x90 | c, pk, 64], [0x80 | c, pk, 0], [0x90 | c, k, velocityOf(m.volume & 7)], [0x80 | c, k, 0]];
}
const MIX_PARAMS = Array.from({ length: MIX_SOUNDS }, (_, s) => {
  const name = soundLabel(s).label, group = D.SOUNDS[s].cart ? 'Cartridge' : 'Internal';
  const send = (_, ctx, data) => soundMessages(s, mixOf(data, s), ctx?.channel);
  return [
    { key: `tune${s}`, label: 'Tuning', group, offset: 2 * s + 1, shift: 3, bits: 5, min: 0, max: 31, format: (v) => pp2(v), control: 'knob',
      help: `${name}: Instrument Tuning (Control 1, "T 16"): 00-31. Sent as pitch bend and the ${name} key, which plays it once.`, send },
    { key: `vol${s}`, label: 'Volume', group, offset: 2 * s + 1, bits: 3, min: 0, max: 7, format: (v) => pp2(v), control: 'knob',
      help: `${name}: Instrument Volume (Control 2, "U 05"): 00-07. Sent as the key's velocity (and CC 1): 00 needs Option 2 off (Control 13).`, send },
    { key: `pan${s}`, label: 'Pan', group, offset: 2 * s, shift: 6, bits: 2, options: D.PAN.map(([v, t]) => [v, `${t} (${D.PAN_NAME[v]})`]),
      help: `${name}: Instrument Pan (Control 3, "P  C"). Sent as key 62 / 63 / 64 before the ${name} key (Option 8 on).`, send },
  ];
}).flat();
const MIX_LAYOUT = ['Internal', 'Cartridge'].map((group) => ({
  group,
  rows: D.SOUNDS.slice(0, MIX_SOUNDS).map((x, s) => [x, s]).filter(([x]) => (group === 'Cartridge') === !!x.cart).map(([, s]) => ({ label: soundLabel(s).label, keys: [`tune${s}`, `vol${s}`, `pan${s}`] })),
}));

const MIX_FAMILY = 'sequential-tom-mix';
function mixToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: 'TOM instruments',
    notes: D.SOUNDS.slice(0, MIX_SOUNDS).map((x, s) => { const m = mixOf(d, s); return { note: x.key, name: soundLabel(s).label, level: m.volume / 7, coarse: 0, tuning: m.tuning, pan: m.pan === 1 ? -1 : m.pan === 2 ? 1 : 0 }; }),
    extra: { family: MIX_FAMILY, model: MIX_FAMILY, mix: toBase64(d), match: hashBytes(d) },
  };
}
function mixFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === MIX_FAMILY && c.extra.mix) { r.mapped.push('every instrument setting (same family)'); return { data: fromBase64(c.extra.mix).slice(0, MIX_SIZE), report: r }; }
  const d = base && base.length === MIX_SIZE ? Uint8Array.from(base) : initMix();
  let n = 0, pans = 0;
  for (const nt of c?.notes || []) {
    const s = typeof nt?.note === 'number' ? D.soundOfKey(nt.note) : null;
    if (s == null || s >= MIX_SOUNDS) continue;
    if (typeof nt.level === 'number') { d[2 * s + 1] = (d[2 * s + 1] & 0xf8) | Math.max(0, Math.min(7, Math.round(nt.level * 7))); n++; }
    if (typeof nt.pan === 'number') { d[2 * s] = (nt.pan < -0.33 ? 1 : nt.pan > 0.33 ? 2 : 3) << 6; pans++; }
  }
  if (n) r.mapped.push(`${n} instrument volume(s) by their MIDI keys`);
  if (pans) r.approximated.push(`${pans} pan position(s) to left, centre or right`);
  if ((c?.notes || []).some((nt) => typeof nt?.note === 'number' && D.soundOfKey(nt.note) == null)) r.dropped.push('keys the TOM has no sound on');
  r.dropped.push('samples, filters, tunings of other models (the TOM\'s 32 tuning steps are its own)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the memory object (all patterns and songs)
const MEM_FAMILY = 'sequential-tom';
function memToCommon(d) {
  const s = memorySummary(d);
  return { model: COMMON_MODEL, kind: 'sequence', name: `Patterns and songs (${s.patterns} patterns, ${s.songs} songs)`, extra: { family: MEM_FAMILY, model: MEM_FAMILY, memory: toBase64(d), match: hashBytes(d) } };
}
function memFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === MEM_FAMILY && c.extra.memory) { r.mapped.push('every pattern and song (same family)'); return { data: fromBase64(c.extra.memory), report: r }; }
  r.dropped.push('patterns and songs of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length >= D.HEAD ? base : D.emptyMemory()), report: tidy(r) };
}
// read-only facts about the memory, shown as text (a one-item list: the RAM size comes from the device settings)
const info = (key, label, get, help) => ({
  key, label, help, group: 'Program memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']],
  dynamic: (d, ctx) => ({ options: [[0, String(get(d, ramOf(ctx)))]] }),
});
const INFO = [
  info('percent', 'Remaining', (d, kb) => `${D.percentFree(d, kb)} %`, 'As the TOM shows it (Control 5, Memory Status, page 1).'),
  info('free', 'Free bytes', (d, kb) => D.freeBytes(d, kb), 'Room left in the RAM chosen on the Patterns page (8 KB from the factory): a note takes 3 bytes, 4 after a gap of 256 ticks or more.'),
  info('bytes', 'Memory in use', (d) => `${d.length} bytes`, 'What the program dump carries: 82DC up to the end pointer (602 bytes when cleared).'),
  info('patterns', 'Patterns used', (d) => memorySummary(d).patterns, 'Of 100 (00-99).'),
  info('songs', 'Songs used', (d) => memorySummary(d).songs, 'Of 100 (00-99).'),
];

// ------------------------------------------------------------------ demo mode: a unit answering as its OS does
export function demoMemory() {
  const ev = (tick, sound, extra = {}) => ({ tick, sound, pan: 3, tuning: 16, volume: 5, improv: false, reverse: false, ...extra });
  const rock = [];
  for (let m = 0; m < 2; m++) for (let e = 0; e < 8; e++) {
    const t = m * 96 + e * 12;
    rock.push(ev(t, 5, { volume: e % 2 ? 3 : 5 }));
    if (e % 4 === 0) rock.push(ev(t, 0, { volume: 7 }));
    if (e % 4 === 2) rock.push(ev(t, 1, { volume: 6 }));
  }
  const fill = [0, 12, 24, 36, 48, 54, 60, 66, 72, 78, 84, 90].map((t, i) => ev(t, i < 4 ? 1 : i < 8 ? 2 : 3, { tuning: 12 + i, pan: i < 6 ? 1 : 2 }));
  fill.push(ev(0, 6, { volume: 7 }));
  const latin = [0, 18, 36, 48, 66, 84].map((t) => ev(t, 7, { volume: 4, pan: 2 })).concat([12, 36, 60, 84].map((t) => ev(t, 4, { reverse: true, improv: true, pan: 1 })));
  const P = (measures, events, extra = {}) => D.encodePattern({ beats: 4, beatNote: 1, measures, improv: 50, stack: false, events, ...extra });
  const pats = [P(2, rock), P(1, fill), P(1, latin, { improv: 30, stack: true })];
  const songs = [D.encodeSong({ tempo: 112, tempoOn: true, human: 10, steps: [{ kind: 'repeat' }, { kind: 'pattern', n: 0 }, { kind: 'endRepeat', n: 2 }, { kind: 'pattern', n: 1 }, { kind: 'volume', n: 2, softer: true }, { kind: 'pattern', n: 2 }, { kind: 'tempo', n: 3 }, { kind: 'pattern', n: 1 }] })];
  return D.buildMemory(songs, pats);
}
function simulate() {
  const st = { mem: demoMemory(), mix: initMix() };
  return {
    state: st,
    handle(b) {
      if (D.isRequest(b)) return [D.dumpFrame(st.mem)];
      if (D.isDump(b)) {
        const m = D.decodeDump(b);
        st.mem = D.parseMemory(m).kept && D.fits(m) ? m : D.emptyMemory(); // the restart keeps only a memory that passes its check
      }
      return [];
    },
  };
}

function libraryItems(msgs) {
  return msgs.flatMap((m, i) => {
    if (!D.isDump(m)) return [];
    const data = D.decodeDump(m), s = memorySummary(data);
    return [{ key: String(i), label: `Patterns and songs: ${s.patterns} patterns, ${s.songs} songs, ${s.bytes} bytes`, name: '', object: 'memory', data, msgs: [m] }];
  });
}

/** Why a memory cannot go to the TOM (null: it can). */
export function sendProblem(mem, kb = 8) {
  const p = D.parseMemory(mem);
  if (!p.valid) return 'This memory would not pass the TOM\'s own check: it would clear itself.';
  if (!D.fits(mem, kb)) return `It needs ${mem.length} bytes from 82DC: more than ${kb} KB of RAM holds (choose the RAM on the Patterns page).`;
  return null;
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
    { name: 'MIDI Mode', value: '1 or 3', where: 'CONTROL, then Function Select down to MIDI Mode', need: 'playing its sounds and setting the mix from here.' },
    { name: 'Option 8', value: 'on', where: 'CONTROL, then Function Select down to MIDI Options', need: 'setting the pan of a sound.' },
    { name: 'Option 2', value: 'off', where: 'CONTROL, then Function Select down to MIDI Options', need: 'setting a sound to volume 00.' },
  ],
  coverage: 'Reads and sends the TOM\'s whole program (its 100 patterns and 100 songs, as its program dump carries them), edits every pattern (time signature, measures, improv, stack, every note with its sound, pan, tuning, volume, reverse and improv) and song (initial tempo, human factor, patterns, sub songs, repeats, tempo and volume changes), sets each instrument\'s tuning, volume and pan, plays its sounds, and keeps the program in the Branch Library. Checked by running its v1.6 OS in an emulator.',
  sysex: { manufacturer: [0x01] },
  recognise: (raw) => D.isDump(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && [0x00, 0x0e, 0x7f].includes(raw[2]),
  isRequest: (raw) => D.isRequest(raw),
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (D.isRequest(raw)) return 'TOM program dump request';
    if (D.isDump(raw)) { const s = memorySummary(D.decodeDump(raw)); return `TOM program dump: ${s.patterns} patterns, ${s.songs} songs, ${s.bytes} bytes`; }
    if (D.isMarker(raw)) return 'TOM pattern marker (a pattern ended)';
    return null;
  },
  libraryItems,
  requests: [{ label: 'Patterns and songs (program dump)', bytes: () => D.REQUEST, needs: 'reply' }],
  fullDump: [{ label: 'Patterns and songs', bytes: () => D.REQUEST, expect: 1, timeout: 15000, seconds: 3, accept: (raw) => D.isDump(raw), entry: 'Patterns and songs' }],
  pages: [
    page('tom-patterns', 'Patterns', '▦', './seq-tom-patterns.js', 'patternsPage'),
    page('tom-songs', 'Songs', '♫', './seq-tom-songs.js', 'songsPage'),
  ],
  objects: [
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Patterns and songs', init: () => D.emptyMemory(), params: INFO, cols: 5,
      name: () => '',
      notLive: true,
      request: () => D.REQUEST, match: (raw) => D.isDump(raw), decode: (raw) => D.decodeDump(raw),
      warning: () => 'The TOM sends and takes all its patterns and songs at once (a few seconds). Edit them on the Patterns and Songs pages; Send replaces everything on the unit, which then restarts. Stop it first.',
      sendAll: { label: 'Send all patterns and songs (replaces them, the TOM restarts)', build: (data, ctx) => { const why = sendProblem(data, ramOf(ctx)); if (why) throw new Error(why); return D.dumpFrame(data); } },
      toSyx: (data) => D.dumpFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (D.isDump(m)) return D.decodeDump(m); return null; },
      toCommon: memToCommon, fromCommon: memFromCommon,
    },
    {
      key: 'mix', page: 'Instruments', icon: '◎', label: 'Instrument settings', size: MIX_SIZE, init: initMix, params: MIX_PARAMS, cols: 3, layout: MIX_LAYOUT,
      name: () => '',
      warning: () => 'The TOM cannot send its instrument settings (they are not in its program dump) and sets them back to tuning 16, volume 05, centre when it powers on. A change here sets that sound on the unit and plays it once (MIDI mode 1 or 3). Pan needs Option 8 on, volume 00 Option 2 off (Control 13).',
      sendAll: { label: 'Set all 15 instruments', build: (data, ctx) => Array.from({ length: MIX_SOUNDS }, (_, s) => soundMessages(s, mixOf(data, s), ctx?.channel)).flat() },
      toCommon: mixToCommon, fromCommon: mixFromCommon,
    },
  ],
};

export const _test = { simulate, libraryItems, memToCommon, memFromCommon, mixToCommon, mixFromCommon, MIX_PARAMS };
