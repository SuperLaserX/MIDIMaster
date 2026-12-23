// Kawai K4 / K4r sounds <-> the shared model of the Head Library (core/mainlib/common.js).
//
// Single: two sources (NORM) or four (TWIN, DBL) become oscillators, each with its wave, pitch and level; the envelope of
// the first source heard is the amplifier's, filter 1 the filter, the vibrato LFO 1 (pitch) and the LFO LFO 2 (filter).
// Going the other way three or four oscillators make a DBL (one filter for all four, as other instruments have).
// Multi: eight sections (channel, zone, level, tuning); the singles they play only mean something on a K4.
// Drum section: 61 keys, C1 to C6, each with its first wave's name; the second wave stays off unless it is a K4's.
// Effect patch: by kind; the K4r's output patches hold no effect.
// A K4 or K4r sound carries its bytes (family "kawai-k4") and comes back whole on either of them.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, effectKind, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { WAVES, EFFECTS } from './kawai-k4-data.js';

const FAMILY = 'kawai-k4';
const SHAPES = ['triangle', 'saw', 'square', 'random'];
const SHAPE_FROM = { triangle: 0, sine: 0, 'triangle-mod': 0, saw: 1, 'saw-up': 1, 'saw-down': 1, square: 2, pulse: 2, random: 3, 'sample-hold': 3, 'sample-glide': 3, noise: 3 };
/** The K4's own synthesizer waves: feature -> wave name (the first is the one chosen for it). */
const SYNTH = { saw: ['SAW 1', 'SAW 2', 'SAW 3', 'SAW 4', 'SAW 5', 'SAW 6', 'SAW 7', 'SAW 8'], square: ['SQUARE'], triangle: ['TRIANGLE'], sine: ['SIN 1ST'], noise: ['NOISE'],
  pulse: ['PULSE', 'RECTANGULAR 1', 'RECTANGULAR 2', 'RECTANGULAR 3', 'RECTANGULAR 4', 'RECTANGULAR 5', 'RECTANGULAR 6'] };
const FEATURE = new Map(Object.entries(SYNTH).map(([f, names]) => [names[0], f])); // the others come back by name
const NEAR = { supersaw: 'saw', 'double-saw': 'saw', ramp: 'saw', juno: 'saw', 'hq-saw': 'saw', feedback: 'saw', 'triangle-mod': 'triangle', xmod: 'saw' };
const half = (v) => (v - 50) / 50;
const DRUM_WORDS = [[/kick|\bbd\b|bass ?dr|\bkik/i, 'KICK'], [/rim|stick/i, 'RIM SHOT'], [/snare|\bsd\b|\bsnr/i, 'SNARE TITE'], [/clap/i, 'CLAPS'],
  [/pedal|foot/i, 'HH FOOT'], [/open|\boh\b/i, 'HH OPEN'], [/hat|\bhh\b|\bch\b/i, 'HH CLOSED'], [/ride.*(bell|cup)/i, 'RIDE CUP'], [/ride/i, 'RIDE EDGE'], [/crash|cym|splash|china/i, 'CRASH'],
  [/tom/i, 'TOM'], [/cow/i, 'COWBELL'], [/slap/i, 'CONGA SLAP'], [/conga|bongo/i, 'CONGA'], [/tamb/i, 'TAMBOURINE'], [/clave|wood/i, 'CLAVES'], [/timb|agogo/i, 'TIMBALE'],
  [/shak|cabasa|maraca/i, 'SHAKER'], [/triang|bell/i, 'BELL']];

