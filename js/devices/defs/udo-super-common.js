// UDO Super 6, Super Gemini and Super 8 from their owner's manuals: one definition for the three. Their programs are encrypted and were not read.
//   patch                 every control of the front panel that has a MIDI message (Super Gemini and Super 8: once for each layer)
//   performance           what a Super Gemini or Super 8 has once for both layers
//   play                  pedals, octave, tuning, programs, sequences
// The units take and send control changes and NRPNs. No message reads or stores a patch, so the page cannot know what the unit plays: Send makes them the same.
// Waveform files (.ws6) are made on the Waveforms page and copied to the drive of the unit. docs/devices/udo-super-6.md
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { bandLimit, normalize } from '../../core/wavetable/dsp.js';
import { fitTable } from '../../core/wavetable/hook.js';
import { sineTable, withFrames } from '../../core/wavetable/table.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { drivePage, driveFiles } from './udo-drive.js';
import { demoDrive } from './udo-drive-demo.js';
import { tables, TOP, MIDDLE, wide, nrpnMessages, WAVE, WAVE_TOP, readWave, writeWave } from './udo-super-data.js';

const FAMILY = 'udo-super', range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), u8 = (d) => Uint8Array.from(d);
const rd = (d, o) => d[o] | (d[o + 1] << 8), wr = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8; };
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const percent = (v) => `${(100 * v / TOP).toFixed(1)} %`, signed = (v) => { const p = 100 * (v - MIDDLE) / (v < MIDDLE ? MIDDLE : TOP - MIDDLE); return `${p > 0 ? '+' : ''}${p.toFixed(1)} %`; };
const typed = (t) => { const m = /-?\d+([.,]\d+)?/.exec(String(t)); return m ? Number(m[0].replace(',', '.')) : null; };
const unPercent = (t) => { const n = typed(t); return n === null ? null : clamp(Math.round(n * TOP / 100), 0, TOP); }, unSigned = (t) => { const n = typed(t); return n === null ? null : clamp(Math.round(MIDDLE + n * (n < 0 ? MIDDLE : TOP - MIDDLE) / 100), 0, TOP); };

/** The rows of a table with their places in the data, and the parameters of the page. */
function layoutOf(rows, section) {
  let size = 0; const placed = rows.map((r) => { const x = { ...r, offset: size }; size += r.slider ? 2 : 1; return x; });
  const params = placed.map((r) => ({
    key: r.key, label: r.label, group: r.group, section, offset: r.offset, help: `${r.help}${r.coarse ? '' : `. CC ${r.cc}${r.slider ? `, NRPN ${1024 + r.cc}` : ''}`}`,
    ...(r.options ? { options: r.options, control: 'list' } : r.slider ? { size: 2, min: 0, max: TOP, control: 'knob', knobScale: 'raw', get: (d) => rd(d, r.offset), set: (d, v) => wr(d, r.offset, clamp(v, 0, TOP)), format: r.centre ? signed : percent, parse: r.centre ? unSigned : unPercent } : { min: 0, max: 127, control: 'knob' }),
  }));
  return { rows: placed, by: new Map(placed.map((r) => [r.key, r])), byCc: new Map(placed.map((r) => [r.cc, r])), params, size };
}
const read = (d, r) => (r.slider ? rd(d, r.offset) : d[r.offset]), put = (d, r, v) => { if (r.slider) wr(d, r.offset, clamp(Math.round(v), 0, TOP)); else d[r.offset] = v; };
/** The option that a value of the unit means: ranges start at the numbers of the manual. */
const optionOf = (r, v) => r.options.reduce((best, [o]) => (o <= v ? o : best), r.options[0][0]);
const messages = (r, d, ch) => (r.slider ? nrpnMessages(ch, r.cc, rd(d, r.offset)) : [[0xb0 | ch, r.cc, d[r.offset]]]);
/** What control changes say about a table: each 7-bit message, and the four messages of an NRPN. */
function listener(table) {
  const at = {};
  return (raw, d, ch) => {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ch) return null; const [, cc, v] = raw, s = (at[ch] ??= { hi: 127, lo: 127, msb: 0 });
    if (cc === 99) { s.hi = v; return null; } if (cc === 98) { s.lo = v; return null; } if (cc === 100 || cc === 101) { s.hi = 127; return null; }
    let r, x; if (cc === 6 || cc === 38) { r = s.hi === 8 ? table.byCc.get(s.lo) : null; if (!r?.slider) return null; if (cc === 6) { s.msb = v; if (read(d, r) >> 7 === v) return null; x = v << 7; } else x = (s.msb << 7) | v; }
    else { r = table.byCc.get(cc); if (!r) return null; if (r.slider && read(d, r) >> 7 === wide(v) >> 7) return null; x = r.slider ? wide(v) : r.options ? optionOf(r, v) : v; }
    if (read(d, r) === x) return null; const o = u8(d); put(o, r, x); return o;
  };
}
/** The start sound: a sawtooth through the open filter. Values of ours, not of UDO's init patch. */
const START = { wave1: 21, range1: 64, wave2: 21, range2: 64, tune2: MIDDLE, mix: 0, pan: MIDDLE, pw: MIDDLE, cutoff: 13000, filtsrc: 0, level: 13000, ampmode: 0, s1: TOP, s2: TOP, a1: 0, a2: 0, d1: 6000, d2: 6000, r1: 3000, r2: 3000, lforate: 8000, lfo2rate: 8000, pitchto: 43, perfto: 43, bendpitch: 2731, dtime: 6000, dfeed: 4000, octave: 51, tempo: 6000, layertune: MIDDLE, perftune: MIDDLE, express: 127, clockdiv: 64, lfo2trig: 0 };
function startOf(table, more = {}) { const d = new Uint8Array(table.size), all = { ...START, ...more }; for (const r of table.rows) put(d, r, r.options ? (r.options.some(([o]) => o === all[r.key]) ? all[r.key] : r.options[0][0]) : all[r.key] ?? 0); return d; }

