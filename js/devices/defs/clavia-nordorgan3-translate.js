// Nord Organ 3 programs <-> the shared synth model (core/mainlib/common.js). A program translates as its upper manual: nine sine partials at the pitches of
// the drawbars. Between two Organ 3 everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as D from './clavia-nordorgan3-data.js';

const { P } = D, FAMILY = 'clavia-nordorgan3', g = (d, k) => P.read(d, k), HEAD_END = 44;
const FEET = [-12, 7, 0, 12, 19, 24, 28, 31, 36], PITCH = { [D.VOX]: [-12, 0, 12, 24, 19, 28, 36, null, null], [D.FARF]: [-12, -12, 0, 0, 0, 0, 12, 12, 19] };
const MODS = ['phaser', 'tremolo', 'ring', 'flanger', 'chorus'], TREMOLO = 1;
const num = (v) => typeof v === 'number' && Number.isFinite(v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const programCategory = () => 'organ';

export function programToCommon(d, name) {
  const model = g(d, 'organ'), fx = {}, level = (n) => { const v = g(d, `bar${n + 1}U`); return model === D.FARF ? (v > 4 ? 1 : 0) : v / 8; };
  const osc = (PITCH[model] ?? FEET).flatMap((coarse, n) => (coarse === null ? [] : [{ on: level(n) > 0, wave: 'sine', coarse, fine: 0, level: level(n) }]));
  if (g(d, 'modOn')) fx.modulation = { type: MODS[g(d, 'modType')], rate: unit(g(d, 'modRate')), level: unit(g(d, 'modAmt')) };
  if (g(d, 'delOn')) fx.delay = { type: 'delay', time: Math.round(D.delayMs(g(d, 'delTime'))), feedback: unit(g(d, 'delFb')), level: unit(g(d, 'delMix')) };
  if (g(d, 'verbOn')) fx.reverb = { type: D.REVERBS[g(d, 'verb')].toLowerCase(), level: unit(g(d, 'wet')) };
  if (g(d, 'speakerOn')) { const rotary = g(d, 'speaker') === D.ROTARY; if (rotary) fx.rotary = { type: 'rotary', level: 1 }; if (g(d, rotary ? 'driveType' : 'ampDrive') && g(d, 'drive')) fx.distortion = { type: 'amp', level: unit(g(d, 'drive')) }; }
  return {
    model: COMMON_MODEL, kind: 'patch', name, voice: { mode: 'poly', octave: 0 }, osc, amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } },
    ...(g(d, 'eqOn') ? { tone: { bass: g(d, 'low') / 60, treble: g(d, 'high') / 60 } } : {}), effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(HEAD_END, P.size)), program: toBase64(d) },
  };
}

const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : Number(v) || 0);
export function programFromCommon(c, { base, init, withName, fits }) {
  const r = emptyReport(), whole = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null; if (whole && fits(whole)) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = base ? Uint8Array.from(base) : init(), set = (k, v, what) => { if (!num(v)) return; P.write(d, k, Math.round(v)); if (what) r.mapped.push(what); }, U = (k, v, what) => { if (num(v)) set(k, fromUnit(clamp(v, 0, 1)), what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), sines = all.length > 0 && all.every((o) => o.wave === 'sine') && !c.mix?.crossMod, bars = Array(9).fill(0); let far = !sines;
  for (const o of all) { const [gap, n] = FEET.map((q, i) => [Math.abs(q - semi(o.coarse)), i]).sort((a, b) => a[0] - b[0])[0]; far ||= gap > 0; bars[n] = Math.max(bars[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
  if (!sines) bars.fill(8, 0, 3); set('mode', 1); set('focusU', 0); set('organ', D.B3); set('perc', 0); bars.forEach((v, n) => set(`bar${n + 1}U`, v)); (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
  if (c.filter && c.filter.cutoff < 1) r.dropped.push('Filter'); if (c.lfo?.length) r.dropped.push('LFOs'); const env = c.amp?.env; if (env && (env.attack > 0.05 || env.sustain < 0.95)) r.dropped.push('Envelopes');
  for (const k of ['speakerOn', 'modOn', 'delOn', 'verbOn', 'eqOn']) set(k, 0); if (c.tone && (c.tone.bass || c.tone.treble)) { set('eqOn', 1); set('low', clamp(c.tone.bass ?? 0, -1, 1) * 60); set('high', clamp(c.tone.treble ?? 0, -1, 1) * 60); set('mid', 0); r.mapped.push('Bass and treble'); }
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = String(e.type || k).toLowerCase(), what = `Effect ${t}`, mod = /phas/.test(t) ? 0 : /trem|pan/.test(t) ? TREMOLO : /ring/.test(t) ? 2 : /flang/.test(t) ? 3 : /chor|vibe|univ|ensemble/.test(t) ? 4 : -1;
    if (mod >= 0 && !g(d, 'modOn')) { set('modType', mod); U('modRate', e.rate); U('modAmt', e.level); set('modOn', 1, what); }
    else if (/rotary|leslie/.test(t)) { set('speaker', D.ROTARY); set('speakerOn', 1, what); if (!c.effects.distortion) set('drive', 0); }
    else if (/dist|drive|fuzz|amp/.test(t)) { if (!c.effects.rotary) set('speaker', 3); U('drive', e.level); set('ampDrive', 1); if (!g(d, 'driveType')) set('driveType', 1); set('speakerOn', 1, what); }
    else if (/delay|echo|ping/.test(t) || k === 'delay') { U('delMix', e.level); U('delFb', e.feedback ?? 0.25); if (num(e.time)) { const ms = e.time <= 1 ? e.time * 1000 : e.time; let best = 0; for (let i = 0; i < 128; i++) if (Math.abs(D.delayMs(i << 7) - ms) < Math.abs(D.delayMs(best << 7) - ms)) best = i; set('delTime', best << 7); } set('delOn', 1, what); }
    else if (/rev|room|stage|hall|plate|spring|cath|booth/.test(t) || k === 'reverb') { U('wet', e.level); set('verb', /spring/.test(t) ? 0 : /booth/.test(t) ? 1 : /room/.test(t) ? 2 : /stage|plate/.test(t) ? 3 : /cath/.test(t) ? 5 : 4); set('verbOn', 1, what); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}
