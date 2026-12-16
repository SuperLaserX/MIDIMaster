// Hearing a wavetable (Web Audio; no DOM): an oscillator that plays the table at a note while its position is set by
// hand or scanned, as WaveEdit's audio preview and a wavetable synth's position do. Runs in an AudioWorklet; each
// frame is kept as band-limited octave copies so high notes do not alias. The page reads where it is (onPosition) to
// draw the read line.
//
//   const p = createPreview();
//   await p.start(table, {note: 48, position: 0, scan: 0, shape: 'saw', interpolate: true, volume: 0.25});
//   p.set({position: 0.5}); p.stop(); p.onPosition = (pos01) => ...

import { bins, fromBins } from './fft.js';

/** A frame's octave copies: [{h, data}] from all its harmonics down to the fundamental (each as short as it may be). */
export function octaves(frame) {
  const L = frame.length;
  const all = bins(frame, Math.floor(L / 2));
  const out = [];
  for (let top = Math.floor(L / 2) - 1; ; top = Math.floor(top / 2)) {
    const len = Math.max(32, 2 ** Math.ceil(Math.log2(2 * top + 2)));
    out.push({ h: Math.max(1, top), data: fromBins({ re: all.re.subarray(0, top + 1), im: all.im.subarray(0, top + 1) }, len) });
    if (top <= 1) break;
  }
  return out;
}

const WORKLET = `
class WavetableVoice extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frames = []; this.phase = 0; this.scan = 0; this.note = 48; this.position = 0; this.rate = 0; this.shape = 'saw';
    this.interpolate = true; this.volume = 0.25; this.level = 0; this.target = 0; this.tick = 0; this.at = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.frames) this.frames = m.frames;
      for (const k of ['note', 'position', 'rate', 'shape', 'interpolate', 'volume']) if (m[k] !== undefined) this[k] = m[k];
      if (m.on !== undefined) this.target = m.on ? 1 : 0;
      if (m.rate === 0) this.scan = 0;
    };
  }
  read(levels, f, ph) {
    let L = levels[levels.length - 1];
    for (const l of levels) { if (l.h * f < sampleRate * 0.45) { L = l; break; } }
    const d = L.data, n = d.length, x = ph * n, a = x | 0, u = x - a;
    return d[a % n] + (d[(a + 1) % n] - d[a % n]) * u;
  }
  process(_in, outputs) {
    const out = outputs[0][0];
    const n = this.frames.length;
    const f = 440 * Math.pow(2, (this.note - 69) / 12);
    for (let i = 0; i < out.length; i++) {
      this.level += (this.target * this.volume - this.level) * 0.002;
      let v = 0;
      if (n && this.level > 1e-5) {
        let p = this.position;
        if (this.rate) {
          this.scan = (this.scan + this.rate / sampleRate) % 1;
          const s = this.scan;
          p = this.shape === 'tri' ? (s < 0.5 ? 2 * s : 2 - 2 * s) : s;
        }
        this.at = p;
        const x = Math.max(0, Math.min(1, p)) * (n - 1), a = Math.floor(x), b = Math.min(n - 1, a + 1), u = this.interpolate ? x - a : 0;
        const fa = this.frames[this.interpolate ? a : Math.round(x)];
        v = this.read(fa, f, this.phase);
        if (this.interpolate && u > 0 && b !== a) v += (this.read(this.frames[b], f, this.phase) - v) * u;
        this.phase += f / sampleRate; if (this.phase >= 1) this.phase -= 1;
      }
      out[i] = v * this.level;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    if (++this.tick % 8 === 0) this.port.postMessage({ at: this.at, level: this.level });
    return true;
  }
}
registerProcessor('wavetable-voice', WavetableVoice);
`;

let shared = null; // one AudioContext for the app's previews
let sharedReady = null; // its worklet module, added once (a processor name can be registered only once)

function audio() {
  sharedReady ??= (async () => {
    shared = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try { await shared.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  })().catch((err) => { sharedReady = null; throw err; });
  return sharedReady;
}

export function createPreview() {
  let node = null, ready = null, playing = false;
  const api = {
    onPosition: null,
    get playing() { return playing; },
    async init() {
      if (ready) return ready;
      ready = (async () => {
        await audio();
        node = new AudioWorkletNode(shared, 'wavetable-voice', { numberOfOutputs: 1, outputChannelCount: [2] });
        node.connect(shared.destination);
        node.port.onmessage = (e) => api.onPosition?.(e.data.at, e.data.level);
      })().catch((err) => { ready = null; throw err; });
      return ready;
    },
    /** Send a table (it is turned into octave copies here). */
    load(table) {
      if (!node) return;
      node.port.postMessage({ frames: table.frames.map(octaves) });
    },
    set(opts) { node?.port.postMessage(opts); },
    async start(table, opts = {}) {
      await api.init();
      if (shared.state === 'suspended') await shared.resume();
      api.load(table);
      api.set({ ...opts, on: true });
      playing = true;
    },
    stop() { api.set({ on: false }); playing = false; },
    destroy() { api.stop(); setTimeout(() => { node?.disconnect(); node = null; ready = null; }, 300); },
  };
  return api;
}
