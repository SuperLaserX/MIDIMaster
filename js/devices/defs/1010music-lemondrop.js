// 1010music nanobox Lemondrop (2022): granular synthesizer; presets (.nnl) and settings are files on its micro SD card. Everything here is from
// its own OS 1.2.28, whose preset and settings routines were run in an emulator (tools/1010music/); docs/devices/1010music-nanobox.md.
import { CELLS, DESTS, TEXTS } from './1010music-lemondrop-data.js';
import { nanoSynth } from './1010music-nano-synth.js';

const WAVES = [['Demo\\Strings.wav', 264600], ['Demo\\Voice.wav', 176400], ['Demo\\Rain.wav', 441000], ['Demo\\Bell.wav', 88200]].map(([path, frames]) => ({ path, frames }));
function demo(F, P) {
  P.setWaves(WAVES);
  const one = (name, k, set) => { const d = F.newPreset(name); P.choose(d, F.slot('osc1'), WAVES[k].path); P.choose(d, F.slot('osc2'), WAVES[(k + 1) % 4].path); const put = (s, n, v) => F.put(d, F.slot(s), n, v), mod = (s, i, dest, src, amount, slot = 0) => F.writeMod(d, F.slot(s), i, { dest, src, slot, chan: 0, cc: 74, amount }); set(put, mod, d); return d; };
  const presets = [
    one('Demo cloud', 0, (put, mod, d) => { put('osc1', 'grainsizeperc', 450); put('osc1', 'grainpanrnd', 600); put('osc2', 'level', 400); put('osc3', 'level', 0); put('env1', 'envattack', 350); put('env1', 'envrel', 500); put('filt1', 'filtenable', 1); mod('filt1', 0, 'cutoff', 'macrox', 500); mod('filt1', 1, 'cutoff', 'midicc', 300, 1); mod('osc1', 0, 'grainreadspeed', 'lfo1', 120); F.setType(d, F.slot('fx2'), 'reverb'); }),
    one('Demo steps', 1, (put, mod, d) => { put('osc1', 'grainfreezemode', 1); mod('osc1', 0, 'grainfreezepos', 'seq', 700); put('seq', 'seqsteps', 16); for (let i = 0; i < 16; i++) F.setStep(d, F.slot('seq'), i, ((i * 7) % 16) * 60 - 450); }),
    one('Demo rain', 2, (put, mod) => { put('osc1', 'grainbeatsync', 1); put('osc3', 'waveform', 4); put('osc3', 'level', 200); mod('osc3', 0, 'level', 'macroy', 800); }),
  ];
  return { presets, waves: WAVES };
}
const it = nanoSynth({
  id: '1010music-lemondrop', unit: 'Lemondrop', mark: 1, ext: '.nnl', settings: 'nanobox-lemondrop.xml', TEXTS, CELLS, DESTS, osc: 'grainosc', oscNames: ['GR1', 'GR2'], start: 'Samples\\1Oclock.wav', demo,
  unshown: ['unisonmode', 'unisondetune', 'unisonspread', 'unisonvcount'], // in every preset, on no page of the unit
  coverage: 'Presets (.nnl files on the Lemondrop\'s SD card): both grain oscillators, the wave oscillator, filters, envelopes, LFOs, the step sequence, modulations, both effects, X/Y pad and keyboard; and its settings file. The Lemondrop sends and takes no presets over MIDI. Live over MIDI: X and Y, assigned controllers, choosing presets. Not included: recording and WAV files.',
});
export default it.def;
export const _test = it;
