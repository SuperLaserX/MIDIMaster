// The demo Deckard's Dream: programs of our own (nothing of the unit's factory bank), microtuning, and the answers of the real unit.

import * as X from './black-corporation-dd-codec.js';
import { tuningInit, tuningFrame, isTuning, decodeTuning, setTuningName, tuningName } from './oberheim-ob6-tuning.js';

/** A made-up sound for a place, different everywhere. */
export function demoProgram(bank, number) {
  const d = X.initProgram();
  const r = (k, lo, hi) => lo + ((number * (13 + 2 * k) + bank * 37 + k * 71) % (hi - lo + 1));
  for (const o of [0, 30]) { d[o + 6] = r(o + 1, 90, 230); d[o + 7] = r(o + 2, 10, 120); d[o + 1] = r(o + 3, 0, 90); d[o + 9] = r(o + 4, 0, 120); }
  for (const i of [15, 29]) d[i] = r(i, 0, 60) * (number % 3);
  d[18] = r(5, 40, 170); d[42] = r(6, 40, 170);
  d[49] = [202, 152, 100, 254][number % 4]; d[79] = r(7, 120, 128);
  d[73] = number % 2 ? 0 : 255; d[76] = number % 3 ? 255 : 0;
  d[52] = r(8, 225, 255); d[51] = r(9, 60, 200);
  return d;
}

export function simulate(model = X.MK2) {
  const st = { model, slots: new Map(), bank: 0, number: 0, playing: demoProgram(0, 0), glide: null, volume: 127, sustain: 0, panel: 0, micro: 0, tuning: tuningInit(), tunings: Array(10).fill(null), saving: null };
  const get = (b, n) => st.slots.get(`${b}:${n}`) || demoProgram(b, n);
  const stretched = tuningInit(); setTuningName(stretched, 'Demo tuning'); st.tunings[0] = stretched;
  const answer = (command, body) => [X.message(st.model, command, body)];
  function controller(cc, v) {
    if (cc === 0) { if (v <= X.FACTORY) st.bank = v; return; }
    if (cc === 3) { if (v < 43) st.panel = 0; else if (v > 84) st.panel = 1; return; }
    if (cc === 7) { st.volume = v; return; }
    if (cc === 9) { st.playing[X.SETTINGS_AT + 12] = v < 64 ? 0 : 1; return; }
    if (cc === 126 || cc === 127) { st.playing[X.SETTINGS_AT] = cc - 126; return; }
    if (cc === X.GLIDE_CC) { const z = X.glideFrom(v); if (z !== st.glide) { st.glide = z; X.setGlide(st.playing, z); } return; } // the same position again: ignored
    const place = X.takes(st.model).get(cc);
    if (place === undefined) return;
    if (place < X.SLIDERS) st.playing[place] = 2 * v; else st.sustain = v;
  }
  return {
    state: st, get,
    // no answer is an empty list: the demo must not make one up
    handle: (raw) => take(raw) ?? [],
  };
  function take(raw) {
    if ((raw[0] & 0xf0) === 0xb0) { controller(raw[1], raw[2]); return null; }
    if ((raw[0] & 0xf0) === 0xc0) { st.number = raw[1]; st.playing = Uint8Array.from(get(st.bank, raw[1])); return null; }
    if (raw[0] !== 0xf0) return null;
    if (isTuning(raw)) { st.tuning = decodeTuning(raw).data; st.micro = 1; return null; }
    if (raw[1] === 0x7f && raw[3] === 0x08 && raw[4] === 0x02) { for (let i = 0; i < raw[6]; i++) st.tuning.set(raw.slice(8 + 4 * i, 11 + 4 * i), 17 + 3 * raw[7 + 4 * i]); return null; }
    const m = X.parse(raw);
    if (!m || m.model !== st.model) return null;
    const [a, b] = m.data;
    switch (m.command) {
      case 0x00: { const p = X.programIn(raw); st.slots.set(`${p.bank}:${p.number}`, p.data); return null; }
      case 0x11: st.saving = String.fromCharCode(...m.data).trimEnd(); return null;
      case 0x13: return [X.store(st.model, a, b, get(a, b))];
      case 0x15: return answer(0x15, st.model === X.MK1 ? [1, 5, 0] : [2, 3, 0]);
      case 0x30: return answer(0x30, [st.micro]);
      case 0x31: st.micro = a ? 1 : 0; return null;
      case 0x32: return st.tunings[a] ? [tuningFrame(st.tunings[a])] : null;
      case 0x33: return answer(0x33, [a, ...Array.from(st.tunings[a] ? tuningName(st.tunings[a]) : 'empty', (c) => c.charCodeAt(0))]);
      default: return null;
    }
  }
}