// ------------------------------------------------------------------ Head Library
const WAVE_OF = { 0: 'sine', 21: 'saw', 43: 'square', 64: 'triangle', 85: 'noise', 107: 'square' }, WAVE_TO = { sine: 0, saw: 21, supersaw: 21, square: 43, pulse: 43, triangle: 64, 'triangle-mod': 64, noise: 85 };
const FEET = { 0: -36, 21: -24, 43: -12, 64: 0, 85: 12, 107: 24 };
const LFO1 = { s6: { 0: 'triangle', 21: 'square', 43: 'sample-hold', 64: 'saw', 85: 'sine', 107: 'sine' }, gem: { 0: 'triangle', 21: 'saw-down', 43: 'sample-hold', 64: 'square', 85: 'sine', 107: 'sine' } };
const VOICE = { s6: { 0: 'poly', 26: 'poly', 51: 'unison', 77: 'legato', 102: 'mono' }, gem: { 0: 'mono', 32: 'legato', 64: 'poly', 96: 'poly' } };
const VOICE_TO = { s6: { poly: 26, unison: 51, legato: 77, mono: 102 }, gem: { mono: 0, legato: 32, poly: 64, unison: 0 } };
function translator(table, kind, id, name) {
  const get = (d, k) => { const r = table.by.get(k); return r ? read(d, r) : undefined; }, unit = (d, k) => Math.round(1000 * get(d, k) / TOP) / 1000, both = (d, k) => Math.round(1000 * (get(d, k) - MIDDLE) / MIDDLE) / 1000;
  const env = (d, n) => ({ attack: unit(d, `a${n}`), decay: unit(d, `d${n}`), sustain: unit(d, `s${n}`), release: unit(d, `r${n}`) });
  /** Every setting by its name, for the other models. */
  const settings = (d) => Object.fromEntries(table.rows.map((r) => [r.key, r.options ? r.options.find(([o]) => o === read(d, r))?.[1] : read(d, r)]));
  function toCommon(d) {
    const mix = both(d, 'mix'), one = get(d, 'wave1'), two = get(d, 'wave2'), lfoOnly = get(d, 'range2') === 0, sub = lfoOnly && get(d, 'mode2') > 0;
    const osc = [{ wave: one === 107 ? 'saw' : get(d, 'super') ? 'supersaw' : WAVE_OF[one], coarse: FEET[get(d, 'range1')], level: Math.min(1, 1 - mix), ...(get(d, 'super') ? { control1: unit(d, 'pw') } : {}) }];
    if (!lfoOnly) osc.push({ wave: WAVE_OF[two], coarse: FEET[get(d, 'range2')], fine: Math.round(both(d, 'tune2') * (kind === 's6' ? 1000 : 700)), level: Math.min(1, 1 + mix), sync: get(d, 'mode2') === 85, ...(two === 107 ? { pulseWidth: unit(d, 'pw'), pwmDepth: unit(d, 'pwm') } : {}) });
    else if (sub) osc.push({ wave: kind === 'gem' && get(d, 'mode2') === 85 ? 'sine' : 'square', coarse: FEET[get(d, 'range1')] - 12, level: Math.min(1, 1 + mix) });
    const amp = get(d, 'ampmode'), to = { 0: 'osc1', 43: 'osc1+2', 85: 'osc2' }[get(d, 'pitchto')], chorus = get(d, 'chorus');
    return {
      model: COMMON_MODEL, kind: 'patch', voice: { mode: VOICE[kind][get(d, 'voice')], portamento: { on: get(d, 'porta') > 0, time: unit(d, 'porta') }, bendUp: Math.round(12 * unit(d, 'bendpitch')), bendDown: Math.round(12 * unit(d, 'bendpitch')) }, osc,
      mix: { balance: clamp(mix, -1, 1), crossMod: unit(d, 'xmod') }, pitch: { lfo1: unit(d, 'pitchlfo'), lfo2: unit(d, 'lfo2pitch'), envDepth: unit(d, 'pitchenv'), target: to },
      filter: { type: 'lpf', slope: 24, cutoff: unit(d, 'cutoff'), resonance: unit(d, 'reso'), keyTrack: { 0: 0, 43: 0.5, 85: 1 }[get(d, 'track')], envDepth: unit(d, 'filtenv'), lfo1: unit(d, 'filtlfo'), lfo2: unit(d, 'lfo2filt'), env: env(d, get(d, 'filtsrc') === 85 ? 2 : 1) },
      amp: { level: unit(d, 'level'), lfo1: unit(d, 'amplfo'), env: amp ? { attack: 0, decay: 0, sustain: 1, release: amp === 85 ? 0.3 : 0 } : env(d, 2) },
      lfo: [{ wave: LFO1[kind][get(d, 'lfowave')], rate: unit(d, 'lforate'), fade: unit(d, 'lfodelay') }, { rate: unit(d, 'lfo2rate') }],
      effects: { ...(chorus ? { modulation: { type: 'chorus', level: { 32: 0.4, 64: 0.7, 96: 1 }[chorus] } } : {}), ...(get(d, 'dlevel') ? { delay: { type: 'stereo', time: unit(d, 'dtime'), feedback: unit(d, 'dfeed'), level: unit(d, 'dlevel') } } : {}) },
      extra: { family: FAMILY, model: name, unit: id, kind, data: toBase64(d), settings: settings(d), match: hashBytes(d) },
    };
  }
  function fromCommon(c) {
    const r = emptyReport(), d = startOf(table), x = c?.extra, mine = x?.family === FAMILY, has = (v) => Number.isFinite(v);
    if (mine && x.kind === kind && x.data) { const b = fromBase64(x.data); if (b.length === table.size) { r.mapped.push('Patch (exact)'); return { data: u8(b), report: r }; } }
    if (mine && x.settings) {
      const lost = []; const same = { Square: 'Square', Triangle: 'Triangle', Random: 'Random' };
      for (const [k, v] of Object.entries(x.settings)) {
        const row = table.by.get(k); if (!row) { if (typeof v === 'number' ? v && v !== MIDDLE : v !== undefined && !/^(Off|Sine|Sixteenth notes)$/.test(v)) lost.push(k); continue; }
        if (typeof v === 'number') { if (!row.options) put(d, row, v); continue; }
        const hit = row.options.find(([, t]) => t === v) ?? (k === 'mode2' || k === 'lfo2trig' ? table.by.get(k).options[['mode2', 'lfo2trig'].includes(k) ? OTHER[k](v, x.settings) : 0] : k === 'lfowave' && !same[v] ? row.options.find(([, t]) => /sawtooth/i.test(t)) : k === 'pwmsrc' ? row.options.find(([, t]) => t === 'LFO 1') : k === 'unison' ? row.options[1] : k === 'voice' ? row.options.find(([, t]) => t === 'Solo') : null);
        if (hit) { put(d, row, hit[0]); if (hit[1] !== v) r.approximated.push(`${row.group} ${row.label}: ${v} as ${hit[1]}`); }
      }
      // the high-pass filter: a switch and a slider, or the slider alone; DDS 2 Tune: 10 semitones, or 7
      if (kind === 'gem') { if (/^Off/.test(x.settings.hpf ?? '')) put(d, table.by.get('hpfreq'), 0); } else if (x.settings.hpfreq > 0) put(d, table.by.get('hpf'), 43);
      if (has(x.settings.tune2)) put(d, table.by.get('tune2'), MIDDLE + (x.settings.tune2 - MIDDLE) * (kind === 's6' ? 0.7 : 10 / 7));
      r.mapped.push('All settings that both have'); if (lost.length) r.dropped.push(`${lost.length} settings that only the other model has`); return { data: d, report: tidy(r) };
    }
    const M = (k, v, what) => { const row = table.by.get(k); if (!row || !has(v)) return; put(d, row, clamp(v, 0, 1) * TOP); r.mapped.push(what); }, choose = (k, v) => put(d, table.by.get(k), v);
    const oscs = (c?.osc ?? []).filter((o) => o && o.on !== false), feet = (n, low) => Object.entries(FEET).filter(([o]) => Number(o) >= low).reduce((b, [o, s]) => (Math.abs(s - n) < Math.abs(FEET[b] - n) ? Number(o) : b), 64);
    oscs.slice(0, 2).forEach((o, i) => {
      const n = i + 1, w = String(o.wave ?? 'saw'), coarse = Number(o.coarse) || 0; choose(`wave${n}`, WAVE_TO[w] ?? 21); if (WAVE_TO[w] === undefined) r.approximated.push(`Oscillator ${n}: ${w} as sawtooth`); else r.mapped.push(`Oscillator ${n}: ${w}`);
      const f = feet(coarse, i ? 21 : 0); choose(`range${n}`, f); const rest = 100 * (coarse - FEET[f]) + (Number(o.fine) || 0);
      if (i) { const span = kind === 's6' ? 1000 : 700; put(d, table.by.get('tune2'), MIDDLE + MIDDLE * clamp(rest / span, -1, 1)); if (rest) r.approximated.push('Oscillator 2 tune'); if (o.sync) choose('mode2', 85); if (has(o.pulseWidth) && /square|pulse/.test(w)) { choose('wave2', 107); M('pw', o.pulseWidth, 'Pulse width'); M('pwm', o.pwmDepth, 'Pulse width modulation'); } } else { if (rest) r.dropped.push('Tune of oscillator 1'); if (w === 'supersaw') { choose('super', 85); M('pw', o.control1 ?? 0.4, 'Detune'); } }
    });
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillators beyond two`);
    const [o1, o2] = oscs, bal = has(c?.mix?.balance) ? c.mix.balance : o2 ? ((o2.level ?? 1) - (o1.level ?? 1)) / Math.max(0.01, (o1.level ?? 1) + (o2.level ?? 1)) : -1; put(d, table.by.get('mix'), MIDDLE + MIDDLE * clamp(bal, -1, 1)); M('xmod', c?.mix?.crossMod, 'Cross modulation'); if (c?.mix?.ring) { if (kind === 'gem') choose('mode2', 43); else r.dropped.push('Ring modulation'); }
    const p = c?.pitch ?? {}, f = c?.filter ?? {}, a = c?.amp ?? {}, abs = (v) => (has(v) ? Math.abs(v) : undefined); M('pitchlfo', abs(p.lfo1), 'Pitch by LFO 1'); M('lfo2pitch', abs(p.lfo2), 'Pitch by LFO 2'); M('pitchenv', abs(p.envDepth), 'Pitch by envelope'); if (p.target === 'osc2') choose('pitchto', 85);
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} as low-pass`); M('cutoff', f.cutoff, 'Cutoff'); M('reso', f.resonance, 'Resonance'); if (has(f.keyTrack)) choose('track', f.keyTrack > 0.75 ? 85 : f.keyTrack > 0.25 ? 43 : 0); M('filtenv', abs(f.envDepth), 'Filter by envelope'); if (f.envDepth < 0) choose('mode1', 43); M('filtlfo', abs(f.lfo1), 'Filter by LFO 1'); M('lfo2filt', abs(f.lfo2), 'Filter by LFO 2');
    for (const [e, n, what] of [[f.env, 1, 'Filter'], [a.env, 2, 'Amplifier']]) if (e) for (const [k, t] of [['a', 'attack'], ['d', 'decay'], ['s', 'sustain'], ['r', 'release']]) M(k + n, e[t], `${what} ${t}`);
    M('level', a.level, 'Level'); M('amplfo', abs(a.lfo1), 'Volume by LFO 1');
    const [l1, l2] = c?.lfo ?? []; if (l1) { M('lforate', l1.rate, 'LFO 1 rate'); M('lfodelay', l1.fade, 'LFO 1 delay'); if (l1.wave) { const w = { random: 'sample-hold', 'saw-up': 'saw' }[l1.wave] ?? l1.wave, e = Object.entries(LFO1[kind]).find(([o, t]) => t === w && Number(o) < 85) ?? (/saw/.test(w) ? Object.entries(LFO1[kind]).find(([, t]) => /saw/.test(t)) : null); choose('lfowave', e ? Number(e[0]) : 0); if (e?.[1] !== w) r.approximated.push(`LFO 1 ${w} as ${e?.[1] ?? 'triangle'}`); } } if (l2) M('lfo2rate', l2.rate, 'LFO 2 rate');
    const v = c?.voice ?? {}; if (VOICE_TO[kind][v.mode] !== undefined) { choose('voice', VOICE_TO[kind][v.mode]); r.mapped.push(`Voices: ${v.mode}`); } if (v.portamento) M('porta', v.portamento.on === false ? 0 : v.portamento.time, 'Portamento'); if (has(v.bendUp)) M('bendpitch', v.bendUp / 12, 'Bend range');
    const fx = c?.effects ?? {}, on = (e) => e && (e.level ?? 1) > 0, mod = on(fx.chorus) ? fx.chorus : on(fx.modulation) ? fx.modulation : null; if (mod) { choose('chorus', (mod.level ?? 1) > 0.85 ? 96 : (mod.level ?? 1) > 0.5 ? 64 : 32); if (/chorus|ensemble/i.test(String(mod.type ?? 'chorus'))) r.mapped.push('Chorus'); else r.approximated.push(`${mod.type} as chorus`); }
    if (on(fx.delay)) { M('dtime', has(fx.delay.ms) ? fx.delay.ms / 1000 : fx.delay.time, 'Delay time'); M('dfeed', fx.delay.feedback, 'Delay feedback'); M('dlevel', fx.delay.level ?? 1, 'Delay level'); } if (on(fx.reverb)) r.dropped.push('Reverb');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
/** Texts that the two kinds word differently: the option at the same place. */
const OTHER = { mode2: (t, s) => (/^Normal/.test(t) ? 0 : /^Sync/.test(t) ? 2 : s.range2 === 'LFO' ? 1 : 0), lfo2trig: () => 2 };

// ------------------------------------------------------------------ the page for waveform files
export const wavetables = (drive, { ext = '.ws6', size = WAVE, osc = 'DDS 1', hold = 'PATCH' } = {}) => ({
  page: 'Waveforms', frameLength: size, frames: 1, depth: 16, names: { length: 40, chars: /[A-Za-z0-9_-]/ },
  init: () => sineTable(size, 'w1_sine'),
  /** One cycle, nothing above harmonic 512, at full level. */
  fit: (t) => { const x = fitTable(t, { frameLength: size, frames: { min: 1, max: 1 }, depth: 16, float: true }).table; return withFrames(x, normalize(x.frames.map((f) => bandLimit(f, WAVE_TOP, { dc: false })), { per: 'frame' })); },
  note: `Alternative waveforms for ${osc}: one cycle of ${size} samples, 16 bits.`,
  help: `Save as ${ext}: the file gets nothing above harmonic 512 and full level, as UDO asks. Name it w1_name to w16_name, without spaces. Then switch the unit off, hold ${hold} and switch it on: the drive ${drive} appears on the computer. Copy the file to its folder waveforms or alt_waveforms in place of the file with the same number.`,
  files: [{ ext, label: 'UDO waveform', read: (buffer, name) => [{ name: String(name ?? '').replace(/\.[^.]+$/, ''), frameLength: size, frames: [readWave(buffer, size)] }], write: (t) => writeWave(normalize([bandLimit(t.frames[0], WAVE_TOP, { dc: false })], { per: 'frame' })[0]) }],
});

// ------------------------------------------------------------------ the definition
/** One unit. kind: 's6' (Super 6) or 'gem' (Super Gemini, Super 8); drive: the name of its drive. */
export function makeUdo({ id, name, kind, drive }) {
  const gem = kind === 'gem', kinds = gem ? ['usg', 'xsg'] : ['s6'], T = tables(kind), patch = layoutOf(T.patch, 'patch'), perf = gem ? layoutOf(T.performance, 'performance') : null;
  const groups = (table) => [...new Set(table.rows.map((r) => r.group))].map((group) => ({ group })), all = (table, d, ch) => table.rows.flatMap((r) => messages(r, d, ch));
  const TR = translator(patch, kind, id, name);
  function sound(key, label, step) {
    const hear = listener(patch), ch = (ctx) => (chOf(ctx) + step) & 15;
    return {
      key, page: label, icon: step ? '◇' : '◆', label, size: patch.size, cols: 4, needs: 'cc', init: () => startOf(patch), params: patch.params, layout: groups(patch), sections: [{ key: 'patch', label: 'Panel' }], name: () => '', category: () => 'none',
      note: `Press Send first: the editor cannot read what the ${name} plays. Then each change is heard. ${gem ? `It uses ${step ? 'the MIDI channel after the one' : 'the MIDI channel'} set on the Connect page.` : 'Store on the unit: hold a button 1-8 for 3 seconds.'}`,
      groupInfo: { 'DDS 1': { note: 'The modulation matrix and the choice of the alternative waveform have no MIDI messages.' } },
      sendParam: (p, _v, d, ctx) => messages(patch.by.get(p.key), d, ch(ctx)), receive: (raw, d, ctx) => hear(raw, d, ch(ctx)),
      sendAll: { label: 'Send', title: 'All settings of this page. Nothing is stored', memory: false, build: (d, ctx) => all(patch, d, ch(ctx)) }, toSyx: null, ...TR,
      actions: [{ label: 'Init', title: 'A simple start sound. Nothing is sent before you change something or press Send', run: (api) => api.setData(startOf(patch)) }],
    };
  }
  const performance = () => { const hear = listener(perf); return {
    key: 'performance', page: 'Performance', icon: '▣', label: 'Performance', size: perf.size, cols: 4, needs: 'cc', init: () => startOf(perf), params: perf.params, layout: groups(perf), sections: [{ key: 'performance', label: 'Performance' }], name: () => '', mainlib: false, generator: false,
    note: 'Settings for both layers. Single, dual and split are chosen on the unit.', sendParam: (p, _v, d, ctx) => messages(perf.by.get(p.key), d, chOf(ctx)), receive: (raw, d, ctx) => hear(raw, d, chOf(ctx)), sendAll: { label: 'Send', title: 'All settings of this page. Nothing is stored', memory: false, build: (d, ctx) => all(perf, d, chOf(ctx)) }, toSyx: null,
  }; };

  // pedals, tuning, programs: nothing here belongs to a patch
  const ctl = layoutOf(T.controllers, 'play'), at = { program: ctl.size, bank: ctl.size + 1, seq: ctl.size + 2, bend: ctl.size + 3, coarse: ctl.size + 4, fine: ctl.size + 5 };
  const rpn = (ch, n, msb, lsb = null) => [[0xb0 | ch, 101, 0], [0xb0 | ch, 100, n], [0xb0 | ch, 6, msb], ...(lsb === null ? [] : [[0xb0 | ch, 38, lsb]])];
  const letters = 'ABCDEFGH', place = (i) => (gem ? String(i + 1) : `${i + 1}: ${letters[i >> 4]}${((i >> 3) & 1) + 1}-${(i & 7) + 1}`);
  const extra = { control: 'list', section: 'play' }, semis = (n) => `${n > 0 ? '+' : ''}${n}`;
  const program = (d, ch) => (d[at.program] ? [...(d[at.bank] ? [[0xb0 | ch, 0, d[at.bank] - 1]] : []), [0xc0 | ch, d[at.program] - 1]] : []);
  const more = [
    { ...extra, key: 'program', label: 'Program change', group: 'Select', offset: at.program, options: [[0, '-'], ...range(128).map((i) => [i + 1, place(i)])], noRandom: true, send: (_v, ctx, d) => program(d, chOf(ctx)), help: gem ? 'The manual does not say if it loads a performance or a patch' : 'Bank and patch in the order of the buttons. The manual does not give the numbers' },
    { ...extra, key: 'bank', label: 'Bank select', group: 'Select', offset: at.bank, options: [[0, 'Not sent'], ...range(128).map((i) => [i + 1, String(i)])], noRandom: true, send: () => [], help: 'CC 0. It goes out with the next program change' },
    { ...extra, key: 'seq', label: 'Load sequence', group: 'Select', offset: at.seq, options: [[0, '-'], ...range(16).map((i) => [i + 1, String(i + 1)])], noRandom: true, send: (v, ctx) => (v ? [[0xb0 | chOf(ctx), 14, v - 1]] : []), help: 'CC 14: one of the 16 sequences of the unit' },
    { ...extra, key: 'bend', label: 'Pitch bend range', group: 'Tuning', offset: at.bend, options: range(13).map((i) => [i, `${i} semitones`]), send: (v, ctx) => rpn(chOf(ctx), 0, v), help: 'RPN 0' },
    { ...extra, key: 'coarse', label: 'Coarse tune', group: 'Tuning', offset: at.coarse, options: range(25).map((i) => [i, semis(i - 12)]), send: (v, ctx) => rpn(chOf(ctx), 2, clamp(Math.round(64 + (v - 12) * 64 / 12), 0, 127)), help: 'RPN 2, semitones' },
    { key: 'fine', label: 'Fine tune', group: 'Tuning', section: 'play', offset: at.fine, size: 2, min: 0, max: TOP, control: 'knob', knobScale: 'raw', get: (d) => rd(d, at.fine), set: (d, v) => wr(d, at.fine, v), format: (v) => signed(v).replace('%', 'cents'), parse: unSigned, send: (v, ctx) => rpn(chOf(ctx), 1, v >> 7, v & 127), help: 'RPN 1, 100 cents up and down' },
  ];
  const startPlay = () => { const d = new Uint8Array(ctl.size + 7); d.set(startOf(ctl)); d[at.bend] = 2; d[at.coarse] = 12; wr(d, at.fine, MIDDLE); return d; }, hearPlay = listener(ctl);
  const play = {
    key: 'play', page: 'Play', icon: '♬', label: 'Play', size: ctl.size + 7, cols: 4, needs: 'cc', init: startPlay, params: [...more, ...ctl.params], layout: ['Select', 'Tuning', 'Controllers'].map((group) => ({ group })), sections: [{ key: 'play', label: 'Play' }], name: () => '', mainlib: false, generator: false,
    note: `After a program change the other pages do not show the new sound: the ${name} does not tell it.`,
    sendParam: (p, _v, d, ctx) => { const r = ctl.by.get(p.key); return r ? messages(r, d, chOf(ctx)) : []; },
    receive: (raw, d, ctx) => { if ((raw[0] & 15) !== chOf(ctx)) return null; if ((raw[0] & 0xf0) === 0xc0) { if (d[at.program] === raw[1] + 1) return null; const o = u8(d); o[at.program] = raw[1] + 1; return o; } if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 14 && raw[2] < 16) { const o = u8(d); o[at.seq] = raw[2] + 1; return o; } return hearPlay(raw, d, chOf(ctx)); },
    toSyx: null,
    actions: [
      { label: 'Manual mode', title: 'The unit then plays what its own panel shows (CC 59)', run: (api) => api.send([0xb0 | chOf(api.ctx), 59, 64]) },
      { label: 'Notes off', title: 'Ends all notes', run: (api) => api.send((gem ? [0, 1] : [0]).flatMap((n) => { const c = (chOf(api.ctx) + n) & 15; return [[0xb0 | c, 64, 0], [0xb0 | c, 123, 0]]; })) },
    ],
  };
  const objects = gem ? [sound('upper', 'Upper layer', 0), sound('lower', 'Lower layer', 1), performance(), play] : [sound('patch', 'Patch', 0), play];

  const names = new Map([...patch.rows, ...(perf?.rows ?? []), ...ctl.rows].map((r) => [r.cc, r]));
  function describe(raw) { if ((raw?.[0] & 0xf0) !== 0xb0) return null; const r = names.get(raw[1]); return r ? `${name} ${r.group} ${r.label}: ${r.options ? r.options.find(([o]) => o === optionOf(r, raw[2]))[1] : raw[2]}` : null; }
  /** The demo unit: it takes the messages of the manual and answers nothing. */
  function simulate(o = {}) {
    const base = o.channel ?? 0, tablesOf = [[patch, 0], ...(gem ? [[patch, 1], [perf, 0]] : []), [ctl, 0]].map(([table, step]) => ({ hear: listener(table), ch: (base + step) & 15, data: startOf(table) })), st = { parts: tablesOf, other: [] };
    return { state: st, handle(b) { for (const p of tablesOf) p.data = p.hear(b, p.data, p.ch) ?? p.data; if ((b[0] & 0xf0) !== 0xb0 || !names.has(b[1])) st.other.push([...b]); return []; } };
  }
  const can = ['cc', 'notes', 'pc', 'bend', 'touch'];
  return {
    simulate, fromDocs: true, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 1, objects, describe, isOwn: () => false, recognise: () => false, wavetables: wavetables(drive), files: driveFiles(kinds),
    pages: [drivePage({ kinds, drive, unlock: 'To write files, switch the unit off, hold PATCH and switch it on. Then connect USB.', demoFiles: () => demoDrive(kinds, drive) })], deviceIds: id === 'udo-super-6' ? [id] : ['udo-super-gemini', 'udo-super-8'],
    link: () => ({ key: 'midi', label: 'USB or MIDI IN', short: 'MIDI', can, note: `The ${name} takes and sends its controls, notes and program changes. It has no messages to read or store a patch.` }), linkNeeds: { sysex: `System Exclusive, which the manual of the ${name} does not describe`, reply: `messages to read its memories, which the ${name} does not have` },
    unitSetup: [
      { name: 'MIDI CH', value: 'The channel chosen here', where: 'SHIFT, MIDI CH, then a button 1-8 or A-H', need: 'everything here.', required: true, ...(gem ? { more: 'This is the upper layer. The lower layer has the next channel, so do not use 16.' } : {}) },
      { name: 'TX/RX E', value: 'Button 2 lit', where: 'SHIFT, TX/RX E, then button 2', need: 'every setting that the editor sends.', required: true, more: 'Light buttons 1 and 3 too, and the pages follow the panel of the unit in full resolution.' },
      { name: 'TX/RX P', value: 'Button 2 lit', where: 'SHIFT, TX/RX P, then button 2', need: 'program changes.' },
      { name: 'One connection', value: 'USB or MIDI sockets', where: 'At the back', need: gem ? 'reliable messages. The two together are not supported.' : 'reliable messages. Do not send to both at the same time.' },
    ],
    coverage: `Edits ${gem ? 'both layers' : 'the patch'} live: every panel control that has a MIDI message, sliders in 14 bits, both ways. ${gem ? 'Performance settings, program' : 'Program'} changes, tuning, pedals. Reads the ${gem ? 'patch and performance' : 'patch'} files on its drive and writes them one at a time, with a copy first. Makes .ws6 waveform files. The unit has no messages to read or store patches. From UDO's manual, not checked on hardware.`,
    midiNotes: [
      'Sliders go as NRPN (CC 99 = 8, CC 98 = the control number, CC 6 and 38 = the value, 0 to 16383). Switches go as control changes.',
      ...(gem ? ['The upper layer is on the MIDI channel of the unit, the lower layer on the next one.'] : ['MPE: the unit then takes a channel for each note. Polyphonic expression is the source PED/CV of the modulation matrix.']),
      'Not by MIDI: the modulation matrix, the choice of the alternative waveform, storing. The global settings by NRPN 2051-2056 are not sent: the manual does not say which data byte counts.',
    ],
    _test: { patch, perf, ctl, startOf, listener, TR, wide },
  };
}
