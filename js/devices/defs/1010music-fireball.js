// 1010music nanobox Fireball (2022): wavetable synthesizer; presets (.nnf) and settings are files on its micro SD card. Everything here is from
// its own OS 1.2.25, whose preset and settings routines were run in an emulator (tools/1010music/); docs/devices/1010music-nanobox.md.
import { CELLS, DESTS, TEXTS } from './1010music-fireball-data.js';
import { nanoSynth } from './1010music-nano-synth.js';

const WAVES = [['Demo\\Sweep.wav', 524288], ['Demo\\Formant.wav', 262144], ['Demo\\Pulses.wav', 524288], ['Demo\\Bells.wav', 131072]].map(([path, frames]) => ({ path, frames }));
function demo(F, P) {
  P.setWaves(WAVES);
  const one = (name, k, set) => { const d = F.newPreset(name); P.choose(d, F.slot('osc1'), WAVES[k].path); P.choose(d, F.slot('osc2'), WAVES[(k + 1) % 4].path); const put = (s, n, v) => F.put(d, F.slot(s), n, v), mod = (s, i, dest, src, amount, slot = 0) => F.writeMod(d, F.slot(s), i, { dest, src, slot, chan: 0, cc: 74, amount }); set(put, mod, d); return d; };
  const presets = [
    one('Demo bass', 0, (put, mod) => { put('osc1', 'pitch', -12000); put('osc2', 'level', 300); put('filt1', 'filtenable', 1); put('filt1', 'cutoff', 420); mod('filt1', 0, 'cutoff', 'env2', 450); mod('osc1', 0, 'wavepos', 'env2', 400); }),
    one('Demo motion', 1, (put, mod, d) => { mod('osc1', 0, 'wavepos', 'seq', 600); put('seq', 'seqsteps', 16); for (let i = 0; i < 16; i++) F.setStep(d, F.slot('seq'), i, ((i * 5) % 16) * 60 - 450); mod('osc2', 0, 'wavepos', 'macrox', 900); }),
    one('Demo pad', 2, (put, mod, d) => { put('main', 'unisonmode', 1); put('main', 'unisondetune', 200); put('env1', 'envattack', 400); put('env1', 'envrel', 550); mod('filt2', 0, 'cutoff', 'midicc', 400); F.setType(d, F.slot('fx1'), 'chorus'); F.setType(d, F.slot('fx2'), 'reverb'); }),
  ];
  return { presets, waves: WAVES };
}
const it = nanoSynth({
  id: '1010music-fireball', unit: 'Fireball', mark: 2, ext: '.nnf', settings: 'nanobox-fireball.xml', TEXTS, CELLS, DESTS, osc: 'wavetable', oscNames: ['WT1', 'WT2'], fileLabel: 'Wavetable', start: 'Factory\\AEAHOHOOo.wav', demo,
  coverage: 'Presets (.nnf files on the Fireball\'s SD card): both wavetable oscillators, the wave oscillator, filters, envelopes, LFOs, the step sequence, modulations, both effects, unison, X/Y pad and keyboard; and its settings file. The Fireball sends and takes no presets over MIDI. Live over MIDI: X and Y, assigned controllers, choosing presets. Not included: recording and WAV files.',
});
export default it.def;
export const _test = it;
