// Drum tracks of K2000 songs (docs/devices/kurzweil-k2000.md, "Song events"): which tracks play a drum kit, and what
// each key of the track's program plays, so the Songs page shows a drum track as a drum grid named like the unit's
// sounds (e.g. "C2 14in Dry Tom") and a melodic one as a piano roll.
//
// A track's program follows the OS's own rule (song.js trackProgram: the track's first bank select and program
// change, else the Master table's program of its channel). What a key plays comes from the program's layers (key
// range, KeyMap 1 and the KEYMAP page's Xpose) and the keymap's sound at key + Xpose (the sample's name in its
// soundblock, else the soundblock's, else the keymap's name): Kurzweil kits give each layer another drum of one drum
// keymap by its Xpose. From the setup ROM's objects (romdrums.js) or from RAM objects read from the K2000.
//
// A track is a drum track when:
//   - its DrumTrack switch is on (EditSong COMMON), or
//   - at least 3 of 4 of its notes fall on kit keys of its program, or, with no notes, the program is a kit (most of
//     its keys are kit keys). A kit key: a key played by a layer of a kit keymap (5 sounds or more), or by a narrow
//     layer (12 keys or fewer) of a program of more than 3 layers (the OS's drum programs: byte 2, the layer count,
//     above 3), or by any layer of such a program when most of its layers are narrow (Preview Drums' wide kick).
//     Touch Orchestra and Orch Hit are drum programs to the OS but their wide layers play one sound each: they stay
//     melodic.
//
//   drumSource({ rom, programs, keymaps, soundblocks }) -> source
//     rom: use the ROM tables for IDs 1-199 (default true); programs / keymaps / soundblocks: { id: data } of RAM
//     objects (or ROM objects read from a unit whose ROM differs)
//   keySounds(source, programId) -> { program, layers, keys: Map(note -> { name, kit }) } | null
//   trackDrums(source, { program, notes, drumBit }) -> { drum, why, map: [{ note, label, sound }] }
//   songDrumTracks(data, source, { master }) -> [{ track, program, drum, why, map }] for tracks 1-16
//   KIT_SOUNDS (5), NARROW (12)

import { ROM_PROGRAM_LAYERS, ROM_KEYMAP_SOUNDS, ROM_SOUND_NAMES, ROM_SAMPLES } from './kurzweil-k2000-romdrums.js';
import { ROM_KEYMAPS } from './kurzweil-k2000-romkeymaps.js';
import { ROM_PROGRAMS } from './kurzweil-k2000-romobjects.js';
import { Program } from './kurzweil-k2000-program.js';
import { Keymap } from './kurzweil-k2000-keymap.js';
import { Soundblock } from './kurzweil-k2000-soundblock.js';
import { songEvents, commonOffset, trackProgram, readField, TRACK_FIELDS, TRACKS } from './kurzweil-k2000-song.js';

export const KIT_SOUNDS = 5;
export const NARROW = 12;

const asData = (x) => (x?.data ? x.data : x);
const nameOf = (x, fb) => (x?.name ? String(x.name).trim() : fb);

/** Where program layers and keymap sounds come from (see the header). */
export function drumSource({ rom = true, programs = {}, keymaps = {}, soundblocks = {} } = {}) {
  const cache = { layers: new Map(), sounds: new Map(), samples: new Map() };
  const sample = (id) => {
    if (cache.samples.has(id)) return cache.samples.get(id);
    let out = null;
    if (soundblocks[id]) {
      try {
        const sb = new Soundblock(asData(soundblocks[id]), { id });
        out = { base: sb.baseId, name: nameOf(soundblocks[id], `Sample ${id}`), subs: sb.headers.map((x) => x.subName.trim()) };
      } catch { out = null; }
    } else if (rom && ROM_SAMPLES[id]) {
      const [base, name, subs = []] = ROM_SAMPLES[id];
      out = { base, name, subs };
    }
    cache.samples.set(id, out);
    return out;
  };
  const src = {
    /** [[lo, hi, keymap, xpose]] of a program, or null (unknown). */
    layers(id) {
      if (cache.layers.has(id)) return cache.layers.get(id);
      let out = null;
      if (programs[id]) {
        try {
          const p = new Program(asData(programs[id]), { id });
          out = p.layers.map((_, i) => p.layerSummary(i)).filter(Boolean).map((l) => [l.loKey, l.hiKey, l.keymap, l.xpose ?? 0]);
        } catch { out = null; }
      } else if (rom && ROM_PROGRAM_LAYERS[id]) out = ROM_PROGRAM_LAYERS[id];
      cache.layers.set(id, out);
      return out;
    },
    /** [[lo, hi, name]] a keymap plays at level mf (one entry: one sound), or null (unknown). */
    sounds(km) {
      if (cache.sounds.has(km)) return cache.sounds.get(km);
      let out = null;
      if (keymaps[km]) {
        try {
          const k = new Keymap(asData(keymaps[km]), { id: km });
          const kname = nameOf(keymaps[km], `Keymap ${km}`);
          const runs = [];
          for (const z of k.zones(4)) {
            const s = z.sampleId ? sample(z.sampleId) : null;
            const sub = z.subSample != null && s ? s.subs[z.subSample - s.base] : '';
            const name = sub || s?.name || kname;
            const lo = Math.max(0, Math.round(z.lo)), hi = Math.min(127, Math.round(z.hi));
            const last = runs.at(-1);
            if (last && last[2] === name && last[1] >= lo - 1) last[1] = Math.max(last[1], hi);
            else runs.push([lo, hi, name]);
          }
          out = runs;
        } catch { out = null; }
      } else if (rom && ROM_KEYMAP_SOUNDS[km]) out = ROM_KEYMAP_SOUNDS[km].map(([a, b, i]) => [a, b, ROM_SOUND_NAMES[i]]);
      else if (rom && ROM_KEYMAPS[km]) out = [[0, 127, ROM_KEYMAPS[km]]];
      cache.sounds.set(km, out);
      return out;
    },
    keymapName(km) { return keymaps[km] ? nameOf(keymaps[km], `Keymap ${km}`) : ROM_KEYMAPS[km] ?? `Keymap ${km}`; },
    programName(id) { return programs[id] ? nameOf(programs[id], `Program ${id}`) : rom ? ROM_PROGRAMS[id] ?? null : null; },
  };
  return src;
}

