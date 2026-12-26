// K2000 objects <-> Head Library patches.
//
// A K2000 patch is a program with the RAM keymaps and soundblocks it uses (or one object no program
// uses), kept as the objects' exact data in native.objects. Sample audio is stored as 16-bit WAV
// files, each marked with the word range it fills ("words": [first, last]) in the sample memory of
// where it came from: a Kurzweil file's sample area, or the K2000's sample RAM.
//
// To send patches back, krzFromPatches() rebuilds a Kurzweil file in memory (objects plus a sparse
// sample area made of the WAVs), which the Disk Import page sends like a file from disk: objects
// over SysEx, audio by Sample Dump (see importer.js).

import { makePatch, toBase64, fromBase64, newId } from '../../core/mainlib/format.js';
import { categorize } from '../../core/mainlib/categories.js';
import { deviceTypes } from '../../core/mainlib/devicetypes.js';
import { writeWav } from '../../core/wav.js';
import { T, typeName } from './kurzweil-k2000-types.js';
import { Soundblock } from './kurzweil-k2000-soundblock.js';
import { programKeymaps, keymapSamples, remapKeymap, remapProgram } from './kurzweil-k2000-importer.js';
import { joinPatches, nativeObjects } from './kurzweil-k2000-join.js';
import { objectForm, idOf } from './kurzweil-k2000-model.js';
import { programSettings } from './kurzweil-k2000-programpages.js';
import { programToCommon, patchContext } from './kurzweil-k2000-translate.js';
import { SMALL_KINDS, objectSettings } from './kurzweil-k2000-smallobjects.js';
import { songSettings } from './kurzweil-k2000-song.js';

/**
 * The Head Library kind of a K2000 object: 'program', 'sample' (a soundblock), 'velocity-map', 'pressure-map',
 * 'intonation-table', 'qa-bank' (kurzweil-k2000-smallobjects.js), else the type's name ('keymap', 'setup', 'effect', 'song'...).
 */
export function objectKind(type) {
  if (type === T.PROGRAM) return 'program';
  if (type === T.SOUNDBLOCK) return 'sample';
  return SMALL_KINDS[type] || typeName(type).toLowerCase();
}

/** A song's settings for its patch (an unreadable song: none). */
function songSettingsOf(data) {
  try { return songSettings(data); } catch { return {}; }
}

/**
 * A Head Library patch from K2000 objects.
 * objs: [{type, id, name, data}] (the first is the program, or the lone object);
 * samples: [{id, file, name, rate, soundblock, words}] already added to `stored` by the caller.
 * A program's settings are listed parameter by parameter as the Program Editor shows them
 * (kurzweil-k2000-programpages.js), and it gets the shared model (kurzweil-k2000-translate.js).
 */
export function k2000Patch(entry, { name, kind, file = '', slot = '', objs, samples = [], note = '' }) {
  const main = objs[0];
  const keymaps = objs.filter((o) => o.type === T.KEYMAP).map((o) => `${o.id} ${o.name}`);
  const blocks = objs.filter((o) => o.type === T.SOUNDBLOCK).map((o) => `${o.id} ${o.name}`);
  const program = kind === 'program' && main.type === T.PROGRAM;
  const ctx = program ? patchContext(objs, samples) : null;
  let pages = {};
  let common = null;
  if (program) {
    try { pages = programSettings(main.data, ctx.names); } catch { /* unreadable program: objects only */ }
    try { common = programToCommon(main.data, ctx); } catch { /* no translation */ }
  }
  const settings = kind === 'program'
    ? {
      ...pages,
      Program: { Name: name, ID: String(main.id), ...(note ? { Note: note } : {}), ...(pages.Program || {}) },
      Keymaps: Object.fromEntries(keymaps.map((k, i) => [`Keymap ${i + 1}`, k])),
      Samples: Object.fromEntries(blocks.map((k, i) => [`Soundblock ${i + 1}`, k])),
    }
    : {
      // velocity / pressure maps, intonation tables and Quick Access banks: their values as the K2000 shows them
      ...(SMALL_KINDS[main.type] && kind === SMALL_KINDS[main.type] ? objectSettings(main.type, main.data) : {}),
      // songs: the EditSong pages' settings, each track's channel and events, the arrangement (kurzweil-k2000-song.js)
      ...(main.type === T.SONG ? songSettingsOf(main.data) : {}),
      Object: { Type: typeName(main.type), ID: String(main.id), Size: `${main.data.length} bytes`, ...(note ? { Note: note } : {}) },
    };
  return makePatch({
    name, kind,
    device: { id: entry.id, maker: entry.maker, model: entry.model, types: deviceTypes(entry) },
    category: categorize(name),
    source: { file, slot },
    settings,
    native: { object: 'krz', ids: 'shown', objects: objs.map((o) => ({ type: o.type, id: o.id, name: o.name, data: toBase64(o.data) })) },
    ...(common ? { common } : {}),
    samples,
  });
}

/**
 * A K2000 program translated from another instrument's Head Library patch, as a patch krzFromPatches
 * takes (the program object only: its keymaps are the K2000's ROM ones). data: the program bytes
 * (kurzweil-k2000-translate.js programFromCommon); id: the program ID it is offered at on the Disk Import page.
 */
