// The Alesis Wedge / MIDIVerb 4 / Microverb 4 / MIDIVerb III editors against each unit's own firmware run in the 8031
// emulator (tools/alesis/emu/check_editor.mjs): the check that stands in for a hardware check (no unit is connected).
// Every request, dump, store and live edit the editor sends goes through the unit's own MIDI receiver, every answer is
// the one its own transmitter makes. Quick plan (fewer configurations, presets and program numbers for the live edits).
// Each image (Wedge W1 v1.02, MIDIVerb 4 v1.04 / v1.03, Microverb 4 C4C v1.02 / C4 v1.01, MIDIVerb III v1.01 / v1.00,
// Quadraverb v1.07 / v1.03, Plus v2.03 / v2.02, GT v1.03: tools/alesis/emu/check_quadraverb.mjs; Quadraverb 2 v2.01e:
// check_quadraverb2.mjs, its MIDI page set through the emulated front panel) is skipped when its firmware file (re/fx/<unit>/,
// not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present } from '../tools/alesis/emu/emu.mjs';

const UNITS = [
  ['wedge', 'Wedge W1 v1.02', 26],
  ['midiverb4', 'MIDIVerb 4 v1.04', 26],
  ['midiverb4v103', 'MIDIVerb 4 v1.03', 26],
  ['microverb4', 'Microverb 4 C4C v1.02', 19],
  ['microverb4c4', 'Microverb 4 C4 v1.01', 19],
  ['midiverb3', 'MIDIVerb III v1.01', 16],
  ['midiverb3v100', 'MIDIVerb III v1.00', 17],
  ['quadraverb', 'Quadraverb v1.07', 25],
  ['quadraverbv103', 'Quadraverb v1.03', 26],
  ['quadraverbPlus', 'Quadraverb Plus v2.03', 26],
  ['quadraverbPlusv202', 'Quadraverb Plus v2.02', 26],
  ['quadraverbPlusv201', 'Quadraverb Plus v2.01', 26],
  ['quadraverbGT', 'Quadraverb GT v1.03', 30],
  ['quadraverb2', 'Quadraverb 2 v2.01e', 29],
];

for (const [key, name, steps] of UNITS) {
  test(`${name}: the editor against its own firmware run in an emulator (skipped without the image)`, { timeout: 600000 }, async (t) => {
    if (!present(key)) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/alesis/emu/check_editor.mjs');
    const report = await check(key, { quick: true });
    assert.ok(report.length >= steps, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
