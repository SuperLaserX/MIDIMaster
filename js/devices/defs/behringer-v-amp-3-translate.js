// V-Amp 3 presets <-> the shared model of effects. A preset comes back exactly from `extra`.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { REVERBS } from './behringer-vamp-format.js';
import { AMPS, AMP_CABS, DELAYS, POST } from './behringer-v-amp-3.js';

const ID = 'behringer-v-amp-3', DELAY_MS = 2000, SECONDS = [0.4, 0.8, 1.5, 3, 8, 1, 2, 0.15, 0.4]; // our estimates for the nine reverbs
const on = (e) => e && (e.level ?? 1) > 0;

export function vamp3Translator({ P, nameOf, putName }) {
  function toCommon(d) {
    const g = (k) => P.get(d, k), u = (k) => g(k) / 127, e = {}, fx = g('fxOn') === 127, amp = AMPS[g('amp')];
    if (g('amp') !== 0 && g('amp') !== 32) e.distortion = { type: amp, drive: u('gain'), level: u('volume') };
    if (fx && g('pre') === 1) e.compressor = { type: 'Compressor', threshold: 1 - u('pre1'), level: 1 };
    if (fx && g('pre') === 2) e.wah = { type: 'Auto wah', level: 1 }; else if (g('wah')) e.wah = { type: 'Pedal wah', level: 1 };
    if (fx && g('delayMix')) e.delay = { type: DELAYS[g('delay')], time: clamp(Math.round(g('delayTime') * 0.128), 0, DELAY_MS) / DELAY_MS, feedback: u('delayFb'), level: u('delayMix') };
    if (fx && g('postMix')) e.modulation = { type: POST[g('post')][0], rate: u('post1'), ...(g('post') === 2 ? {} : { depth: u('post2') }), level: u('postMix') };
    if (g('send') && g('revMix')) e.reverb = { type: REVERBS[g('reverb')], time: SECONDS[g('reverb')] / 25, level: u('revMix') };
    return { model: 1, kind: 'effect', name: nameOf(d), effects: e, extra: { family: ID, model: ID, inUse: amp, data: Array.from(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra, fx = c?.effects || {}, mod = [fx.modulation, fx.chorus].find(on);
    if (x?.family === ID && Array.isArray(x.data) && x.data.length === P.size) { r.mapped.push('Preset (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
    const d = P.init(), up = (k, v) => P.set(d, k, clamp(Math.round((v ?? 0.5) * 127), 0, 127));
    if (![fx.distortion, fx.compressor, fx.wah, fx.delay, fx.reverb, mod].some(on)) { r.dropped.push('No effect in the source sound: the preset keeps its settings'); return { data: base ? Uint8Array.from(base) : d, report: tidy(r) }; }
    if (c.name) { putName(d, String(c.name).replace(/[^ -~]/g, '?')); r.mapped.push('Name'); }
    const near = (what, to) => r.approximated.push(`${what} → ${to}`), drive = fx.distortion?.drive ?? 0.5, t = fx.distortion?.type || '';
    if (on(fx.distortion)) {
      const plain = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, ''), same = AMPS.findIndex((s) => plain(s) === plain(t)), a = same >= 0 ? same : AMPS.indexOf(/HIGH|METAL|HEAVY|DIST|FUZZ/i.test(t) || drive > 0.75 ? 'Modern Hi Gain' : /CRUNCH|OVER|TUBE|OD/i.test(t) || drive > 0.35 ? 'Brit Blues' : 'Classic Clean');
      P.set(d, 'amp', a); P.set(d, 'cab', AMP_CABS[a]); near('Distortion', AMPS[a]); up('gain', drive); if (fx.distortion.level !== undefined) up('volume', fx.distortion.level);
    } else { P.set(d, 'amp', 0); P.set(d, 'cab', 0); P.set(d, 'gain', 30); }
    if (on(fx.compressor) || on(fx.wah) || on(fx.delay) || mod) P.set(d, 'fxOn', 127);
    if (on(fx.wah)) { if (/PEDAL/i.test(fx.wah.type || '')) P.set(d, 'wah', 64); else P.set(d, 'pre', 2); r.mapped.push('Wah'); if (on(fx.compressor)) r.dropped.push('Compressor (one effect before the amp)'); } else if (on(fx.compressor)) { P.set(d, 'pre', 1); up('pre1', 1 - (fx.compressor.threshold ?? 0.5)); near('Compressor', 'Compressor'); }
    if (on(fx.delay)) { const k = /PING|PAN/i.test(fx.delay.type || '') ? 2 : /ECHO|TAPE|ANALOG/i.test(fx.delay.type || '') ? 1 : 0; P.set(d, 'delay', k); P.set(d, 'delayTime', ((fx.delay.time ?? 0.3) * DELAY_MS) / 0.128); up('delayFb', fx.delay.feedback ?? 0.3); up('delayMix', fx.delay.level); r.mapped.push(`Delay (${DELAYS[k]})`); }
    if (mod) {
      const m = String(mod.type || '').toUpperCase(), same = POST.findIndex((p) => p[0].toUpperCase() === m), k = same >= 0 ? same : /ROTAR|LESLIE/.test(m) ? 0 : /PHAS/.test(m) ? 1 : /TREM|PAN/.test(m) ? 2 : /FLANG/.test(m) ? 6 : 4;
      P.set(d, 'post', k); up('post1', mod.rate); if (k !== 2) up('post2', mod.depth); up('postMix', mod.level); (k === 4 && !/CHOR/.test(m) ? near('Modulation', 'chorus') : r.mapped.push(`Modulation (${POST[k][0]})`));
    }
    if (on(fx.reverb)) { const s = (fx.reverb.time ?? 0.06) * 25, w = String(fx.reverb.type || '').toUpperCase(), pick = /SPRING/.test(w) ? [5, 6] : /AMBI|EARLY/.test(w) ? [7, 8] : [0, 1, 2, 3, 4], k = pick.reduce((b, i) => (Math.abs(SECONDS[i] - s) < Math.abs(SECONDS[b] - s) ? i : b)); P.set(d, 'send', 127); P.set(d, 'reverb', k); up('revMix', fx.reverb.level); near('Reverb', REVERBS[k]); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
