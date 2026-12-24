// The Tangerine editor against the unit's own OS 1.2.28 in the emulator (tools/1010music/check_nanobox.py): every setting at its limits and
// between, every list entry (of the 513 beat counts 144), modulations, slices, zones, notes and the settings file go through its loader and writer and come back byte for
// byte (but for slicersync, which the unit always writes as 0); the values' texts are those of its own number control. Needs re/ and python
// with unicorn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _test as T, demoPreset } from '../js/devices/defs/1010music-tangerine.js';
import { CELLS } from '../js/devices/defs/1010music-tangerine-data.js';
import { check, ready, valuesOf } from './1010music-nano-check.mjs';

const IMAGE = 're/1010music/fw/NANOTANG1228/NANOTANG.BIN', { F, P } = T, PAD = ['velocity', 'key', 'lfo1', 'pitchbend', 'modwheel', 'midivol', 'midipan', 'midicc'], FX = PAD.slice(3);
const seen = (l, k) => l[k % l.length];
function preset(run) {
  const d = F.newPreset('Run'); let k = 0;
  const addMods = (kind, i, sources) => {
    const dests = P.destsFor(d, kind, i);
    for (let m = 0; m < F.MODS; m++, k++) { const n = Math.min(4, dests.length), slot = Math.floor(m / n); if (slot > 2) break; const src = seen(sources, k), cc = src === 'midicc'; F.writeMod(d, kind, i, m, { src, dest: dests[(run * 4 + m % n) % dests.length], slot, chan: cc ? k % 16 : 0, cc: cc ? k % 120 : 0, amount: seen([-1000, 1000, 0, 1, -333], k) }); }
  };
  for (let p = 0; p < F.PADS; p++) {
    const at = run * F.PADS + p; if (run || p % 2) F.setFile(d, p, p % 3 ? `\\Demo\\Sound ${at} & <x>.wav` : `.\\own ${at}.wav`);
    const type = F.isSample(d, p) ? 'sample' : 'samtempl';
    for (const [name] of CELLS[type]) F.put(d, 'pad', p, name, name === 'cellmode' ? [0, 1, 2, 4, 5][at % 5] : name === 'beatcount' ? Math.round(at * 512 / 143) : seen(valuesOf(P, type, name), at));
    if (type === 'sample') { addMods('pad', p, PAD); F.setSlices(d, p, Array.from({ length: [0, 1, 128][at % 3] }, (_, i) => i * 1000)); }
  }
  for (let q = 0; q < F.SEQS; q++) for (const [name] of CELLS.noteseq) F.put(d, 'seq', q, name, seen(valuesOf(P, 'noteseq', name), run * F.SEQS + q));
  for (const type of ['song', 'delay', 'reverb']) CELLS[type].forEach(([name], i) => F.put(d, type, 0, name, seen(valuesOf(P, type, name), run + (P.shape(type, name).options ? 0 : i))));
  addMods('delay', 0, FX); addMods('reverb', 0, FX);
  for (let z = 0; z < 12; z++) { const i = run === 1 && z === 11 ? F.ZONES - 1 : z; F.setZoneOn(d, i, true); F.setZoneFile(d, i, `.\\zone ${z}.wav`); for (const [name] of CELLS.asset) F.put(d, 'zone', i, name, seen(valuesOf(P, 'asset', name), run * 12 + z)); F.put(d, 'zone', i, 'asssrcrow', z % 2); F.put(d, 'zone', i, 'asssrccol', run % 4); }
  const note = (i, o = {}) => ({ at: i * 480 + run, note: i % 128, len: 1 + i * 7, vel: i % 128, chan: 0x100 | (i % 8), cond: i % 100, ...o });
  let x = F.withEvents(d, 0, Array.from({ length: run ? 40 : F.EVENTS }, (_, i) => note(i)));
  for (let q = 1; q < 16; q += 5) x = F.withEvents(x, q, Array.from({ length: 16 }, (_, i) => note(i >> 1, { note: 0 })));
  return x;
}
/** Files as other units or older versions leave them: the rules of the loader. */
function odd() {
  const text = new TextDecoder().decode(F.writePreset(demoPreset())), edit = (f) => { const t = f(text); assert.notEqual(t, text); return new TextEncoder().encode(t); };
  const notes = '<seqevent step="3" chan="1" type="note" strtks="100" pitch="0" velocity="9"/><seqevent step="2" chan="260" type="note" pitch="5" lencount="2" cond="7"/><seqevent step="1" type="note" lentks="77" strtks="1000" pitch="0"/><seqevent type="note" pitch="3"/>';
  const seq = (sub, body) => `<cell row="1" column="0" layer="1" seqsublayer="${sub}" type="noteseq"><params notesteplen="4"/><sequence>${body}</sequence></cell>`;
  return [
    edit((t) => t.replace(' version="2"', '')),
    edit((t) => t.replace('cellmode="2"', 'cellmode="3"').replace(/<slice pos="0"\/>/, '<slice pos="500"/><slice pos="20"/><slice pos="500"/>')),
    edit((t) => t.replace('filename="\\Demo\\Loop 120.wav"', 'filename=""')),
    edit((t) => t.replace(/<cell row="1" column="0" layer="1"[\s\S]*?<\/cell>/, seq(0, notes) + seq(1, '<seqevent step="4" chan="2" type="note" pitch="0"/>'))),
    edit((t) => t.replace('src="midicc"', 'src="lfo9"')),
    edit((t) => t.replace(/<cell row="0" column="1" layer="0"[\s\S]*?<\/cell>/, '')),
  ];
}
test('Tangerine editor: files and texts as the unit\'s own OS', { skip: !ready(IMAGE) }, () => {
  const presets = [...Array.from({ length: 18 }, (_, r) => preset(r)), F.newPreset(), demoPreset()]; // 18 presets of 8 pads: more places than the longest list has entries
  const zeros = (t) => t.replace(/(type="sample">\s*<params [^>]*slicersync=")\d+/g, '$10');
  const n = check({ F: { ...F, M: { cells: CELLS } }, P, unit: 'tangerine', image: IMAGE, presets, work: 're/1010music/w/emu-tangerine', expect: zeros, raw: odd() });
  assert.ok(n.texts > 100);
});