/** What each key of a program plays: { program, layers, keys: Map(note -> { name, kit }) }, or null (unknown). */
export function keySounds(src, id) {
  const layers = id ? src.layers(id) : null;
  if (!layers?.length) return null;
  const many = layers.length > 3;
  // a program of many layers, most of them narrow, is a kit: all its layers play drums
  const kitProgram = many && layers.filter(([lo, hi]) => hi - lo + 1 <= NARROW).length * 2 >= layers.length;
  const keys = new Map();
  for (const [lo, hi, km, xp = 0] of layers) {
    const sounds = km ? src.sounds(km) : null;
    const kitMap = !!sounds && new Set(sounds.map((s) => s[2])).size >= KIT_SOUNDS;
    const narrow = many && hi - lo + 1 <= NARROW;
    for (let k = Math.max(0, lo); k <= Math.min(127, hi); k++) {
      const at = Math.max(0, Math.min(127, k + xp)); // the KEYMAP page's Xpose picks another key of the keymap
      const s = sounds?.find(([a, b]) => at >= a && at <= b);
      const name = s ? s[2] : km ? src.keymapName(km) : '';
      const cur = keys.get(k) ?? { names: [], kit: false };
      if (name && !cur.names.includes(name)) cur.names.push(name);
      cur.kit ||= kitMap || narrow || kitProgram;
      keys.set(k, cur);
    }
  }
  const out = new Map([...keys].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, { name: v.names.join(' + '), kit: v.kit }]));
  return { program: id, layers, keys: out };
}

/** Is a track a drum track, and its rows (see the header). */
export function trackDrums(src, { program, notes = [], drumBit = false } = {}) {
  const ks = keySounds(src, program);
  const pname = program ? src.programName(program) : null;
  const label = program ? `${program}${pname ? ` ${pname}` : ''}` : '';
  let drum = false, why = '';
  if (drumBit) { drum = true; why = 'DrumTrack is on'; }
  if (ks) {
    const onKit = notes.filter((n) => ks.keys.get(n)?.kit).length;
    const kitKeys = [...ks.keys.values()].filter((v) => v.kit).length;
    if (!drum) {
      if (notes.length) { drum = onKit * 4 >= notes.length * 3; why = drum ? `${onKit} of ${notes.length} notes play kit sounds of ${label}` : ''; }
      else { drum = kitKeys * 2 > ks.keys.size; why = drum ? `${label} plays a kit` : ''; }
    }
  }
  if (!drum) return { drum, why: ks ? `${label}: melodic` : program ? `${label}: its layers are not known here` : 'No program found', map: [], label };
  // rows: the notes the track plays and the first key of each sound of the kit
  const rows = new Map();
  const add = (note) => { if (!rows.has(note)) { const nm = ks?.keys.get(note)?.name ?? ''; rows.set(note, { note, label: nm, sound: nm }); } };
  notes.forEach(add);
  if (ks) {
    // each run of keys playing one sound: its first key (a wide run, e.g. a kick on every key below C2: its top key)
    const runs = [];
    for (const [k, v] of ks.keys) {
      if (!v.kit || !v.name) continue;
      const last = runs.at(-1);
      if (last && last.name === v.name && last.hi === k - 1) last.hi = k; else runs.push({ lo: k, hi: k, name: v.name });
    }
    for (const r of runs) add(r.hi - r.lo + 1 > NARROW ? r.hi : r.lo);
  }
  return { drum, why, label, map: [...rows.values()].sort((a, b) => a.note - b.note) };
}

/** Each track's program and drum verdict (tracks 1-16). master: the Master table (for a track without a program change). */
export function songDrumTracks(data, src, { master = null } = {}) {
  const c = commonOffset(data);
  const notes = Array.from({ length: TRACKS }, () => []);
  for (const e of songEvents(data)) if (e.track && (e.status & 0xf0) === 0x90 && e.data[1]) notes[e.track - 1].push(e.data[0]);
  const out = [];
  for (let t = 1; t <= TRACKS; t++) {
    const bit = c >= 0 ? !!readField(data, TRACK_FIELDS[0], { track: t }) : false;
    const channel = c >= 0 ? data[c + 8 + t - 1] || t : t;
    const program = trackProgram(data, t, { master, channel });
    out.push({ track: t, channel, program, ...trackDrums(src, { program, notes: notes[t - 1], drumBit: bit }) });
  }
  return out;
}
