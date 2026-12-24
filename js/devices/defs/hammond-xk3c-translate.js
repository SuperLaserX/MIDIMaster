// Hammond XK-3c presets <-> the shared synth model (core/mainlib/common.js). The upper part is nine sine partials at the
// drawbars' pitches. Between XK-3c editors a preset comes back exactly from `extra`; so do banks, cabinets and wheel sets.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as M from './hammond-xk3c-memory.js';
import { offsetOf, reverbTimes } from './hammond-xk3c-params.js';

const FAMILY = 'hammond-xk3c';
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const EXTRA = [['electric piano', /rhod|wur|e\.?\s?p(f|no|iano)?\b|tine|suitcase|elec.*(piano|grand)/i, 0], ['clavinet', /clav/i, 3], ['vibraphone', /vib(e|ra)/i, 5]];
const VOICES = ['E.Piano 60s', 'E.Piano 70s', 'E.Piano 80s', 'Clavinet 1', 'Clavinet 2', 'Vibes', 'saw', 'square'];
const REVERBS = ['Room', 'Room', 'Live', 'Hall', 'Hall', 'Church', 'Plate', 'Delay', 'Pan delay', 'Reverb + delay'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
const at = (d, id) => d[offsetOf(id)];

export function soundToCommon(d) {
  const bars = SEMIS.map((s, n) => ({ on: at(d, `00.${18 + n}`) > 0, wave: 'sine', coarse: s, fine: 0, level: at(d, `00.${18 + n}`) / 8 }));
  const extra = at(d, '02.0') ? [{ on: true, wave: at(d, '02.1') === 6 ? 'saw' : `rom:${VOICES[at(d, '02.1')]}`, coarse: 12 * ((at(d, '02.2') << 24) >> 24), fine: 0, level: unit(at(d, '02.3')) }] : [];
  const type = at(d, '08.5'), depth = at(d, '08.6') / 15, vib = at(d, '07.3');
  return {
    model: COMMON_MODEL, kind: 'patch', name: M.soundName(d), voice: { mode: 'poly', octave: 0, bendUp: at(d, '00.8'), bendDown: at(d, '00.7') }, osc: [...bars, ...extra],
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } },
    tone: { bass: (at(d, '08.0') - 9) / 9, treble: (at(d, '08.2') - 9) / 9 },
    effects: {
      ...(at(d, '07.2') ? { modulation: { type: vib < 3 ? 'vibrato' : 'chorus', rate: 0.5, level: at(d, `07.${15 + vib}`) / 15 } } : {}),
      ...(at(d, '07.9') ? { distortion: { type: 'overdrive', level: at(d, '07.5') / 63 } } : {}),
      ...(at(d, '07.0') ? { rotary: { type: 'rotary', level: 1, rate: at(d, '07.1') ? 1 : 0.2 } } : {}),
      ...(at(d, '08.4') && type >= 7 ? { delay: { type: REVERBS[type], level: depth, feedback: at(d, '08.8') / 32 } } : {}),
      ...(at(d, '08.4') && (type < 7 || type === 9) ? { reverb: { type: type === 9 ? 'Hall' : REVERBS[type], level: depth, time: at(d, '08.7') / 31 } } : {}),
    },
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), sound: toBase64(d) },
  };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    const d = fromBase64(c.extra.sound);
    if (d.length === M.SOUND) { r.mapped.push('the whole preset (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
  }
  const d = Uint8Array.from(base?.length === M.SOUND ? base : initSound());
  const put = (id, v) => { d[offsetOf(id)] = v & 255; };
  M.putText(d, M.NAME_AT, String(c?.name || 'Organ'));
  r.mapped.push('Name');
  const all = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
  const sampled = (o) => /^(rom|sample):/.test(o.wave || ''), voice = all.filter(sampled).map((o) => [o, EXTRA.find(([, re]) => re.test(o.wave))]).find(([, x]) => x);
  const organ = all.find((o) => sampled(o) && /organ|drawb|b-?3/i.test(o.wave));
  const bars = Array(9).fill(0);
  let far = false, used = 0;
  for (const o of all) {
    if (o === voice?.[0] || o === organ) continue;
    if (sampled(o) || o.wave === 'noise') { r.dropped.push(o.wave === 'noise' ? 'Noise' : `${o.wave.replace(/^\w+:/, '')} (no such sound here)`); continue; }
    const semi = num(o.coarse) ? o.coarse : 0, [off, n] = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((a, b) => a[0] - b[0])[0];
    if (off || o.wave !== 'sine') far = true;
    bars[n] = Math.max(bars[n], clamp(8 * Math.min(1, o.level ?? 1), 0, 8)); used++;
  }
  if (organ || (!used && !voice)) { [8, 8, 8].forEach((v, n) => { bars[n] = v; }); far = true; }
  bars.forEach((v, n) => put(`00.${18 + n}`, v));
  (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
  put('02.0', voice ? 1 : 0);
  if (voice) { const [o, [what, , v]] = voice; put('02.1', v); put('02.2', clamp((o.coarse || 0) / 12, -2, 2)); put('02.3', clamp((o.level ?? 0.8) * 127, 0, 127)); r.approximated.push(`${o.wave.replace(/^\w+:/, '')} → Extra voice, ${what}`); }
  if (num(c?.voice?.bendUp)) put('00.8', clamp(c.voice.bendUp, 0, 12));
  if (num(c?.voice?.bendDown)) put('00.7', clamp(Math.abs(c.voice.bendDown), 0, 24));
  if (c?.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (the manuals are always polyphonic)');
  if (num(c?.tone?.bass) || num(c?.tone?.treble)) { put('08.0', clamp(9 + 9 * (c.tone.bass || 0), 0, 18)); put('08.2', clamp(9 + 9 * (c.tone.treble || 0), 0, 18)); r.mapped.push('Bass and treble'); }
  for (const id of ['07.0', '07.2', '07.9', '08.4']) put(id, 0);
  for (const [k, e] of Object.entries(c?.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue;
    const t = String(e.type || k).toLowerCase(), level = Math.min(1, e.level);
    if (/rotary|leslie/.test(t)) { put('07.0', 1); put('07.1', num(e.rate) && e.rate > 0.5 ? 1 : 0); r.mapped.push('Leslie'); }
    else if (/dist|drive|fuzz|amp/.test(t)) { put('07.9', 1); put('07.5', clamp(level * 63, 0, 63)); r.mapped.push('Overdrive'); }
    else if (/chor|ensemble|vibr/.test(t)) { put('07.2', 1); put('07.3', (/vibr/.test(t) ? 0 : 3) + clamp(level * 2, 0, 2)); r.approximated.push(`${e.type || k} → vibrato and chorus`); }
    else if (/delay|echo|reverb|hall|room|plate|live|church/.test(`${k} ${t}`)) {
      const delay = /delay|echo/.test(`${k} ${t}`);
      if (at(d, '08.4')) { put('08.5', 9); r.approximated.push('Delay and reverb → Reverb + delay'); } else put('08.5', delay ? (/pan|ping/.test(t) ? 8 : 7) : /room/.test(t) ? 0 : /plate/.test(t) ? 6 : /live/.test(t) ? 2 : /church|cathed/.test(t) ? 5 : 3);
      put('08.4', 1); put('08.6', clamp(level * 15, 0, 15));
      if (!delay && num(e.time)) put('08.7', clamp(e.time * 31, 1, 31));
      reverbTimes(d);
      if (delay && num(e.feedback)) put('08.8', clamp(e.feedback * 32, 0, 31));
      r.mapped.push(delay ? 'Delay' : 'Reverb');
    } else r.dropped.push(`Effect ${e.type || k}`);
  }
  if (c?.filter) r.dropped.push('Filter (none on the XK-3c)');
  if (c?.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('Envelopes (none on the XK-3c)');
  if (c?.lfo?.length) r.dropped.push('LFOs');
  return { data: d, report: tidy(r), choices: [] };
}

/** Pieces only an XK-3c can use: kept whole. */
export const native = (what, name, size, init) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push('everything: only another XK-3c has this');
    return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
  },
});

// ------------------------------------------------------------------ plain starting points, our own
const fill = (d, values) => { for (const [id, v] of Object.entries(values)) d[offsetOf(id)] = v & 255; return d; };
const ZONE = { 4: 0, 5: 0, 6: 0, 7: 0, 8: 100, 9: 64, 10: 1, 11: 0, 12: 127, 13: 1, 14: 1, 15: 1, 16: 0 };
export function initSound(name = 'Init', values = {}) {
  const d = fill(new Uint8Array(M.SOUND), {
    '00.18': 8, '00.19': 8, '00.20': 8, '0B.0': 8, '0B.2': 8, '0C.0': 8, '0C.1': 4, '00.1': 6, '00.2': 6, '00.5': 12, '00.6': 43, '00.7': 2, '00.8': 2, '00.9': 110, '00.11': 9,
    '01.4': 6, '01.5': 11, '01.6': 2, '01.7': 6, '01.8': 1, '01.11': 1, '02.3': 90, '06.2': 36, '06.3': 96, '06.4': 59, '06.5': 59, '07.3': 5, '07.4': 2, '07.10': 1, '07.11': 32, '07.12': 1, '07.13': 2, '07.14': 1,
    '07.15': 6, '07.16': 10, '07.17': 14, '07.18': 6, '07.19': 10, '07.20': 14, '07.21': 8, '07.22': 5, '07.23': 32, '07.24': 32, '08.0': 9, '08.1': 9, '08.2': 9, '08.3': 5, '08.5': 3, '08.6': 5, '08.7': 20, '08.11': 9,
    ...Object.fromEntries(M.upTo(12).map((i) => [`09.${i}`, i < 6 ? 1 : 0])), '0B.10': 36, '0B.11': 96, '0C.3': 2, '0C.4': 2, '0C.5': 2, '0C.7': 1, '0C.8': 5, '0C.10': 1,
    ...Object.fromEntries(['03', '04', '05', '0D', '0E', '0F'].flatMap((g, k) => [[`${g}.0`, k], [`${g}.2`, 36], [`${g}.3`, 96], ...Object.entries(ZONE).map(([i, v]) => [`${g}.${i}`, v])])),
    ...values,
  });
  return M.putText(d, M.NAME_AT, name);
}
export function initCabinet(name = 'Cabinet') {
  return M.putText(fill(new Uint8Array(M.CABINET), Object.fromEntries([6, 6, 8, 8, 9, 12, 5, 9, 5, 12, 12, 12, 3, 3, 1, 1, 1].map((v, i) => [`11.${i}`, v]))), 0, name);
}
/** Flat: every wheel at 0 dB, filters open. */
export function initWheels(type = 0, name = 'Flat') { const d = new Uint8Array(M.WHEELSET + 1); d[0] = type; d.fill(127, 11 + 2 * M.WHEELS, 11 + 3 * M.WHEELS); return M.putText(d, 1, name); }
export function initSettings() {
  const d = fill(new Uint8Array(M.CONTROL + M.SYSTEM), { '13.0': 1, '20.0': 2, '20.1': 2, '20.2': 4, '20.3': 4, '21.1': 1, '21.2': 1, '21.3': 4, '21.4': 3, '22.0': 1, '22.1': 3, '29.3': 1, '29.4': 3, '29.7': 1, '2A.0': 2, '2A.1': 1, '2A.2': 1, '2A.3': 1, '2A.4': 1, '2A.5': 1, '2A.6': 1, '2A.7': 1, '2B.0': 0, '2B.1': 1, '2B.2': 2, '2B.3': 16 });
  d.fill(1, 6, 6 + 9 * M.BANKS); d[0x86] = 440 >> 8; d[0x87] = 440 & 255;
  return d;
}