export function translatedK2000Patch(entry, patch, data, id) {
  const name = String(patch.name || 'Translated').slice(0, 16);
  return k2000Patch(entry, {
    name, kind: 'program', file: patch.source?.file || '', slot: `Program ${id}`,
    objs: [{ type: T.PROGRAM, id, name, data }], note: `Translated from ${patch.device?.model || patch.device?.id || 'another instrument'}`,
  });
}

/** A sample entry and its file: {ref (for patch.samples), file ({id, bytes, info})}. */
export function k2000Sample(pcm, { rate, name, soundblock, lo, source = '', loop = null }) {
  const id = newId();
  const hi = lo + pcm.length - 1;
  return {
    ref: { id, file: `samples/${id}.wav`, name, rate, soundblock, words: [lo, hi] },
    file: { id, bytes: new Uint8Array(writeWav([pcm], rate, loop)), info: { name, rate, soundblock, words: [lo, hi], source } },
  };
}

const TYPES = { program: T.PROGRAM, keymap: T.KEYMAP, 'velocity-map': T.VELMAP, 'pressure-map': T.PRESSMAP, 'intonation-table': T.INTONATION, 'qa-bank': T.QABANK };
/** The objects of a patch: one saved on an editor page has its object only, as the editor keeps it. */
export function patchObjects(p) {
  const n = p.native || {}, type = TYPES[n.object];
  if (n.objects || !n.bytes || !type) return nativeObjects(p);
  const d = fromBase64(n.bytes);
  return [{ type, id: idOf(d) || 200, name: p.name, data: objectForm(type, d) }];
}

/** A Kurzweil file in memory, as readKrz() returns it, from Head Library K2000 patches (join.js). getSample(id) -> {bytes} | null. */
export const krzFromPatches = (patches, getSample, name = 'Head Library') => joinPatches(patches, getSample, name, {
  objectsOf: patchObjects,
  order: [T.KEYMAP, T.PROGRAM],
  follow: (o, to) => (o.type === T.KEYMAP ? remapKeymap : remapProgram)(o.data, to),
  followed: new Set([T.SOUNDBLOCK, T.KEYMAP, T.PROGRAM]),
  loose: new Set([T.SETUP, T.SONG, T.QABANK]),
  typeText: typeName,
});

/**
 * A program on the K2000 with the RAM keymaps and soundblocks it uses, as a Head Library patch.
 * receive(soundblockId, headerIndex, label) -> {samples (Int16Array), sampleRate, loop...} | null
 * downloads audio by Sample Dump (slow); without it the patch keeps the objects only.
 * Returns {patch, samples: [{id, bytes, info}]}.
 */
export async function programFromK2000(client, entry, id, { receive = null, onStep = () => {} } = {}) {
  onStep(`Program ${id}`);
  const prog = await client.fetchObject(T.PROGRAM, id);
  const objs = [{ type: T.PROGRAM, id, name: prog.name, data: prog.data }];
  const refs = [];
  const files = [];
  const romRefs = [];
  for (const kid of programKeymaps(prog.data)) {
    let km;
    try { km = await client.fetchObject(T.KEYMAP, kid); } catch { continue; }
    if (!km.inRam) { romRefs.push(`keymap ${kid}`); continue; }
    onStep(`Keymap ${kid} ${km.name}`);
    objs.push({ type: T.KEYMAP, id: kid, name: km.name, data: km.data });
    for (const sid of keymapSamples(km.data)) {
      if (objs.some((o) => o.type === T.SOUNDBLOCK && o.id === sid)) continue;
      let sb;
      try { sb = await client.fetchObject(T.SOUNDBLOCK, sid); } catch { continue; }
      if (!sb.inRam) { romRefs.push(`sample ${sid}`); continue; }
      objs.push({ type: T.SOUNDBLOCK, id: sid, name: sb.name, data: sb.data });
      if (!receive) continue;
      const block = new Soundblock(sb.data, { id: sid, name: sb.name });
      for (const hd of block.headers.filter((x) => x.inRam && x.end >= x.start)) {
        const r = await receive(sid, hd.index, `${sb.name} ${hd.index + 1}/${block.headers.length}`);
        if (!r?.samples?.length) continue;
        const s = k2000Sample(r.samples, {
          rate: r.sampleRate || hd.rate || 44100, name: `${sb.name}${block.headers.length > 1 ? ` ${hd.index + 1}` : ''}`, soundblock: sid,
          lo: hd.start, source: `K2000 soundblock ${sid}`, loop: r.loop ? { start: r.loopStart, end: r.loopEnd } : null,
        });
        refs.push(s.ref);
        files.push(s.file);
      }
    }
  }
  const ramBlocks = objs.filter((o) => o.type === T.SOUNDBLOCK).length;
  const note = [
    romRefs.length ? `Uses ROM ${romRefs.join(', ')} (on every K2000)` : '',
    ramBlocks && !receive ? 'RAM sample audio not included' : '',
  ].filter(Boolean).join('; ');
  const patch = k2000Patch(entry, { name: prog.name, kind: 'program', file: 'K2000', slot: `Program ${id}`, objs, samples: refs, note });
  return { patch, samples: files };
}
