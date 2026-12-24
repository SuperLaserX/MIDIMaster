// The simulated ASR-10: ensoniq-sampler-sim.js with a bank effect of our own.
import P from './ensoniq-asr10-params.js';
import * as T from './ensoniq-asr10-translate.js';
import { samplerSim } from './ensoniq-sampler-sim.js';

/** An effect record in the unit's form: names, limits and values, no program. */
export function demoEffect() {
  const d = new Uint8Array(1200), w = (o, v) => { d[o] = v >> 8; d[o + 1] = v; }; let at = 0x200;
  const text = (s) => { const o = at; for (const c of `${s}\0`) d[at++] = c.charCodeAt(0); at += at & 1; return o; };
  d[0] = 0x80; 'DEMO REVERB '.split('').forEach((c, i) => { d[0x0a + 2 * i] = c.charCodeAt(0); }); w(0x24, 1200);
  const names = ['1 SMALL', '2 LARGE', '3 HALL ', '4 PLATE'], vars = at; for (const n of names) for (const c of n) d[at++] = c.charCodeAt(0);
  const srcs = at; for (const c of 'WHEELPRESSOFF  ') d[at++] = c.charCodeAt(0); at += at & 1;
  const l1 = at; w(l1 + 2, vars); d[l1 + 4] = 7; d[l1 + 5] = 4; at += 6; const l2 = at; w(l2 + 2, srcs); d[l2 + 4] = 5; d[l2 + 5] = 3; at += 6;
  const labels = ['BUS1 MIX', 'BUS2 MIX', 'DECAY TIME', 'DETUNE RATE', 'DETUNE AMT', 'LOW FREQ DECAY', 'PREDELAY TIME'], dstTexts = labels.map(text), l3 = at; w(l3, labels.length - 1); dstTexts.forEach((o, i) => w(l3 + 2 + 2 * i, o)); at += 2 + 2 * labels.length;
  const rows = [[0, 0x0e, l1, 0x63, 'VAR'], [1, 2, 0x7f, 0, 'BUS1 MIX'], [2, 2, 0x7f, 1, 'BUS2 MIX'], [3, 2, 0x7f, 2, 'DECAY TIME'], [0x84, 0, 0x63, 3, 'DETUNE RATE'], [0xc0, 2, 0x7f, 4, ' AMT'], [5, 3, 0x807f, 5, 'LOW FREQ DECAY'], [0, 0x17, 450, 6, 'PREDELAY TIME'], [0, 0x0e, l2, 8, 'MOD SRC1'], [0, 0x1c, l3, 9, 'DST1'], [0, 0x17, 9999, 10, 'MIN1'], [0, 0x17, 9999, 12, 'MAX1']];
  rows.forEach(([n, t, lim, o, label], i) => { const q = 0x90 + 10 * i; w(0x74 + 2 * i, q); d[q] = n; d[q + 1] = t; w(q + 2, lim); w(q + 4, o); w(q + 6, text(label)); });
  w(0x36, 0x74); w(0x38, 0x74 + 2 * (rows.length - 1)); w(0x3a, 0x74);
  for (let v = 0; v < 4; v++) { const q = at + 14 * v; w(0x2e + 2 * v, q); d.set([64, 32, 40 + 20 * v, 30, 12, 8, 0, 20 + 10 * v, 0, 2, 40, 0, 120, 0], q); }
  return d;
}
export const simulate = () => samplerSim({ P, T, effect: demoEffect() });
