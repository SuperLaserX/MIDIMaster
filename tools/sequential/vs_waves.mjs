// The Prophet VS editor's wave messages for the emulator check (tools/sequential/vs_waves_check.py): a Sample Dump of
// user wave 5 (a sawtooth) and the whole waves dump with wave 7 changed (an editor-drawn sine an octave up).
// usage: node tools/sequential/vs_waves.mjs WAVES.syx OUT.json
import fs from 'node:fs';
import { wavesOf, wavesFrame, setWaveSamples, waveSamples, waveShape, waveEdit, sdsWave } from '../../js/devices/defs/sequential-prophet-vs-format.js';

const [src, out] = process.argv.slice(2);
const mem = wavesOf(new Uint8Array(fs.readFileSync(src)));
const saw = waveShape('saw');
setWaveSamples(mem, 7, waveEdit('octave', waveShape('sine')));
fs.writeFileSync(out, JSON.stringify({
  sds: { wave: 5, msgs: sdsWave(5, saw), samples: Array.from(saw) },
  dump: { frame: wavesFrame(mem), wave7: Array.from(waveSamples(mem, 7)) },
}));
