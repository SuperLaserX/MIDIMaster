// Head Library import of K2500, K2600 and K2661 material: which Kurzweil a set of objects belongs to, and its patches.
//
// The K2000, K2500, K2600 and K2661 share their messages and files. What a K2000 cannot hold never goes to it; anything else goes to
// the unit the user names, then by the file's extension, else to the K2000. The K2661 writes the K2600's files and holds the
// same objects, so its material goes to the K2600 unless the user names the K2661, whose editor also loads the K2600's patches.

import { getDevice, loadDef } from '../registry.js';
import { Program } from '../kurzweil-k2000/model/program.js';
import { readAudio } from '../kurzweil-k2000/disk/krz.js';
import { fileObjects, describe, libraryPatches, sampleFile } from './kurzweil-k2500-files.js';
import { T, readObject, layersOf, tripleAt } from './kurzweil-k2500-model.js';

const K2500 = 'kurzweil-k2500', K2600 = 'kurzweil-k2600', K2661 = 'kurzweil-k2661', OWN = [K2500, K2600, K2661];
const KDFX = new Set([0x68, 0x69, 0x78, 0x79, 0x7a]); // program segments of KDFX and KB3

/** 0: a K2000 can hold it; 2500: it cannot; 2600: only a K2600 or K2661 can. */
function needs(o) {
  if (o.type === T.SETUP || (o.type >= T.STUDIO && o.type < 150)) return 2500; // setups of the K2500's kind, studios, FX presets
  if (o.type !== T.PROGRAM || o.data[0] !== 0x08) return 0;
  const version = o.data[1];
  if (version > 2) { const d = readObject(T.PROGRAM, o.data); return version > 4 || (d && Array.from({ length: layersOf(d) }, (_, i) => tripleAt(d, i)).some(Boolean)) ? 2600 : 2500; }
  try { return new Program(o.data).segments.some((s) => KDFX.has(s.tag)) ? 2500 : 0; } catch { return 0; }
}

/**
 * Where a file's or a dump's objects go: {unit: 'kurzweil-k2500' | 'kurzweil-k2600' | 'kurzweil-k2661' | null, own: its objects, plain: the K2000's}.
 * One file is one unit's, as its objects use each other; only studios and FX presets lying among a K2000's programs, which
 * cannot use them, go apart. hint: a device id.
 */
export function splitUnits(objects, { file = '', hint = null } = {}) {
  const need = objects.map(needs), most = Math.max(0, ...need), ext = /\.k26$/i.test(file) ? K2600 : /\.k25$/i.test(file) ? K2500 : null, said = OWN.includes(hint) ? hint : null;
  const all = (unit) => (unit ? { unit, own: objects, plain: [] } : { unit, own: [], plain: objects });
  if (most === 2600) return all(said === K2661 ? K2661 : K2600);
  if (said) return all(said);
  if (!most) return all(hint === 'kurzweil-k2000' ? null : ext);
  const unit = ext ?? K2500, stray = (o) => o.type >= T.STUDIO;
  if (ext || objects.some((o, i) => need[i] && !stray(o)) || !objects.some((o) => o.type === T.PROGRAM)) return all(unit);
  return { unit, own: objects.filter(stray), plain: objects.filter((o) => !stray(o)) };
}

/** krz: what readKrz gives. Returns what importers.js gives: {patches, samples, streamed, report}. */
export async function importObjects(id, krz, file, { onSample = null, audio = true } = {}) {
  const entry = getDevice(id), def = await loadDef(id), samples = [], refs = new Map();
  let streamed = 0;
  const items = describe(def, audio ? fileObjects(krz) : krz);
  async function samplesOf(it) {
    if (refs.has(it.key)) return refs.get(it.key);
    const out = [], ranges = audio && it.audio && it.status === 'ok' ? it.audio.ranges : [];
    for (const [n, r] of ranges.entries()) {
      const s = sampleFile(await readAudio(krz, r.lo, r.hi - r.lo + 1), { rate: r.rate || 44100, name: `${it.name}${ranges.length > 1 ? ` ${n + 1}` : ''}`, soundblock: it.id, lo: r.lo, source: file });
      out.push(s.ref);
      if (onSample) { await onSample(s.file); streamed++; } else samples.push(s.file);
    }
    refs.set(it.key, out);
    return out;
  }
  const patches = await libraryPatches(entry, def, items, file, samplesOf), counts = {};
  for (const p of patches) counts[p.kind] = (counts[p.kind] || 0) + 1;
  if (samples.length + streamed) counts.samples = samples.length + streamed;
  const note = [...(krz.warnings || []), !audio && items.some((i) => i.audio && !i.audio.romOnly) ? 'The audio of samples is not in SysEx.' : ''].filter(Boolean).join(' ');
  return { patches, samples, streamed, report: [{ file, device: entry.model, counts, ...(note ? { note } : {}) }] };
}
