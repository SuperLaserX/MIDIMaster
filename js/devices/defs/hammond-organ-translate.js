// Patches of the Hammond XK-1c / SK family <-> the shared synth model (core/mainlib/common.js). The upper part is nine sine partials at the
// drawbars' pitches. Between editors of the same unit a patch comes back exactly from `extra`; so do cabinets, wheel sets and the memory.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { ZONES, WHEELS, PIPES } from './hammond-organ-params.js';
import { upTo } from './hammond-packets.js';

const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const REVERBS = ['Room', 'Room', 'Live', 'Hall', 'Hall', 'Church', 'Plate', 'Spring', 'Delay', 'Pan delay', 'Reverb + delay'];
const EFFECTS = ['tremolo', 'auto pan', 'wah', 'ring modulator', 'phaser', 'flanger', 'chorus', 'delay'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

/** Sampled sounds by the words in their names -> [group, number] of an instrument, found among the names the unit has. */
const WORDS = [/bright.*piano/, /electric grand|cp-?\d0/, /wurl|reed (e|p)/, /fm.*(p|k)|dx/, /rhodes|tine|e\.? ?p(iano|no|f)|electric piano/, /piano|grand/, /harpsi/, /clav/, /accord/, /trumpet/, /trombone/, /flute/, /tenor|t\.? ?sax/, /sax/, /brass|horn/, /glock|bell/, /vib(e|raph)/, /string|ensemble/, /harp/, /pad|choir/, /lead|saw/];
const SOUNDS = ['Bright Stereo Grand', 'Electric Grand', 'E. Piano Wur', 'E. Piano FM', 'E. Piano Rd1', 'Stereo Grand', 'Harpsi 8', 'Clav. AC', 'Accordion', 'Trumpet Str', 'Trombone', 'Flute', 'Tn. Sax', 'Al. Sax', 'Unison Brass', 'Glock', 'Vibraphone', 'Solly Strings', 'Syn. Harp', 'Sweep Pad', 'Saw Lead'];

/** patch, settings: values of the starting points that this unit has or wants otherwise. */
export function organTranslate({ M, P, name, family: FAMILY, full = false, patch = {}, settings = {} }) {
  const { offsetOf, effectLimits } = P, at = (d, id) => d[offsetOf(id)];
  const instrumentFor = (word) => {
    for (let g = 0; g < P.GROUPS.length; g++) { const n = P.instrumentsOf(g).findIndex(([, t]) => t === word); if (n >= 0) return [g, n]; } // the same name
    const w = WORDS.findIndex((re) => re.test(word.toLowerCase()));
    for (let g = 0; w >= 0 && g < P.GROUPS.length; g++) { const n = P.instrumentsOf(g).findIndex(([, t]) => t.startsWith(SOUNDS[w])); if (n >= 0) return [g, n]; }
    return null;
  };
  const voicesOf = (d) => P.voices.filter(([g]) => at(d, `${g}.0`) || at(d, `${g}.1`)).map(([g]) => ({ on: true, wave: `rom:${P.instrumentName(at(d, `${g}.6`), at(d, `${g}.7`))}`, coarse: 12 * ((at(d, `${g}.3`) << 24) >> 24), fine: 0, level: unit(at(d, `${P.voices[0][0]}.8`)) }));

  /** The multi effect in the shared model: which of its values are level, rate and feedback. */
  const LEVEL = [9, 9, 9, 9, 9, 9, 9, 10], RATE = [8, 8, 8, 8, 8, 8, 8, null];
  function patchToCommon(d) {
    const osc = [...SEMIS.map((s, n) => ({ on: at(d, `00.${12 + n}`) > 0, wave: 'sine', coarse: s, fine: 0, level: at(d, `00.${12 + n}`) / 8 })), ...voicesOf(d)];
    const type = at(d, '0A.1'), depth = unit(at(d, '0A.2')), vib = at(d, '08.6'), fx = Math.min(7, at(d, '09.5')), v = (n) => unit(at(d, `09.${n}`));
    return {
      model: COMMON_MODEL, kind: 'patch', name: M.patchName(d), voice: { mode: 'poly', octave: 0 }, osc,
      amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } },
      tone: { bass: (at(d, '09.14') - 9) / 9, treble: (at(d, '09.16') - 9) / 9 },
      effects: {
        ...(at(d, '08.4') ? { modulation: { type: vib < 3 ? 'vibrato' : 'chorus', rate: 0.5, level: at(d, `08.${8 + vib}`) / 15 } } : {}),
        ...(at(d, '09.0') ? { distortion: { type: 'overdrive', level: v(2) } } : {}),
        ...(at(d, '09.4') ? { multi: { type: EFFECTS[fx], level: v(LEVEL[fx]), ...(RATE[fx] ? { rate: v(RATE[fx]) } : { feedback: v(9) }) } } : {}),
        ...(at(d, '08.0') ? { rotary: { type: 'rotary', level: 1, rate: at(d, '08.1') ? 1 : 0.2 } } : {}),
        ...(at(d, '0A.0') && type >= 8 ? { delay: { type: REVERBS[type], level: depth, feedback: at(d, '0A.4') / 32 } } : {}),
        ...(at(d, '0A.0') && (type < 8 || type === 10) ? { reverb: { type: type === 10 ? 'Hall' : REVERBS[type], level: depth, time: unit(at(d, '0A.3')) } } : {}),
      },
      extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), sound: toBase64(d) },
    };
  }

  function patchFromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.sound) {
      const d = fromBase64(c.extra.sound);
      if (d.length === M.PATCH) { r.mapped.push('the whole patch (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
    }
    const d = Uint8Array.from(base?.length === M.PATCH ? base : initPatch());
    const put = (id, v) => { d[offsetOf(id)] = v & 255; };
    M.putText(d, M.NAME_AT, String(c?.name || 'Organ'), M.NAME);
    r.mapped.push('Name');
    const all = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    const sampled = (o) => /^(rom|sample):/.test(o.wave || ''), organ = all.find((o) => sampled(o) && /organ|drawb|b-?3/i.test(o.wave)), free = [...P.voices];
    const bars = Array(9).fill(0);
    let far = false, used = 0, voiced = false;
    for (const [g] of P.voices) for (const n of [0, 1, 2]) put(`${g}.${n}`, 0);
    for (const o of all) {
      if (o === organ) continue;
      const sound = sampled(o) && free.length ? instrumentFor(o.wave.replace(/^\w+:/, '')) : null;
      if (sound) { const [g] = free.shift(); put(`${g}.0`, 1); put(`${g}.6`, sound[0]); put(`${g}.7`, sound[1]); voiced = true; r.approximated.push(`${o.wave.replace(/^\w+:/, '')} \u2192 ${P.instrumentName(...sound)}`); continue; }
      if (sampled(o) || o.wave === 'noise') { r.dropped.push(o.wave === 'noise' ? 'Noise' : `${o.wave.replace(/^\w+:/, '')} (no such sound here)`); continue; }
      const semi = num(o.coarse) ? o.coarse : 0, [off, n] = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((a, b) => a[0] - b[0])[0];
      if (off || o.wave !== 'sine') far = true;
      bars[n] = Math.max(bars[n], clamp(8 * Math.min(1, o.level ?? 1), 0, 8)); used++;
    }
    if (organ || (!used && !voiced)) { [8, 8, 8].forEach((v, n) => { bars[n] = v; }); far = true; }
    bars.forEach((v, n) => put(`00.${12 + n}`, v));
    (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
    if (c?.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (the keyboard is always polyphonic)');
    if (num(c?.tone?.bass) || num(c?.tone?.treble)) { put('09.14', clamp(9 + 9 * (c.tone.bass || 0), 0, 18)); put('09.16', clamp(9 + 9 * (c.tone.treble || 0), 0, 18)); r.mapped.push('Bass and treble'); }
    for (const id of ['08.0', '08.4', '09.0', '09.4', '0A.0']) put(id, 0);
    for (const [k, e] of Object.entries(c?.effects || {})) {
      if (!e || (e.level ?? 0) <= 0) continue;
      const t = `${k} ${e.type || ''}`.toLowerCase(), level = Math.min(1, e.level), word = e.type || k;
      const multi = [/trem/, /pan(?!.*delay)/, /wah/, /ring/, /phas/, /flang/, /chor|ensemble/, /delay|echo/].findIndex((re) => re.test(t));
      if (/rotary|leslie/.test(t)) { put('08.0', 1); put('08.1', num(e.rate) && e.rate > 0.5 ? 1 : 0); r.mapped.push('Leslie'); }
      else if (/dist|drive|fuzz|amp/.test(t)) { put('09.0', 1); put('09.2', clamp(level * 127, 0, 127)); r.mapped.push('Overdrive'); }
      else if (/vibr/.test(t) || (k === 'modulation' && multi === 6)) { put('08.4', 1); put('08.6', (/vibr/.test(t) ? 0 : 3) + clamp(level * 2, 0, 2)); r.approximated.push(`${word} → vibrato and chorus`); }
      else if (/reverb|hall|room|plate|spring|church|cathed/.test(t) && !/reverb \+ delay/.test(t)) {
        if (at(d, '0A.0')) { put('0A.1', 10); r.approximated.push('Delay and reverb → Reverb + delay'); } else { put('0A.0', 1); put('0A.1', /room/.test(t) ? 0 : /plate/.test(t) ? 6 : /spring/.test(t) ? 7 : /church|cathed/.test(t) ? 5 : 3); }
        put('0A.2', clamp(level * 127, 0, 127)); if (num(e.time)) put('0A.3', clamp(e.time * 127, 0, 127));
        r.mapped.push('Reverb');
      } else if (multi === 7) {
        if (at(d, '0A.0')) { put('0A.1', 10); r.approximated.push('Delay and reverb → Reverb + delay'); } else { put('0A.0', 1); put('0A.1', /pan|ping/.test(t) ? 9 : 8); put('0A.2', clamp(level * 127, 0, 127)); }
        if (num(e.feedback)) put('0A.4', clamp(e.feedback * 32, 0, 31));
        r.mapped.push('Delay');
      } else if (multi >= 0 && !at(d, '09.4')) {
        put('09.4', 1); put('09.5', multi); put(`09.${LEVEL[multi]}`, clamp(level * 127, 0, 127)); if (num(e.rate)) put('09.8', clamp(e.rate * 127, 0, 127));
        effectLimits(d);
        r.approximated.push(`${word} → multi effect`);
      } else r.dropped.push(`Effect ${word}`);
    }
    if (c?.filter) r.dropped.push(`Filter (none on the ${name})`);
    if (c?.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push(`Envelopes (none on the ${name})`);
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: d, report: tidy(r), choices: [] };
  }

  /** Pieces only this unit can use: kept whole. */
  const native = (what, name, size, init) => ({
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
      r.dropped.push(`everything: only another ${name} has this`);
      return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
    },
  });

  // ------------------------------------------------------------------ plain starting points, our own
  const fill = (d, values) => { for (const [id, v] of Object.entries(values)) d[offsetOf(id)] = v & 255; return d; };
  const fxInit = (g) => Object.fromEntries([[2, 32], [7, 1], [8, 64], [9, 64], [10, 32], [11, 32], [12, 64], [13, 32], [14, 9], [15, 9], [16, 9], [17, 7], [18, 7], [19, 1]].map(([n, v]) => [`${g}.${n}`, v]));
  const ZONE = { 2: 1, 9: 100, 10: 64, 11: 1, 12: 0, 13: 127, 14: 1, 15: 1 };
  function initPatch(name = 'Init', values = {}) {
    const [low, high] = P.keys, [pLow, pHigh] = P.pedalKeys;
    const d = fill(new Uint8Array(M.PATCH), {
      '00.1': low, '00.2': high, '00.4': 8, '00.5': 8, '00.6': 12, '00.7': 43, '00.8': 115, '00.12': 8, '00.13': 8, '00.14': 8, '01.1': low, '01.2': high, '01.3': 8, '01.5': 8, '02.1': pLow, '02.2': pHigh, '02.4': 2, '02.6': 2, '02.7': 5, '02.9': 1, '02.10': 8, '02.11': 4,
      '03.1': 1, '03.4': 5, '03.5': 11, '03.6': 1, '03.7': 5, '03.8': 1, '03.11': 1, '03.12': 1, '07.2': 60, '07.4': 60, '07.6': 59, '07.9': -12, '07.10': 9,
      '08.6': 5, '08.7': 2, ...Object.fromEntries([5, 9, 14, 5, 9, 14].map((v, i) => [`08.${8 + i}`, v])), '08.14': 6, '08.15': 5, '08.17': 64, '0A.1': 3, '0A.2': 32, '0A.3': 64, '0A.4': 10, '0A.5': 45,
      ...Object.assign({}, ...P.FX.map((g) => fxInit(g))),
      ...Object.fromEntries(ZONES.flatMap((g, k) => [[`${g}.0`, 3 + k], ...Object.entries(ZONE).map(([i, v]) => [`${g}.${i}`, v]), [`${g}.3`, low], [`${g}.4`, high]])),
      ...patch, ...values,
    });
    return M.putText(d, M.NAME_AT, name, M.NAME);
  }
  function initCabinet(name = 'Cabinet') {
    const d = fill(new Uint8Array(M.CABINET), Object.fromEntries([6, 6, 9, 9, 9, 12, 5, 9, 5, 12, 12, 12, 3, 3, 1, 1, 1, ...(!full ? [] : [1, 32, 48, 64, 0, 0, 32, 0, 32, 0, 32, 0])].map((v, i) => [`1E.${i}`, v])));
    if (!full) return M.putText(d, 0, name, M.SHORT);
    upTo(8).forEach((k) => fill(d, { [`1E.${29 + 2 * k}`]: [16, 30, 45, 58, 71, 81, 101, 115][k], [`1E.${30 + 2 * k}`]: 15 }));
    return M.putText(fill(d, { '1E.45': 64 }), 0, name, M.SHORT);
  }
  /** Flat: every wheel at 0 dB, filters open. */
  function initWheels(type = 0, name = 'Flat') { const d = new Uint8Array(M.WHEELSET + 1); d[0] = type; d.fill(127, 11 + 2 * WHEELS, 11 + 3 * WHEELS); return M.putText(d, 1, name, M.SHORT); }
  /** All pipes alike, in the middle. */
  function initPipes() { const d = new Uint8Array(6 * PIPES); d.fill(100, 0, 20); d.fill(1, 60, 80); d.fill(64, 80, 100); return d; }
  function initSettings() {
    const d = fill(new Uint8Array(M.GLOBAL + M.SYSTEM), { '0F.0': 0, '0F.1': 2, '0F.2': 5, '0F.3': 3, '10.1': 1, '10.2': 1, '10.3': 1, '10.4': 1, '10.5': 1, '11.0': 1, '11.1': 3, '11.2': 2, '12.0': 440 >> 8, '1F.0': 1, '1F.1': 3, '1F.4': 1, '20.1': 3, '20.2': 1, '20.3': 1, '20.5': 1, '20.6': 1, '20.7': 1, '20.8': 1, '21.1': 1, '21.2': 2, '21.4': 1, '21.5': 2, '21.6': 16, ...settings });
    d[offsetOf('12.0') + 1] = 440 & 255;
    if (P.pipesAt) d.set(initPipes(), P.pipesAt);
    return d;
  }
  function initNow(d = initPatch()) {
    const m = M.headed(M.M.kinds[M.KIND.NOW].size);
    m.set(d, M.NOW.patch); m.set(M.putText(initPatch(), M.NAME_AT, '', M.NAME), M.NOW.patch + M.PATCH); // behind it: the values the MANUAL button brings
    m.set(initCabinet(), M.NOW.cabinet); upTo(M.TYPES).forEach((t) => m.set(initWheels(t).slice(1), M.NOW.wheels(t))); if (M.NOW.pipes) m.set(initPipes(), M.NOW.pipes);
    return m;
  }
  function initMemory() {
    const m = M.putText(M.headed(M.ALL_PACKETS * 64), M.setupAt, 'MIDIMaster', 16);
    upTo(M.PATCHES).forEach((i) => m.set(initPatch(), M.AT.patch(i)));
    upTo(M.TYPES).forEach((t) => upTo(M.SETS).forEach((s) => m.set(initWheels(t, `Set ${s + 1}`).slice(1), M.AT.wheels(t, s))));
    upTo(M.CABINETS).forEach((i) => m.set(initCabinet(`Cabinet ${i + 1}`), M.AT.cabinet(i)));
    return m;
  }

  return { patchToCommon, patchFromCommon, native, initPatch, initCabinet, initWheels, initPipes, initSettings, initNow, initMemory };
}
