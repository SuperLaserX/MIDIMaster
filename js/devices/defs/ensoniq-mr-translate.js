// Ensoniq MR-Rack, MR-61 / MR-76 and ZR-76 sounds, drum kits and performances <-> the shared model (core/mainlib/common.js).
//
// A sound is up to 16 layers, each with its own wave, two filters, output, three envelopes and LFO: the layers that are on
// become the oscillators, the first of them gives the filter, the envelopes and the LFO. The models hold the same bytes, so
// between them everything stays as it is (family "ensoniq-mr").
//
// The ASR-X keeps its sounds in the same bytes: it calls this with its own parameter module and what differs (U).
//
// Assumptions: times are taken as fractions of 0-99; a depth of 127 is full depth; 0 dB is full level.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, optionFeatures, placeFeatureReported, effectKind, nearestName, hashBytes, clamp } from './translate-helpers.js';
import { EFFECTS } from './ensoniq-mr-fw.js';
import * as MR from './ensoniq-mr-params.js';

const FULL = 127;
const LFO_WAVE = ['triangle', 'sine', 'sine', 'triangle', 'sine', 'saw', 'square', 'saw', 'saw'];
// family: whose bytes it takes as they are; drums, tunes: banks of single drums and of played sounds; kit, tune: the sounds taken when nothing fits
const UNITS = { family: 'ensoniq-mr', drums: (b) => b >= 11, tunes: (b) => b === 4 || b === 5, kit: [9, 0], tune: [4, 100], resonance: false, chorusBus: true };
const PLAIN = [[/^(SAW|SAWTOOTH)( WAVE)?$/i, 'saw'], [/^SQUARE( WAVE)?$/i, 'square'], [/^SINE( WAVE)?$/i, 'sine'], [/^TRIANGLE( WAVE)?$/i, 'triangle'], [/^(WHITE )?NOISE( LP| LOOP)?$/i, 'noise']];
const FX_FOR = { reverb: 'Hall Reverb', chorus: 'Chorus\u2192Rev', delay: 'DDL\u2192EQ', flanger: 'Flanger\u2192Rev', phaser: 'Phaser\u2192Rev', rotary: 'RotarySpeaker', tremolo: 'Dist\u2192DDL\u2192Trem', distortion: 'Dist\u2192Chorus', overdrive: 'Guitar Amp', pitch: 'Pitch Detuner', pitchshift: 'Pitch Detuner', wah: 'Dist\u2192AutoWah', eq: 'EQ\u2192Reverb', compressor: 'Comp\u2192Dist\u2192DDL' };
const indexOf = (name) => EFFECTS.findIndex((e) => e[0] === name);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const u = (v, max = FULL) => Math.max(0, Math.min(1, v / max));
const fromDb = (db) => Math.min(1, 10 ** (db / 20));
const toDb = (x, least) => (x <= 0 ? least : clamp(20 * Math.log10(x), least, 14));

