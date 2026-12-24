// The Evolver's 32 user waveshapes (97-128) <-> the shared wavetable tools (core/wavetable, row 72): def.wavetables for
// the Evolver. A waveshape is 128 signed 16-bit samples, read with 0B nn and written with 0A nn (dsi-evolver.js; nn
// 96-127). A table of N frames fills N shapes from the chosen one (frame k -> shape slot + k); read reads shapes
// slot..128 one by one. What is read or sent here also goes into the Waveshapes page's state (g.evolver).
// dsi-evolver.js passes its message functions in (this file does not import the def: no import cycle).
import { toWords } from '../../core/wavetable/table.js';
import { splitSysex } from '../../core/ui/dom.js';

export const FIRST = 96, COUNT = 32, LENGTH = 128;
// the Waveshapes page's state (dsi-evolver-waves.js stateOf: the same fields)
const evoState = (g) => (g.evolver ??= { waves: new Map(), sel: FIRST, live: true, dirty: new Set(), clip: null });

/** Waveshapes [{n, samples: Int16Array}] as a table (16-bit to -1..1). */
export const wavesToTable = (waves, name = 'Evolver waveshapes') =>
  ({ name, frameLength: LENGTH, frames: waves.map((w) => Float32Array.from(w.samples, (v) => v / 32768)) });
/** A (fitted) table as waveshapes from `first` (frame k -> shape first + k). Throws past shape 128. */
export function tableToWaves(table, first = FIRST) {
  if (first < FIRST || first + table.frames.length > FIRST + COUNT) {
    throw new Error(`${table.frames.length} shapes from ${first + 1} would pass shape ${FIRST + COUNT}: start lower or use fewer frames.`);
  }
  return table.frames.map((f, k) => ({ n: first + k, samples: Int16Array.from(toWords(f, 16)) }));
}

const ask = (g, bytes, match, timeout = 3000) => g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout }).then((r) => r.raw ?? r);

/** def.wavetables for the Evolver; msg: {requestWave, waveFrame, decodeWave, isWave} from dsi-evolver.js. */
export function evolverWavetables({ requestWave, waveFrame, decodeWave, isWave }) {
  return {
    page: 'Wavetable tools',
    frameLength: LENGTH,
    frames: { min: 1, max: COUNT },
    depth: 16, float: false, rate: null, names: null,
    note: 'User waveshapes 97-128: 128 samples of 16 bits. N frames fill N shapes from the selected one.',
    help: 'Read reads the shapes from the selected one to 128, one by one. Send writes each shape; the others stay. The Waveshapes page shows the same shapes.',
    slots: Array.from({ length: COUNT }, (_, k) => ({ id: FIRST + k, label: `From shape ${FIRST + k + 1}` })),
    toDevice: (table, { slot = FIRST } = {}) => tableToWaves(table, slot).map((w) => waveFrame(w.n, w.samples)),
    fromDevice: (msgs) => wavesToTable(msgs.filter(isWave).map(decodeWave).sort((a, b) => a.n - b.n)),
    async read(g, slot = FIRST) {
      const S = evoState(g);
      const waves = [];
      for (let n = slot; n < FIRST + COUNT; n++) {
        const w = decodeWave(await ask(g, requestWave(n), (r) => isWave(r) && r[5] === n));
        waves.push(w);
        S.waves.set(n, Int16Array.from(w.samples)); S.dirty.delete(n);
      }
      return wavesToTable(waves, slot === FIRST ? 'Evolver waveshapes' : `Evolver shapes ${slot + 1}-${FIRST + COUNT}`);
    },
    async send(g, table, slot = FIRST) {
      const waves = tableToWaves(table, slot);
      const { sendOut } = await import('../generic/objects.js');
      sendOut(g, waves.map((w) => waveFrame(w.n, w.samples)));
      const S = evoState(g);
      for (const w of waves) { S.waves.set(w.n, w.samples); S.dirty.delete(w.n); }
    },
    files: [{
      ext: '.syx', label: 'Evolver waveshapes (SysEx)',
      read(buf) {
        const ws = splitSysex(buf).filter(isWave).map(decodeWave).sort((a, b) => a.n - b.n);
        if (!ws.length) throw new Error('No Evolver waveshapes in this file.');
        return [wavesToTable(ws)];
      },
      write: (table, { slot = FIRST } = {}) => Uint8Array.from(tableToWaves(table, slot).flatMap((w) => waveFrame(w.n, w.samples))),
    }],
  };
}
