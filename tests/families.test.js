// Device picker families (js/devices/families.js): what each instrument fundamentally is.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { deviceFamily, FAMILIES } from '../js/devices/families.js';
import { DEVICES } from '../js/devices/registry.js';

const fam = (id, type = 'syn') => deviceFamily({ id, type });

test('families: grooveboxes whatever their synthesis; a synthesizer by its primary synthesis method', () => {
  assert.equal(fam('yamaha-dx200'), 'groovebox', 'a groovebox, not a DX-family synthesizer');
  assert.equal(fam('roland-mc-303'), 'groovebox');
  assert.equal(fam('roland-mc303', 'seq'), 'groovebox', 'a groovebox although the catalog calls it a sequencer');
  assert.equal(fam('roland-mc-505'), 'groovebox');
  assert.equal(fam('roland-mc307', 'drm'), 'groovebox', 'whatever the catalog calls it');
  assert.equal(fam('roland-d2'), 'groovebox', 'the D2, not the D-20');
  assert.equal(fam('roland-mc707', 'seq'), 'groovebox');
  assert.equal(fam('roland-mc101', 'seq'), 'groovebox');
  assert.equal(fam('roland-mc-500', 'seq'), 'seq', 'the MC-500 is a sequencer');
  assert.equal(fam('roland-dj70mk2', 'smp'), 'groovebox');
  assert.equal(fam('korg-opsix'), 'fm', 'subtractive too, but fundamentally FM');
  assert.equal(fam('yamaha-dx7'), 'fm');
  assert.equal(fam('yamaha-tx16w', 'smp'), 'sampler', 'a Yamaha sampler, not FM');
  assert.equal(fam('access-virus-ti2'), 'va');
  assert.equal(fam('novation-supernova2'), 'va');
  assert.equal(fam('oberheim-matrix1000'), 'analog');
  assert.equal(fam('roland-vsynth-xt'), 'va', 'plays samples too, but primarily virtual analog (the user, 2026-12-01)');
  assert.equal(fam('roland-vsynth-xt-vc1'), 'va', 'a V-Synth XT card stays with the V-Synth XT');
  assert.equal(fam('roland-jv2080'), 'rompler', 'the XP-80 engine without its sequencer');
  assert.equal(fam('sequential-prophet2000', 'smp'), 'sampler', 'a Sequential sampler, not analog');
  assert.equal(fam('akai-s1000', 'smp'), 'sampler');
  assert.equal(fam('alesis-quadraverb', 'fx'), 'fx');
  assert.equal(fam('unknown-thing', 'drm'), 'drum');
});

test('families: a sound engine with a multitrack song sequencer is a workstation (racks that keep it too)', () => {
  assert.equal(fam('yamaha-ex5'), 'workstation', 'EX5 / EX5R / EX7');
  assert.equal(fam('korg-m1'), 'workstation');
  assert.equal(fam('korg-m1r'), 'workstation', 'the rack keeps the sequencer');
  assert.equal(fam('kurzweil-k2000'), 'workstation', 'VAST, sampling option and a 16-track song mode');
  assert.equal(fam('yamaha-sy77'), 'workstation');
  assert.equal(fam('yamaha-tg77'), 'fm', 'the SY77 rack without the sequencer');
  assert.equal(fam('korg-trinity'), 'workstation');
  assert.equal(fam('korg-trrack'), 'rompler', 'the Trinity rack without the sequencer');
  assert.equal(fam('korg-01w'), 'workstation');
  assert.equal(fam('korg-03rw'), 'rompler');
  assert.equal(fam('korg-m3'), 'workstation');
  assert.equal(fam('korg-m3r'), 'rompler', 'the 1989 M3R module, not the 2007 M3');
  assert.equal(fam('roland-xp80'), 'workstation');
  assert.equal(fam('roland-fantom-xr'), 'rompler');
  assert.equal(fam('roland-fantom-g'), 'workstation');
  assert.equal(fam('yamaha-motif-rack'), 'rompler');
  assert.equal(fam('ensoniq-vfxsd'), 'workstation');
  assert.equal(fam('ensoniq-vfx'), 'rompler', 'the VFX has no sequencer');
  assert.equal(fam('ensoniq-kt76', 'pno'), 'workstation', 'whatever the catalog type');
  assert.equal(fam('roland-w30', 'smp'), 'workstation', 'a sampling workstation');
  assert.equal(fam('ensoniq-epsm', 'smp'), 'sampler');
  assert.equal(fam('ensoniq-asrx', 'smp'), 'groovebox');
  assert.equal(fam('sequential-sixtrak'), 'analog', 'a note recorder is not a song sequencer');
  // samplers with a sequencer are workstations (the user, 2026-12-01); pad samplers with one are grooveboxes
  assert.equal(fam('emu-emulator2', 'smp'), 'workstation', '8-track sequencer');
  assert.equal(fam('emu-emax', 'smp'), 'workstation', '16-track sequencer');
  assert.equal(fam('emu-emax2', 'smp'), 'workstation');
  assert.equal(fam('emu-esi', 'smp'), 'sampler', 'no sequencer');
  assert.equal(fam('sequential-studio440', 'smp'), 'groovebox', '8 pads, 8-track sequencer');
  assert.equal(fam('akai-remix16', 'smp'), 'groovebox', '16 pads, phrase sequencer');
});