export function mrTranslator(M, params, kitParams, perfParams, P = MR, U = UNITS) {
  const FAMILY = U.family;
  const src = P.SOURCE, waves = P.CLASSES[M.keys ? 'keys' : 'rack'].flatMap(([, w]) => w);
  const plain = (name) => PLAIN.find(([re]) => re.test(name.trim()))?.[1];
  const feats = optionFeatures('osc-wave', waves, M.id).map((f) => ({ ...f, id: plain(f.label) ?? f.id }));
  const waveId = (name) => plain(name) ?? `rom:${name}`;
  const exact = (key, d) => ({ family: FAMILY, model: M.id, [key]: toBase64(d), match: hashBytes(d) });
  const keep = (c, key, d, r) => { if (c.extra?.family !== FAMILY || !c.extra[key]) return false; d.set(fromBase64(c.extra[key]).subarray(0, d.length)); r.mapped.push(`all ${d.length} bytes (${c.extra.model === M.id ? 'the same model' : 'the same sound engine'})`); return true; };
  const saw = feats.find((f) => f.id === 'saw')?.value ?? waves[0][0];

  function wave(id, n, r, choices) {
    const at = P.layerAt(n), what = `Layer ${n + 1} wave`, name = String(id).startsWith('rom:') ? id.slice(4) : null;
    const own = name && feats.find((f) => norm(f.label) === norm(name));
    if (own) { r.mapped.push(what); return own.value; }
    const near = name ? nearestName(name, feats.map((f) => f.label)) : -1;
    const list = near >= 0 ? feats.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, list, near >= 0 ? list[near].id : 'saw', { apply: (d, v) => P.setWave(d, at, Number(v ?? saw)) }) ?? saw;
  }
  function effects(insert, level, sends) {
    const out = {};
    if (sends.reverb) out.reverb = { type: 'Global Reverb', level: sends.reverb };
    if (sends.chorus) out.modulation = { type: 'Global Chorus', level: sends.chorus };
    if (insert >= 0) { const name = EFFECTS[insert][0], kind = effectKind(name); out[/^(Hall|Large|Small|NonLin|Gated)/.test(name) ? 'reverb' : kind === 'delay' || /^DDL|DDL$/.test(name) ? 'delay' : 'modulation'] = { type: name, level }; }
    return out;
  }

  // ---------------------------------------------------------------- sounds
  const BUS_SENDS = [{}, { chorus: 0.5 }, { reverb: 0.25 }, { reverb: 0.5 }, { reverb: 0.75 }, {}];
  function toCommon(d) {
    const { get } = paramIO(params), g = (n, k) => get(d, `l${n + 1}${k}`), every = Array.from({ length: Math.max(1, d[P.COUNT]) }, (_, n) => n);
    const on = every.filter((n) => g(n, 'on') && g(n, 'on') !== 2), f = on[0] ?? 0;
    const env = (n, e) => { const l = (k) => g(n, `e${e}l${k}`), t = (k) => g(n, `e${e}t${k}`); return { attack: u(t(0), 99), decay: u(l(2) === l(4) ? t(1) : Math.min(99, t(1) + t(2) + t(3)), 99), sustain: u(l(4), Math.max(1, l(1), l(4))), release: u(t(4), 99) }; };
    const depth = (s, a, name) => (g(f, s) === src[name] ? g(f, a) / FULL : 0), nz = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x));
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.getText(d, P.NAME),
      voice: { mode: g(f, 'mono') ? 'mono' : 'poly', portamento: { on: !!g(f, 'glide'), time: u(g(f, 'glidetime')) }, bendUp: Math.abs(get(d, 'bendup')), bendDown: Math.abs(get(d, 'benddown')) },
      osc: every.map((n) => ({ on: on.includes(n) && g(n, 'vol') > -72, wave: waveId(P.waveName(g(n, 'wave'))), coarse: g(n, 'semi'), fine: Math.trunc((g(n, 'fine') * 50) / 128), level: fromDb(g(n, 'vol')) })),
      pitch: { lfo1: u(g(f, 'pitchlfo')), envDepth: g(f, 'pitchenv') / FULL, env: { attack: env(f, 1).attack, decay: env(f, 1).decay }, target: 'osc1+2' },
      filter: { type: 'lpf', slope: [12, 18, 24, 24, 24, 24, 24][g(f, 'filter')], ...(U.resonance ? resonant(g, f) : {}), cutoff: u(g(f, 'fc1')), keyTrack: g(f, 'fc1key') / 8, envDepth: u(g(f, 'fc1env')), lfo1: depth('fc1src', 'fc1amt', 'LFO'), env: env(f, 2) },
      amp: { level: Math.max(0, ...on.map((n) => fromDb(g(n, 'vol')))), lfo1: depth('ampsrc', 'ampamt', 'LFO'), pan: on.every((n) => Math.abs(g(n, 'pan')) < 2) ? 'off' : 'manual', env: env(f, 3) },
      lfo: [{ wave: LFO_WAVE[g(f, 'lfowave')] ?? 'triangle', rate: u(g(f, 'lforate'), 99), fade: u(g(f, 'lfodelay'), 99) }],
      effects: effects(P.soundInsert(d), u(d[P.INSERT + 0x14]), P.soundInsert(d) >= 0 ? nz({ reverb: u(d[P.INSERT + 0x13]), chorus: U.chorusBus ? u(d[P.INSERT + 0x12]) : 0 }) : BUS_SENDS[!U.chorusBus && get(d, 'bus') === 1 ? 0 : get(d, 'bus')] ?? {}),
      velocity: { on: true, depths: nz({ cutoff: depth('fc1src', 'fc1amt', 'Velocity'), level: depth('ampsrc', 'ampamt', 'Velocity') || u(g(f, 'e3lev'), 99) }) },
      extra: exact('sound', d),
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    if (keep(c, 'sound', d, r)) return { data: d, report: tidy(r), choices };
    const { set } = paramIO(params, r), sounding = (c.osc || []).filter((o) => o && o.on !== false), list = sounding.slice(0, P.LAYERS);
    if (sounding.length > P.LAYERS) r.dropped.push('Oscillators beyond sixteen');
    if (!list.length) list.push({ wave: 'saw' });
    const s = (x, max = FULL) => clamp((x ?? 0) * max, -max, max), bal = c.mix?.balance ?? 0, ph = c.pitch || {}, f = c.filter || {}, a = c.amp || {}, lfo = c.lfo?.[0], v = c.voice || {};
    P.setLayers(d, 1); P.setLayers(d, list.length);
    list.forEach((o, n) => {
      const p = (k, x, what) => set(d, `l${n + 1}${k}`, x, what);
      const env = (e, x) => {
        if (!x) return;
        const sus = clamp((x.sustain ?? 0) * FULL, 0, FULL);
        [FULL, sus, sus, sus].forEach((l, i) => p(`e${e}l${i + 1}`, l));
        [s(x.attack, 99), s(x.decay, 99), 0, 0, s(x.release ?? x.decay, 99)].forEach((t, i) => p(`e${e}t${i}`, Math.max(0, t)));
        p(`e${e}mode`, 0);
      };
      P.setWave(d, P.layerAt(n), Number(wave(o.wave || 'saw', n, r, choices)));
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} → two octaves`); }
      if (Math.abs(coarse) > 63) r.approximated.push(`Oscillator ${n + 1} pitch beyond the range: clipped`);
      p('on', 1); p('semi', clamp(coarse, -63, 63), 'Pitch'); p('fine', clamp(((o.fine ?? 0) * 128) / 50, -128, 127));
      p('vol', toDb((o.level ?? (n === 0 ? Math.min(1, 1 - bal) : n === 1 ? Math.min(1, 1 + bal) : 1)) * (a.level ?? 1), -72), 'Levels');
      for (const [sk, ak] of [['pitchsrc', 'pitchamt'], ['fc1src', 'fc1amt'], ['fc2src', 'fc2amt'], ['ampsrc', 'ampamt'], ['lforsrc', 'lforamt'], ['lfodsrc', 'lfodamt']]) { p(sk, 0); p(ak, 0); }
      p('pitchlfo', Math.abs(s(ph.lfo1)), ph.lfo1 ? 'Pitch LFO' : undefined); p('pitchenv', s(ph.envDepth), ph.envDepth ? 'Pitch envelope (ENV1)' : undefined);
      if (ph.envDepth) env(1, { ...ph.env, sustain: 0 });
      if (c.filter) {
        const steep = (f.slope ?? 24) >= 24, key = clamp((f.keyTrack ?? 0) * 8, -16, 16), cut = Math.max(0, s(f.cutoff ?? 1)), e = Math.max(0, s(f.envDepth));
        const q = U.resonance && (f.resonance || f.type === 'bpf');
        p('filter', q ? (f.type === 'bpf' ? 5 : 4) : steep ? 2 : f.slope >= 18 ? 1 : 0); p('link', 0);
        if (U.resonance) { p('q1', clamp((f.resonance ?? 0) * 50, 0, 50), f.resonance ? 'Resonance' : undefined); p('q2', 0); }
        p('fc1', cut, 'Filter cutoff'); p('fc2', steep ? cut : 0); p('fc1env', e, 'Filter envelope (ENV2)'); p('fc2env', steep ? e : 0); p('fc1key', key, 'Filter keyboard tracking'); p('fc2key', steep ? key : 0);
        const by = f.lfo1 ? ['LFO', f.lfo1, 'Filter LFO'] : c.velocity?.depths?.cutoff ? ['Velocity', c.velocity.depths.cutoff, 'Velocity to the filter'] : null;
        if (by) for (const k of steep ? [1, 2] : [1]) { p(`fc${k}src`, src[by[0]]); p(`fc${k}amt`, s(by[1]), by[2]); }
      }
      env(2, f.env); env(3, a.env);
      if (c.velocity?.depths?.level) p('e3lev', s(Math.abs(c.velocity.depths.level), 99), 'Velocity to the level');
      if (a.lfo1) { p('ampsrc', src.LFO); p('ampamt', s(a.lfo1), 'Amp LFO'); }
      if (lfo) {
        if (lfo.wave) p('lfowave', n ? { triangle: 0, sine: 2, saw: 5, square: 6 }[lfo.wave] ?? 0 : placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', lfo.wave, P.LFO_WAVES.map((label, value) => ({ value, label, id: [0, 2, 5, 6].includes(value) ? LFO_WAVE[value] : null })), 'triangle', { param: 'l1lfowave' }));
        if (lfo.rate !== undefined) p('lforate', s(lfo.rate, 99), 'LFO rate');
        p('lfodelay', s(lfo.fade, 99)); p('lfosync', 0); p('lfodepth', FULL);
      }
      if (v.mode) p('mono', v.mode === 'poly' ? 0 : 1);
      if (v.portamento) { p('glide', v.portamento.on ? 1 : 0); p('glidetime', s(v.portamento.time), 'Glide time'); }
    });
    if (typeof v.bendUp === 'number') set(d, 'bendup', clamp(Math.abs(v.bendUp), 0, 12), 'Bend range');
    if (typeof v.bendDown === 'number') set(d, 'benddown', clamp(Math.abs(v.bendDown), 0, 12));
    if (v.mode) { r.mapped.push('Voice mode'); if (v.mode === 'unison') r.approximated.push('Unison → Mono'); }
    if (f.type && f.type !== 'lpf' && !(U.resonance && f.type === 'bpf')) r.approximated.push(`Filter ${f.type} → low pass`);
    if (f.resonance && !U.resonance) r.dropped.push('Resonance (the filters have none)');
    if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
    if (c.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c.osc?.some((o) => o?.pulseWidth !== undefined || o?.pwmDepth)) r.dropped.push('Pulse width');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c.name) name(d, c.name);
    putEffects(c, d, r, (e) => P.setSoundInsert(d, e), (send) => set(d, 'bus', send), (rev) => { d[P.INSERT + 0x13] = clamp(rev * FULL, 0, FULL); });
    return { data: d, report: tidy(r), choices };
  }
  function resonant(g, f) { const m = g(f, 'filter'); return { type: m === 5 ? 'bpf' : 'lpf', resonance: m === 4 || m === 5 ? g(f, 'q1') / 50 : 0 }; }
  const name = (d, text) => P.putText(d, P.NAME, String(text).replace(/[^ -~]/g, '').slice(0, P.NAME_LENGTH).padEnd(P.NAME_LENGTH));
  /** Reverb or chorus alone goes by the buses to the global effects, anything else into the insert effect. */
  function putEffects(c, d, r, insert, bus, toReverb) {
    const list = Object.entries(c.effects || {}).filter(([, e]) => e && (e.level ?? 1) > 0 && e.on !== false).map(([k, e]) => [k === 'reverb' ? 'reverb' : effectKind(e.type) || (k === 'delay' ? 'delay' : k), e]);
    insert(-1); bus(list.length ? 0 : 5);
    if (!list.length) return;
    const reverb = list.find(([k]) => k === 'reverb'), lead = list.find(([k]) => k !== 'reverb' && FX_FOR[k]);
    for (const x of list) if (x !== lead && x !== reverb) r.dropped.push(`Effect ${x[1].type || x[0]}`);
    if (!lead && !reverb) return;
    if (!lead) { const l = reverb[1].level ?? 0.5; bus(l < 0.34 ? 2 : l < 0.67 ? 3 : 4); r.approximated.push(`Effect ${reverb[1].type || 'reverb'} → the global reverb`); return; }
    if (U.chorusBus && lead[0] === 'chorus' && !reverb) { bus(1); r.approximated.push(`Effect ${lead[1].type || 'chorus'} → the global chorus`); return; }
    const e = indexOf(FX_FOR[lead[0]]);
    insert(e);
    if (reverb) toReverb((reverb[1].level ?? 0.4) * 0.8);
    r.approximated.push(`Effect ${lead[1].type || lead[0]} → ${EFFECTS[e][0]}`);
  }

  // ---------------------------------------------------------------- drum kits
  const soundNames = (() => { // every named ROM sound, the single drums first
    const out = [];
    for (const b of P.ROM_BANKS(M.keys).sort((x, y) => U.drums(y) - U.drums(x) || x - y)) P.romNames(M.keys, b).forEach((n, i) => { if (n && !P.isKitName(n)) out.push([b, i, n.trim()]); });
    return out;
  })();
  const drums = soundNames.filter(([b]) => U.drums(b));
  function notesOf(d, base, list) {
    const { get } = paramIO(list), notes = [];
    for (let k = 0; k < P.KEYS; k++) {
      const n = P.FIRST_KEY + k, bank = d[base + P.KEY_AT + 6 * k], number = d[base + P.KEY_AT + 6 * k + 1], text = P.soundName(M.keys, bank, number);
      if (get(d, `kvol${n}`) <= -50) continue;
      notes.push({ note: n, wave: `rom:${text || `${bank}:${number}`}`, name: text || `${P.bankLabel(bank, M.keys)}:${number}`, coarse: get(d, `ktune${n}`), level: fromDb(get(d, `kvol${n}`)), pan: get(d, `kpan${n}`) / 64 });
    }
    return notes;
  }
  const kitToCommon = (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: P.getText(d, P.NAME), notes: notesOf(d, 0, kitParams), effects: {}, extra: exact('kit', d) });
  function kitFromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    if (keep(c, 'kit', d, r)) return { data: d, report: tidy(r), choices };
    const { set } = paramIO(kitParams, r), lo = P.FIRST_KEY, hi = lo + P.KEYS - 1;
    for (let n = lo; n <= hi; n++) set(d, `kvol${n}`, -50);
    const given = (c.notes || []).filter((n) => n && typeof n.note === 'number'), notes = given.filter((x) => x.note >= lo && x.note <= hi);
    if (given.length > notes.length) r.dropped.push(`${given.length - notes.length} drums outside keys ${P.keyName(lo)} to ${P.keyName(hi)}`);
    for (const x of notes) {
      const text = String(x.wave || x.name || x.sound || x.label || '').replace(/^rom:/, ''), p = (k, v) => set(d, `k${k}${x.note}`, v);
      let i = soundNames.findIndex(([, , n]) => norm(n) === norm(text));
      let at = soundNames[i];
      if (at) r.mapped.push(`Drum ${text}`);
      else {
        i = nearestName(text, drums.map(([, , n]) => n));
        at = drums[i >= 0 ? i : Math.max(0, nearestName(guess(x.note), drums.map(([, , n]) => n)))];
        r.approximated.push(`Drum ${text || x.note} → ${at[2]}`);
        choices.push({ what: `Drum ${P.keyName(x.note)}`, wanted: text || `note ${x.note}`, kind: 'osc-wave', id: `rom:${text}`, options: drums.map(([b, n, t]) => [b * 128 + n, `${P.bankLabel(b, M.keys)} ${t}`]), suggested: at[0] * 128 + at[1], apply: (q, v) => { const o = P.KEY_AT + 6 * (x.note - lo); q[o] = Number(v) >> 7; q[o + 1] = Number(v) & 127; } });
      }
      const o = P.KEY_AT + 6 * (x.note - lo);
      d[o] = at[0]; d[o + 1] = at[1];
      p('tune', clamp(x.coarse ?? 0, -64, 63)); p('vol', toDb(x.level ?? 1, -49)); p('pan', typeof x.pan === 'number' ? clamp(x.pan * 64, -64, 63) : 0);
      p('bus', 5);
    }
    if (c.name) name(d, c.name);
    if (Object.keys(c.effects || {}).length) { for (const x of notes) set(d, `kbus${x.note}`, 2); r.approximated.push('Effects → the global reverb, light'); }
    return { data: d, report: tidy(r), choices };
  }
  const guess = (note) => ({ 35: 'Kick', 36: 'Kick', 37: 'Side Stick', 38: 'Snare', 39: 'Clap', 40: 'Snare', 42: 'Cl Hat', 44: 'Ft Hat', 46: 'Op Hat', 49: 'Crash', 51: 'Ride', 53: 'Ride Bell', 54: 'Tambourine', 56: 'Cowbell' }[note] ?? (note < 38 ? 'Kick' : note < 51 ? 'Tom' : 'Block'));

  // ---------------------------------------------------------------- performances and track setups
  function perfToCommon(d) {
    const { get } = paramIO(perfParams);
    const parts = Array.from({ length: P.PARTS }, (_, t) => {
      const g = (k) => get(d, `p${t + 1}${k}`), bank = g('bank'), number = g('program'), rom = P.romNames(M.keys, bank)?.[number];
      return { label: `${M.keys ? 'Track' : 'Part'} ${t + 1}`, on: g('on') === 1 || g('on') === 3, channel: Math.min(15, g('channel')), name: P.soundName(M.keys, bank, number), program: { bank, number }, level: u(g('vol')), pan: g('pan') / 64,
        transpose: 12 * g('oct') + g('semi'), fine: Math.trunc((g('fine') * 50) / 128), low: g('low'), high: g('high'), rhythm: P.isKitName(rom) || (U === UNITS && bank === 10) };
    });
    const sends = { reverb: u(get(d, 'return')) };
    return { model: COMMON_MODEL, kind: 'performance', name: P.getText(d, P.NAME), keyMode: 'multi', parts, effects: effects(P.perfInsert(d), 1, sends), extra: exact('performance', d) };
  }
  function perfFromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), { set } = paramIO(perfParams, r);
    if (keep(c, 'performance', d, r)) return { data: d, report: tidy(r), choices: [] };
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > P.PARTS) r.dropped.push(`${parts.length - P.PARTS} parts beyond ${P.PARTS}`);
    for (let t = 0; t < P.PARTS; t++) {
      const p = parts[t], s = (k, v, what) => { if (v !== undefined && v !== null) set(d, `p${t + 1}${k}`, v, what); };
      s('on', p ? 1 : 0);
      if (!p) continue;
      const own = soundNames.find(([, , n]) => norm(n) === norm(p.name)), kit = p.rhythm, tunes = soundNames.filter(([b]) => U.tunes(b)), near = own ?? (kit ? null : tunes[nearestName(p.name || '', tunes.map(([, , n]) => n))]), any = clamp(p.program?.number ?? 0, 0, U.tune[1]);
      const [bank, number, text] = near ?? (kit ? [...U.kit, P.soundName(M.keys, ...U.kit)] : [U.tune[0], any, P.soundName(M.keys, U.tune[0], any)]);
      s('bank', bank); s('program', number);
      if (own) r.mapped.push('Sounds'); else r.approximated.push(`${M.keys ? 'Track' : 'Part'} ${t + 1} sound ${p.name || ''} → ${text}`);
      if (typeof p.channel === 'number') s('channel', p.channel & 15, 'MIDI channels');
      if (typeof p.level === 'number') s('vol', clamp(p.level * FULL, 0, FULL), 'Volumes');
      if (typeof p.pan === 'number') s('pan', clamp(p.pan * 64, -64, 63), 'Pans');
      if (typeof p.fine === 'number') s('fine', clamp((p.fine * 128) / 50, -128, 127));
      const tr = clamp(p.transpose ?? 0, -96, 96);
      s('oct', clamp(Math.trunc(tr / 12), -4, 4)); s('semi', tr - 12 * clamp(Math.trunc(tr / 12), -4, 4));
      if (typeof p.low === 'number') s('low', clamp(p.low, 21, 108)); if (typeof p.high === 'number') s('high', clamp(p.high, 21, 108), 'Key ranges');
    }
    if (c.name) name(d, c.name);
    return { data: d, report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon, kitToCommon, kitFromCommon, perfToCommon, perfFromCommon };
}