export function k4Translator({ id, rack, P, init, slotText }) {
  const index = (list) => new Map(list.map((p) => [p.key, p]));
  const maps = { single: index(P.single), multi: index(P.multi), effect: index(P.effect), drum: index(P.drum) };
  const io = (object, d) => ({ get: (k) => readParam(d, maps[object].get(k)), set: (k, v) => writeParam(d, maps[object].get(k), Math.round(v)) });
  const clean = (name) => [...String(name ?? '')].filter((c) => c >= ' ' && c <= '~').join('').slice(0, 10);
  const named = (d, name) => { if (clean(name)) { const s = clean(name).padEnd(10); for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i); } };
  const nameOf = (d) => String.fromCharCode(...d.subarray(0, 10)).trimEnd();
  const extra = (key, d, from = 0) => ({ family: FAMILY, model: id, [key]: toBase64(d), match: hashBytes(d.subarray(from)) });
  /** The sound's own bytes when it comes from a K4 or K4r. */
  function own(c, key, size, r) {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== size) return null;
    r.mapped.push(`all ${size} bytes (K4 family)`);
    return { data: Uint8Array.from(d), report: r };
  }

  // ---------------------------------------------------------------- single
  const waveOf = (n) => FEATURE.get(WAVES[n]) || `rom:${WAVES[n]}`;
  function waveFor(id0, what, r) {
    const w = String(id0 || 'saw');
    const rom = /^(rom|sample):(.*)$/.exec(w);
    if (rom) {
      const i = nearestName(rom[2], WAVES);
      if (i >= 0) { if (WAVES[i] !== rom[2]) r.approximated.push(`${what} wave ${rom[2]} → ${WAVES[i]}`); else r.mapped.push(`${what} wave`); return i; }
      r.approximated.push(`${what} wave ${rom[2]} → SAW 1 (no wave of that name)`);
      return WAVES.indexOf('SAW 1');
    }
    if (SYNTH[w]) { r.mapped.push(`${what} wave`); return WAVES.indexOf(SYNTH[w][0]); }
    const to = SYNTH[NEAR[w] || 'saw'][0];
    r.approximated.push(`${what} wave ${w} → ${to}`);
    return WAVES.indexOf(to);
  }

  function singleToCommon(d) {
    const { get } = io('single', d);
    const mode = get('cd');
    const used = mode ? [0, 1, 2, 3] : [0, 1];
    const osc = used.map((s) => ({ wave: waveOf(get(`s${s + 1}_24`)), on: get(`mute${s}`) === 0, coarse: get(`s${s + 1}_25`) - 24, fine: get(`s${s + 1}_28`) - 50, level: get(`s${s + 1}_2c`) / 100 }));
    const first = used.find((s) => osc[s].on && osc[s].level > 0) ?? 0;
    const S = (k) => get(`s${first + 1}_${k}`);
    const vibrato = used.some((s) => osc[s].on && get(`s${s + 1}_2a`));
    const lfoOn = get('f1_39') === 1;
    const range = get('c12');
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
      voice: { mode: get('ce') > 1 ? 'mono' : 'poly', bendUp: range, bendDown: range },
      osc,
      mix: { ring: get('cf') ? 1 : 0 },
      pitch: { lfo1: vibrato ? half(get('c1b')) : 0 },
      filter: { type: 'lpf', cutoff: get('f1_37') / 100, resonance: get('f1_38') / 7, keyTrack: half(get('f1_3c')), envDepth: half(get('f1_3d')), lfo2: lfoOn ? half(get('c1f')) : 0,
        env: { attack: get('f1_3f') / 100, decay: get('f1_40') / 100, sustain: Math.max(0, half(get('f1_41'))), release: get('f1_42') / 100 } },
      amp: { level: get('ca') / 100, env: { attack: S('2d') / 100, decay: S('2e') / 100, sustain: S('2f') / 100, release: S('30') / 100 } },
      lfo: [{ wave: SHAPES[get('c11')], rate: get('c14') / 100, fade: get('c16') / 100 }, { wave: SHAPES[get('c1c')], rate: get('c1d') / 100, fade: get('c1e') / 100 }],
      velocity: { on: S('31') !== 50 || get('f1_3a') !== 50, depths: { amp: half(S('31')), cutoff: half(get('f1_3a')) } },
      extra: extra('single', d, 10),
    };
  }

  function singleFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'single', 130, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 130 ? base : init.single());
    const { set } = io('single', d);
    named(d, c.name);
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    if (!all.length) all.push({ wave: 'saw' });
    if (all.length > 4) r.dropped.push(`${all.length - 4} oscillator(s) beyond the four sources`);
    const four = all.length > 2;
    set('cd', four ? 2 : 0);
    r.mapped.push(four ? 'Source mode DBL (four sources)' : 'Source mode NORM (two sources)');
    const a = c.amp || {};
    const vel = c.velocity?.depths || {};
    for (let s = 0; s < 4; s++) {
      const o = all[s];
      const k = (n) => `s${s + 1}_${n}`;
      set(`mute${s}`, o ? 0 : 1);
      if (!o) { set(k('2c'), 0); continue; }
      const what = `Source ${s + 1}`;
      set(k('24'), waveFor(o.wave, what, r));
      set(k('26'), 1);
      if (typeof o.coarse === 'number') { set(k('25'), clamp(o.coarse, -24, 24) + 24); if (Math.abs(o.coarse) > 24) r.approximated.push(`${what} ${o.coarse} semitones → ±24`); } else if (o.coarse) r.approximated.push(`${what} range ${o.coarse} → 0`);
      set(k('28'), clamp(o.fine ?? 0, -50, 50) + 50);
      if (o.sync) r.dropped.push('Oscillator sync');
      const balance = all.length === 2 ? c.mix?.balance ?? 0 : 0;
      set(k('2c'), clamp(100 * (o.level ?? 1) * (s === 0 ? Math.min(1, 1 - balance) : Math.min(1, 1 + balance)), 0, 100));
      if (a.env) for (const [n, x] of [['2d', a.env.attack], ['2e', a.env.decay], ['2f', a.env.sustain], ['30', a.env.release]]) if (x !== undefined) set(k(n), clamp(x * 100, 0, 100));
      if (typeof vel.amp === 'number') set(k('31'), clamp(vel.amp * 50, -50, 50) + 50);
      set(k('2a'), c.pitch?.lfo1 ? 1 : 0);
    }
    if (a.env) r.mapped.push('Envelope (every source)');
    if (typeof a.level === 'number') { set('ca', clamp(a.level * 100, 0, 100)); r.mapped.push('Volume'); }
    const f = c.filter;
    if (f) {
      if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass, open`);
      set('f1_37', f.type && f.type !== 'lpf' ? 100 : clamp((f.cutoff ?? 1) * 100, 0, 100));
      set('f1_38', clamp((f.resonance ?? 0) * 7, 0, 7));
      set('f1_3c', clamp((f.keyTrack ?? 0) * 50, -50, 50) + 50);
      set('f1_3d', clamp((f.envDepth ?? 0) * 50, -50, 50) + 50);
      if (f.env) { set('f1_3f', clamp((f.env.attack ?? 0) * 100, 0, 100)); set('f1_40', clamp((f.env.decay ?? 0) * 100, 0, 100)); set('f1_41', clamp((f.env.sustain ?? 1) * 50, 0, 50) + 50); set('f1_42', clamp((f.env.release ?? 0) * 100, 0, 100)); }
      if (typeof vel.cutoff === 'number') set('f1_3a', clamp(vel.cutoff * 50, -50, 50) + 50);
      const depth = f.lfo2 || f.lfo1 || 0;
      set('f1_39', depth ? 1 : 0);
      set('c1f', clamp(depth * 50, -50, 50) + 50);
      if (depth && !f.lfo2 && c.lfo?.[0]) lfoTo(1, c.lfo[0]);
      r.mapped.push('Filter 1 and its envelope');
    }
    function lfoTo(n, l) {
      const keys = n ? ['c1c', 'c1d', 'c1e'] : ['c11', 'c14', 'c16'];
      if (l.wave && SHAPE_FROM[l.wave] === undefined) r.approximated.push(`LFO ${n + 1} ${l.wave} → TRI`);
      set(keys[0], SHAPE_FROM[l.wave] ?? 0);
      if (l.rate !== undefined) set(keys[1], clamp(l.rate * 100, 0, 100));
      if (l.fade !== undefined) set(keys[2], clamp(l.fade * 100, 0, 100));
    }
    if (c.lfo?.[0]) { lfoTo(0, c.lfo[0]); r.mapped.push('LFO 1 → vibrato'); }
    if (c.lfo?.[1] && (f?.lfo2 || !f?.lfo1)) { lfoTo(1, c.lfo[1]); r.mapped.push('LFO 2 → LFO (filter)'); }
    set('c1b', clamp((c.pitch?.lfo1 ?? 0) * 50, -50, 50) + 50);
    if (c.pitch?.lfo2) r.dropped.push('LFO 2 to pitch');
    if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
    if (a.lfo1 || a.lfo2) r.dropped.push('LFO to level');
    set('cf', c.mix?.ring ? 1 : 0);
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    const v = c.voice || {};
    if (v.bendUp !== undefined || v.bendDown !== undefined) { set('c12', clamp(Math.max(v.bendUp ?? 0, v.bendDown ?? 0), 0, 12)); r.mapped.push('Bender range'); if ((v.bendUp ?? 0) !== (v.bendDown ?? 0)) r.approximated.push('Bend up and down → one range'); }
    if (v.mode) { set('ce', v.mode === 'poly' ? 0 : 2); if (v.mode === 'unison') r.approximated.push('Unison → SOL1'); }
    if (v.portamento?.on) r.dropped.push('Portamento');
    const fx = Object.values(c.effects || {}).filter((e) => e && e.type && (e.level ?? 1) > 0);
    if (fx.length) r.dropped.push(rack ? 'Effects (the K4r has none)' : `Effects ${fx.map((e) => e.type).join(' + ')} (choose or make an effect patch)`);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- multi
  function multiToCommon(d) {
    const { get } = io('multi', d);
    const parts = Array.from({ length: 8 }, (_, n) => {
      const g = (k) => get(`p${n + 1}${k}`);
      return { on: g('on') === 0, channel: g('ch'), program: g('single'), bank: 'internal', name: slotText(0, g('single')), low: g('lo'), high: g('hi'), level: g('level') / 100, transpose: g('trans') - 24, fine: g('tune') - 50 };
    });
    return { model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: 'multi', parts, extra: extra('multi', d, 10) };
  }
  function multiFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'multi', 76, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 76 ? base : init.multi());
    const { set } = io('multi', d);
    named(d, c.name);
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > 8) r.dropped.push(`${parts.length - 8} part(s) beyond the eight sections`);
    for (let n = 0; n < 8; n++) {
      const p = parts[n];
      const s = (k, v) => set(`p${n + 1}${k}`, v);
      s('on', p || !parts.length ? 0 : 1);
      if (!p) continue;
      if (Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16) s('ch', p.channel);
      s('lo', clamp(p.low ?? 0, 0, 127)); s('hi', clamp(p.high ?? 127, 0, 127));
      if (typeof p.level === 'number') s('level', clamp(p.level * 100, 0, 100));
      if (typeof p.transpose === 'number') s('trans', clamp(p.transpose, -24, 24) + 24);
      if (typeof p.fine === 'number') s('tune', clamp(p.fine, -50, 50) + 50);
      if (typeof p.pan === 'number' && p.pan) r.dropped.push('Part pans (a submix channel of the effect / output patch sets the pan)');
    }
    if (parts.length) { r.mapped.push('Sections: on, channel, zone, level, transpose, tune'); r.approximated.push('Singles left to choose (another instrument\'s program numbers do not apply)'); }
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- drum section
  function drumToCommon(d) {
    const { get } = io('drum', d);
    const notes = Array.from({ length: 61 }, (_, k) => ({ note: 36 + k, name: WAVES[get(`k${k}.w1`)], sound: WAVES[get(`k${k}.w1`)], level: get(`k${k}.l1`) / 100, fine: get(`k${k}.t1`) - 50 }));
    return { model: COMMON_MODEL, kind: 'rhythm', name: 'Drum section', notes, extra: extra('drum', d) };
  }
  function drumWave(name) {
    const exact = WAVES.findIndex((w) => w.toLowerCase() === String(name).trim().toLowerCase());
    if (exact >= 0) return [exact, true];
    const word = DRUM_WORDS.find(([re]) => re.test(name));
    if (word) return [WAVES.indexOf(word[1]), false];
    const i = nearestName(name, WAVES);
    return i >= 0 ? [i, false] : null;
  }
  function drumFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'drum', 682, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 682 ? base : init.drum());
    const { set } = io('drum', d);
    let exact = 0, near = 0, none = 0;
    for (const n of c?.notes || []) {
      if (typeof n?.note !== 'number') continue;
      const k = n.note - 36;
      if (k < 0 || k > 60) { r.dropped.push(`Note ${n.note} (the keys are 36-96)`); continue; }
      const w = drumWave(String(n.name || n.sound || n.label || n.wave || '').replace(/^rom:/, ''));
      if (!w) { none++; continue; }
      if (w[1]) exact++; else near++;
      set(`k${k}.w1`, w[0]); set(`k${k}.l1`, clamp((n.level ?? 1) * 100, 0, 100)); set(`k${k}.l2`, 0);
      set(`k${k}.t1`, clamp((n.coarse || 0) * 100 + (n.fine || 0), -50, 50) + 50);
      if (n.coarse) r.approximated.push('Pitches → tune, at most 50 up or down');
      if (n.pan) r.dropped.push('Pans (a submix channel sets the pan)');
    }
    if (exact) r.mapped.push(`${exact} sound(s) by name`);
    if (near) r.approximated.push(`${near} sound(s) by the nearest wave: listen and choose`);
    if (none) r.dropped.push(`${none} sound(s) with no wave like them`);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- effect patch
  function effectToCommon(d) {
    const effects = {};
    if (!rack) {
      const t = d[0] & 15;
      const level = (n) => Math.max(...Array.from({ length: 8 }, (_, s) => d[10 + 3 * s + n])) / 100;
      const [name, , , p3] = EFFECTS[t];
      if (t < 6) effects.reverb = { type: name, level: level(1), preDelay: d[1] / 7, time: d[2] / 7 };
      else if (t < 8) effects.delay = { type: name, level: level(1), feedback: d[1] / 7, time: d[3] / 31 };
      else if (t === 8) effects.modulation = { type: name, level: level(1), depth: d[1] / 7, rate: d[3] / 31 };
      else {
        const [one, two] = name.split(' + ');
        const second = level(2);
        const put = (n, lv, x) => { const k = /Reverb/.test(n) ? 'reverb' : /Delay/.test(n) ? 'delay' : 'modulation'; if (!effects[k]) effects[k] = { type: n, level: lv, ...x }; };
        put(one, level(1), /Delay/.test(one) ? { time: d[1] / 7 } : { depth: d[1] / 7 });
        put(two, second, { time: d[2] / 7 });
        effects.balance = p3 ? d[3] / 31 : undefined;
      }
    }
    return { model: COMMON_MODEL, kind: 'effect', name: rack ? 'Output patch' : EFFECTS[d[0] & 15][0], effects, extra: extra('effect', d) };
  }
  function effectFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'effect', 34, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 34 ? base : init.effect());
    if (rack) { r.dropped.push('Effects (the K4r has none)'); return { data: d, report: r }; }
    const fx = Object.entries(c?.effects || {}).filter(([, e]) => e && typeof e === 'object' && e.type && (e.level ?? 1) > 0).map(([slot, e]) => ({ e, kind: slot === 'reverb' || slot === 'delay' ? slot : effectKind(e.type) || 'chorus' }));
    const of = (k) => fx.find((x) => x.kind === k)?.e;
    const [rev, dly, cho, dist, fla] = [of('reverb'), of('delay'), of('chorus'), of('distortion') || of('overdrive'), of('flanger')];
    let t;
    if (dist) t = rev ? 11 : dly ? 10 : 9;
    else if (dly && (cho || fla)) t = 14;
    else if (rev) t = /revers/i.test(rev.type) ? 5 : /gate/i.test(rev.type) ? 4 : /plate/i.test(rev.type) ? 2 : /room/i.test(rev.type) ? 1 : 0;
    else if (dly) t = /pan|ping|cross|stereo/i.test(dly.type) ? 7 : 6;
    else if (cho || fla) t = 8;
    if (t === undefined) { for (const x of fx) r.dropped.push(`Effect ${x.e.type}`); return { data: d, report: tidy(r) }; }
    d[0] = t;
    EFFECTS[t].slice(1).forEach((p, i) => { d[1 + i] = p[1]; });
    const at7 = (i, v) => { if (typeof v === 'number') d[i] = clamp(v * 7, 0, 7); };
    if (t < 6) { at7(1, rev.preDelay); at7(2, rev.time); } else if (t < 8) { at7(1, dly.feedback); if (typeof dly.time === 'number') d[3] = clamp(dly.time * 31, 0, 31); } else if (t === 8) { const m = cho || fla; at7(1, m.depth); if (typeof m.rate === 'number') d[3] = clamp(m.rate * 31, 0, 31); } else at7(2, (rev || dly)?.time);
    const kept = t < 6 ? [rev] : t < 8 ? [dly] : t === 8 ? [cho || fla] : [dist || cho || fla, t === 11 ? rev : t === 9 ? fla : dly].filter(Boolean);
    for (let s = 0; s < 8; s++) { d[11 + 3 * s] = clamp((kept[0].level ?? 1) * 100, 0, 100); d[12 + 3 * s] = clamp(((kept[1] || kept[0]).level ?? 1) * 100, 0, 100); }
    r.approximated.push(`${kept.map((e) => e.type).join(' + ')} → ${EFFECTS[t][0]}`);
    for (const x of fx) if (!kept.includes(x.e)) r.dropped.push(`Effect ${x.e.type}`);
    return { data: d, report: tidy(r) };
  }

  return { singleToCommon, singleFromCommon, multiToCommon, multiFromCommon, drumToCommon, drumFromCommon, effectToCommon, effectFromCommon };
}