test('families: wavetable and other synthesizers are separate groups (the user, 2026-12-01)', () => {
  assert.equal(fam('ppg-wave22'), 'wave');
  assert.equal(fam('waldorf-microwavext'), 'wave');
  assert.equal(fam('ensoniq-fizmo'), 'wave', 'transwaves');
  assert.equal(fam('roland-d50'), 'digital', 'LA synthesis');
  assert.equal(fam('korg-wavestation'), 'digital', 'wave sequencing and vector synthesis');
  assert.equal(fam('korg-dw8000'), 'digital', 'digital waves with analog filters, no sampling');
  assert.equal(fam('casio-cz101'), 'digital', 'phase distortion');
  assert.equal(fam('kawai-k5'), 'digital', 'additive');
  assert.equal(fam('yamaha-tg33'), 'digital', 'vector synthesis');
  const label = Object.fromEntries(FAMILIES.map((f) => [f.key, f.label]));
  assert.equal(label.wave, 'Wavetable synthesizers');
  assert.equal(label.digital, 'Other synthesizers');
});

test('families: overlapping ids land in the right family', () => {
  assert.equal(fam('roland-d20'), 'workstation', 'the D-20, not the D2 groovebox');
  assert.equal(fam('roland-d2'), 'groovebox');
  assert.equal(fam('roland-d50'), 'digital', 'LA synthesis');
  assert.equal(fam('roland-d70'), 'rompler');
  assert.equal(fam('korg-ms20'), 'analog');
  assert.equal(fam('korg-ms2000'), 'va', 'the MS2000 is not an MS-20');
  assert.equal(fam('korg-ex800'), 'analog');
  assert.equal(fam('korg-ex8000'), 'digital', 'the DW-8000 rack (digital waveforms), not the EX-800');
  assert.equal(fam('roland-sh2'), 'analog');
  assert.equal(fam('roland-sh101'), 'analog');
  assert.equal(fam('roland-sh201'), 'va', 'not the SH-2');
  assert.equal(fam('roland-jupiter8'), 'analog');
  assert.equal(fam('roland-jupiter80'), 'rompler', 'not the Jupiter-8');
  assert.equal(fam('roland-jupiter50'), 'rompler');
  assert.equal(fam('roland-juno-ds'), 'rompler');
  assert.equal(fam('roland-juno-stage'), 'rompler');
  assert.equal(fam('roland-juno-di'), 'rompler');
  assert.equal(fam('roland-juno-gi'), 'rompler');
  assert.equal(fam('roland-ax09'), 'rompler');
  assert.equal(fam('roland-gaia-sh01'), 'va');
  assert.equal(fam('roland-jupiter-x'), 'va');
  assert.equal(fam('roland-ax-edge'), 'va');
  assert.equal(fam('roland-gaia-2'), 'va');
  assert.equal(fam('roland-system100'), 'analog');
  assert.equal(fam('roland-system8'), 'va');
  assert.equal(fam('roland-system8-system100'), 'va', 'a SYSTEM-8 PLUG-OUT');
  assert.equal(fam('roland-tr808', 'drm'), 'drum', 'a drum machine, not the TR-8 caught as a groovebox');
  assert.equal(fam('waldorf-q'), 'va');
  assert.equal(fam('waldorf-quantum'), 'wave', 'not the Q');
  assert.equal(fam('sequential-prophetvs'), 'digital', 'vector synthesis, not analog');
  assert.equal(fam('clavia-nordlead2'), 'va');
  assert.equal(fam('roland-sc55'), 'rompler');
  assert.equal(fam('yamaha-vl70m'), 'model');
  assert.equal(fam('oberheim-dmx', 'drm'), 'drum', 'a maker\'s synthesizer pattern takes synthesizers only');
  assert.equal(fam('oberheim-ob3', 'pno'), 'piano');
  assert.equal(fam('sequential-drumtraks', 'drm'), 'drum');
});

test('families: every device with an editor is in a specific family (add new synthesizers to families.js)', () => {
  const keys = new Set(FAMILIES.map((f) => f.key));
  assert.equal(keys.size, FAMILIES.length, 'family keys are unique');
  const vague = [];
  for (const d of DEVICES.filter((x) => x.hasDef)) {
    const f = deviceFamily(d);
    assert.ok(keys.has(f), `${d.id}: unknown family ${f}`);
    if (f === 'synth' || f === 'other') vague.push(d.id);
  }
  assert.deepEqual(vague, [], 'synthesizers with an editor need their family in js/devices/families.js');
});
