// The Prophet VS's 32 user waves <-> the shared wavetable tools (core/wavetable, row 72): def.wavetables for the VS.
// A user wave is 128 12-bit samples (sequential-prophet-vs-format.js); the 32 live in one dump (F0 01 0A 7F, the
// "waves memory", 6144 bytes) and each can go alone by sample dump (header + three packets, no handshake). A table of
// N frames fills N waves from the chosen one (frame k -> wave slot + k); read takes the waves dump and gives waves
// slot..31. What is read or sent here also goes into the Waves page's memory (g.vs), so both pages show the same.
import {
  WAVE_COUNT, WAVE_SAMPLES, WAVES_BYTES, WAVES, waveSamples, setWaveSamples, wavesFrame, wavesOf, isWaves, requestFrame, sdsWave, isSdsHeader, sdsSamples,
} from './sequential-prophet-vs-format.js';
import { toWords } from '../../core/wavetable/table.js';
import { splitSysex } from '../../core/ui/dom.js';

const emptyWaves = () => new Uint8Array(WAVES_BYTES).map((_, i) => ((i % 192) < 128 ? 0x80 : 0));
// the Waves page's state (sequential-prophet-vs-pages.js stateOf: the same fields)
const vsState = (g) => (g.vs ??= { waves: null, wavesFrom: '', wavesDirty: false, sel: 0, waveClip: null, live: true, bank: null, bankMem: 0, slot: 0, progClip: null, vary: [] });

/** Waves first..first+count-1 of a waves memory as a table (12-bit samples to -1..1). */
export function wavesToTable(mem, first = 0, count = WAVE_COUNT - first, name = 'VS waves') {
  return { name, frameLength: WAVE_SAMPLES, frames: Array.from({ length: count }, (_, k) => Float32Array.from(waveSamples(mem, first + k), (v) => v / 2048)) };
}
/** A (fitted) table's frames as 12-bit samples, wave by wave from `first`: [{n, samples}]. Throws past wave 31. */
export function tableToWaves(table, first = 0) {
  if (first + table.frames.length > WAVE_COUNT) throw new Error(`${table.frames.length} waves from wave ${first} would pass wave ${WAVE_COUNT - 1}: start lower or use fewer frames.`);
  return table.frames.map((f, k) => ({ n: first + k, samples: Int16Array.from(toWords(f, 12)) }));
}
/** A waves memory with a table's waves put in from `first` (the rest kept, or silent). */
export function tableIntoMemory(table, first = 0, mem = emptyWaves()) {
  const out = Uint8Array.from(mem);
  for (const w of tableToWaves(table, first)) setWaveSamples(out, w.n, w.samples);
  return out;
}

const ask = (g, bytes, match, timeout) => g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout }).then((r) => r.raw ?? r);

/** def.wavetables for the Prophet VS (sequential-prophet-vs.js). */
export function vsWavetables() {
  return {
    page: 'Wavetable tools',
    frameLength: WAVE_SAMPLES,
    frames: { min: 1, max: WAVE_COUNT },
    depth: 12, float: false, rate: null, names: null,
    note: 'User waves 0-31: 128 samples of 12 bits. N frames fill N waves from the selected one.',
    help: 'Read takes all 32 user waves (one dump) and opens those from the selected wave on. Send writes each wave by sample dump; the other waves stay. The Waves page shows the same memory.',
    slots: Array.from({ length: WAVE_COUNT }, (_, n) => ({ id: n, label: `From wave ${n}` })),
    toDevice: (table, { slot = 0 } = {}) => tableToWaves(table, slot).flatMap((w) => sdsWave(w.n, w.samples)),
    // the waves dump, or sample dumps (a header, then its packets, for each wave), as toDevice makes them
    fromDevice: (raw) => {
      if (!isSdsHeader(raw[0])) return wavesToTable(wavesOf(raw));
      const starts = raw.flatMap((m, i) => (isSdsHeader(m) ? [i] : []));
      const frames = starts.map((s, k) => Float32Array.from(sdsSamples(raw[s], raw.slice(s + 1, starts[k + 1])), (v) => v / 2048));
      return { name: 'VS waves', frameLength: WAVE_SAMPLES, frames };
    },
    async read(g, slot = 0) {
      const raw = await ask(g, requestFrame(WAVES), isWaves, 12000);
      const mem = wavesOf(raw);
      const S = vsState(g);
      S.waves = mem; S.wavesFrom = 'read from the VS'; S.wavesDirty = false;
      return wavesToTable(mem, slot, WAVE_COUNT - slot, slot ? `VS waves ${slot}-${WAVE_COUNT - 1}` : 'VS waves');
    },
    async send(g, table, slot = 0) {
      const waves = tableToWaves(table, slot);
      const { sendOut } = await import('../generic/objects.js');
      sendOut(g, waves.flatMap((w) => sdsWave(w.n, w.samples)));
      const S = vsState(g);
      S.waves ??= emptyWaves();
      for (const w of waves) setWaveSamples(S.waves, w.n, w.samples);
    },
    files: [{
      ext: '.syx', label: 'Prophet VS user waves (SysEx)',
      read(buf) {
        const m = splitSysex(buf).find(isWaves);
        if (!m) throw new Error('No Prophet VS user waves in this file.');
        return [wavesToTable(wavesOf(m))];
      },
      write: (table, { slot = 0 } = {}) => Uint8Array.from(wavesFrame(tableIntoMemory(table, slot))),
    }],
  };
}
