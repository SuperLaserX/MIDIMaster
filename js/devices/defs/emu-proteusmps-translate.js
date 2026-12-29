// Presets of the E-mu Proteus MPS <-> the shared model (core/mainlib/common.js): the Proteus/1's translator (emu-proteus-translate.js)
// does the sound, this adds the preset's two effects. Effect A takes the reverb, else the delay, else what modulates; effect B a second one.
//
// Assumptions: a delay time of 255 is 206 ms in effect A and 103 ms in effect B (the manual's chart, p. 139).
import { effectKind } from './translate-helpers.js';
import { proteusTranslator } from './emu-proteus-translate.js';
import { word, setWord } from './emu-proteus-params.js';
import { MODEL, FX_AT } from './emu-proteusmps-params.js';
import { EFFECTS_A, EFFECTS_B } from './emu-proteusmps-data.js';

const HALVES = [[EFFECTS_A, FX_AT, 206], [EFFECTS_B, FX_AT + 12, 103]];
const REVERB = /Room|Plate|Chamber|Hall|Early|Rain/, DELAY = /Delay|Echo/;
const slotOf = (name) => (REVERB.test(name) ? 'reverb' : DELAY.test(name) ? 'delay' : 'modulation');
const KINDS = { chorus: 'Stereo Chorus', flanger: 'Stereo Flange', phaser: 'Phaser' };
const u = (v) => Math.max(0, Math.min(1, v));

export function mpsTranslator(params) {
  const TR = proteusTranslator(MODEL, params);

  function toCommon(d) {
    const c = TR.toCommon(d), effects = {};
    for (const [list, at, ms] of HALVES) {
      const name = list.find(([n]) => n === word(d, at))?.[1], level = u(word(d, at + 1) / 100), v = (i) => word(d, at + 2 + i);
      if (!name || name === 'Off' || !level) continue;
      const slot = slotOf(name); if (effects[slot]) continue;
      effects[slot] = { type: name, level, ...(slot === 'reverb' ? { time: u(v(0) / 255) } : slot === 'delay' ? { time: (v(0) / 255) * (ms / 1000), feedback: u(v(4) / 255) } : {}) };
    }
    if (Object.keys(effects).length) c.effects = { ...c.effects, ...effects };
    return c;
  }

  function fromCommon(c, base) {
    const same = c.extra?.family === 'emu-proteus' && c.extra.preset, wanted = c.effects ?? {};
    if (same) return TR.fromCommon(c, base);
    const out = TR.fromCommon({ ...c, effects: {} }, base), { data: d, report: r } = out, live = Object.entries(wanted).filter(([, e]) => e && e.on !== false && (e.level ?? 1) > 0);
    for (let i = FX_AT; i < FX_AT + 25; i++) setWord(d, i, 0);
    const order = ['reverb', 'delay'], rank = (k) => (order.indexOf(k) + 3) % 3, used = [false, false];
    for (const [k, e] of live.sort((a, b) => rank(a[0]) - rank(b[0]))) {
      const name = k === 'reverb' ? 'Hall 1' : k === 'delay' ? 'Delay' : KINDS[effectKind(e.type)];
      const half = name ? HALVES.findIndex(([list], h) => !used[h] && list.some(([, n]) => n === name)) : -1;
      if (half < 0) { r.dropped.push(`Effect ${e.type || k}`); continue; }
      const [list, at, ms] = HALVES[half], [n] = list.find(([, x]) => x === name), v = (i, x) => setWord(d, at + 2 + i, Math.round(x)); used[half] = true;
      setWord(d, at, n); setWord(d, at + 1, Math.round(u(e.level ?? 0.4) * 100));
      if (k === 'reverb') v(0, 100 + 155 * u(e.time ?? 0.5));
      else if (k === 'delay') { const t = Math.min(255, (((e.time ?? 0.15) * 1000) / ms) * 255); v(0, t); v(1, 200); v(2, t); v(3, 200); v(4, 255 * u(e.feedback ?? 0.3)); }
      else { v(0, 50); v(1, 60); v(2, 15); v(3, 0); if (name === KINDS.chorus) v(4, 50); }
      r.approximated.push(`Effect ${e.type || k} → ${name} (effect ${'AB'[half]})`);
    }
    // (the numbers of the buses are not in the manual, so the instruments keep the ones they have)
    if (used.some(Boolean)) r.approximated.push('Effects: choose the Effect bus of both instruments yourself');
    return out;
  }
  return { toCommon, fromCommon };
}
