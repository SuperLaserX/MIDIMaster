// Nord Electro 7 programs <-> the shared synth model (core/mainlib/common.js). A program translates as its main section, the loudest one that
// is on: an organ is nine sine partials at the drawbars' pitches, a piano or a sample a sampled wave, an Analog or FM sound its oscillators,
// filter and envelopes. Between two Electro 7 everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as D from './clavia-nordelectro7-data.js';

const FAMILY = 'clavia-nordelectro7', { P } = D, PARTS = ['organ', 'piano', 'synth'], CHAIN = { organ: 'O', piano: 'P', synth: 'S' }, g = (d, k) => P.read(d, k), HEAD_END = 44;
const FEET = [-12, 7, 0, 12, 19, 24, 28, 31, 36], PITCH = [FEET, [-12, 0, 12, 24, 19, 28, 36, null, null], [-12, -12, 0, 0, 0, 0, 12, 12, 19], FEET, FEET, FEET], FARF = 2;
const MODS = ['pan', 'pan', 'tremolo', 'wah', 'ring'], FXS = ['phaser', 'flanger', 'chorus', 'vibe', 'ensemble'], KIND = ['ac-piano', 'ac-piano', 'el-piano', 'keyboards', 'keyboards', 'keyboards'], MODE = ['poly', 'mono', 'legato'];
const WAVES = [['triangle'], ['saw'], ['pulse', 0], ['pulse', 0.34], ['pulse', 0.8], ['supersaw']];
const num = (v) => typeof v === 'number' && Number.isFinite(v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), round3 = (v) => Math.round(v * 1000) / 1000;
const mainOf = (d) => PARTS.filter((p) => g(d, `${p}On`)).sort((a, b) => g(d, `${b}Level`) - g(d, `${a}Level`))[0] ?? 'organ';
export const programCategory = (d) => ({ organ: 'organ', piano: KIND[g(d, 'type')] ?? 'ac-piano', synth: g(d, 'mode') ? 'other-synth' : 'none' })[mainOf(d)];
const osc = ([wave, pw], more = {}) => ({ on: true, wave, coarse: 0, fine: 0, level: 1, ...(pw === undefined ? {} : { pulseWidth: pw }), ...more });
/** The frequency of an FM operator as semitones; fixed frequencies count as none. */
const semisOf = (t) => (/Hz/.test(t) ? 0 : Math.round(12 * Math.log2(Number(t))));

function synthToCommon(d) {
  const r = (k) => g(d, k), mode = r('mode'), mix = { crossMod: 0 }, filtered = mode === 1 || (mode === 0 && r('filterOn') === 1), vel = {}; let list;
  const env = (x) => { const hold = r(`decay${x}`) === 127; return { attack: unit(r(`attack${x}`)), decay: hold ? 0 : unit(r(`decay${x}`)), sustain: hold ? 1 : unit(r(`sustain${x}`)), release: unit(r(`release${x}`)) }; };
  if (mode === 0) list = [osc([`sample:Sample ${r('sample') + 1}`])];
  else if (mode === 2) { mix.crossMod = unit(Math.max(r('fmAmt'), r('envB'), r('envS'))); list = [osc(['sine'], { coarse: semisOf(D.CARRIER[r('carB')]) }), osc(['sine'], { coarse: semisOf(D.MODULATOR[r('modB')]) })]; }
  else { const m = r('mix') / 20, b = r('waveB'), sup = r('waveA') === 5; list = [osc(WAVES[r('waveA')], { level: sup ? 1 : round3(Math.min(1, 1 - m)) })]; if (b && !sup) list.push(osc(b === 6 ? ['noise'] : WAVES[b - 1], { coarse: r('semi'), fine: Math.round(r('detune') * 1.5), level: round3(Math.min(1, 1 + m)) })); }
  if (r('dynamics')) vel.level = round3(r('dynamics') / 3); if (r('velOn')) vel.cutoff = round3((r('vel') + 1) / 3);
  return {
    osc: list, mix, voice: { mode: MODE[r('voice')] ?? 'poly', portamento: { on: r('glide') > 0, time: round3(r('glide') / 3) }, ...(r('unison') ? { unisonDetune: r('unison') * 8 } : {}) },
    pitch: { lfo1: r('vibOn') ? round3(r('vibAmt') / 50) : 0, envDepth: 0 }, lfo: [{ wave: 'sine', rate: unit(r('vibRate')) }],
    filter: filtered ? { type: 'lpf', slope: 24, cutoff: unit(r('freq')), resonance: unit(r('res')), keyTrack: round3(r('track') / 3), envDepth: unit(r('envAmt')), lfo1: 0, env: env('2') } : { type: 'lpf', slope: 24, cutoff: 1, resonance: 0, keyTrack: 0, envDepth: 0, lfo1: 0, env: env('2') },
    env: env(''), velocity: { on: Object.keys(vel).length > 0, depths: vel },
  };
}

/** What the Head Library keeps of a program: its file, name and place, not what is played now. */
const STORED = P.size + 36;
export function programToCommon(d, name) {
  const part = mainOf(d), model = g(d, 'organ'), e = (k) => g(d, k + CHAIN[part]), fx = {}, synth = part === 'synth' ? synthToCommon(d) : null, plain = { attack: 0, decay: 0, sustain: 1, release: 0 };
  const level = (n) => { const v = g(d, `bar${n + 1}I`); return model === FARF ? (v > 4 ? 1 : 0) : v / 8; };
  const list = synth?.osc ?? (part === 'organ' ? (PITCH[model] ?? FEET).flatMap((c, n) => (c === null ? [] : [osc(['sine'], { on: level(n) > 0, coarse: c, level: level(n) })])) : [osc([`rom:${D.PIANOS[g(d, 'type')] ?? D.PIANOS[0]} ${g(d, 'model') + 1}`])]);
  if (e('fx2On')) fx.modulation = { type: FXS[e('fx2Type')], rate: unit(e('fx2Rate')), level: unit(e('fx2Amt')) };
  if (e('fx1On')) fx[fx.modulation ? 'modulation2' : 'modulation'] = { type: MODS[e('fx1Type')], rate: unit(e('fx1Rate')), level: unit(e('fx1Amt')) };
  if (e('delOn')) fx.delay = { type: e('pong') ? 'ping-pong' : 'delay', time: Math.round(D.delayMs(e('delRate'))), feedback: unit(e('delFb')), level: unit(e('delMix')) };
  if (e('ampOn') && e('drive')) fx.distortion = { type: 'amp', level: unit(e('drive')) };
  if (e('compOn')) fx.compressor = { type: 'compressor', level: unit(e('comp')) }; if (g(d, 'verbOn')) fx.reverb = { type: D.REVERBS[g(d, 'verb')].toLowerCase(), level: unit(e('wet')) };
  if (g(d, 'rotorOn') && g(d, 'rotorSrc') === PARTS.indexOf(part)) fx.rotary = { type: 'rotary', level: 1 };
  return {
    model: COMMON_MODEL, kind: 'patch', name, voice: { ...(synth?.voice ?? { mode: 'poly' }), octave: g(d, part === 'organ' ? 'organOctU' : `${part}Oct`) }, osc: list, ...(synth ? { mix: synth.mix, pitch: synth.pitch, lfo: synth.lfo, filter: synth.filter, velocity: synth.velocity } : {}),
    amp: { level: unit(g(d, `${part}Level`)), lfo1: 0, lfo2: 0, pan: e('fx1On') && MODS[e('fx1Type')] === 'pan' ? 'auto' : 'off', env: synth?.env ?? plain }, ...(e('ampOn') ? { tone: { bass: e('low') / 60, treble: e('high') / 60 } } : {}),
    effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(HEAD_END, P.size)), program: toBase64(d.slice(0, STORED)) },
  };
}

const bare = (w) => String(w).replace(/^(rom|sample):/, ''), semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : Number(v) || 0);
/** [category, model] that a sampled wave's name means, or null. */
function pianoOf(w) {
  const t = bare(w), same = /^(.*) (\d+)$/.exec(t), k = same ? D.PIANOS.indexOf(same[1]) : D.PIANOS.indexOf(t); if (k >= 0) return [k, same ? clamp(Number(same[2]), 1, D.PIANO_MODELS) - 1 : 0];
  const r = [[/clav|harpsi|hps|cembalo/i, 3], [/wur|rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase|elec.*piano/i, 2], [/upright|honky/i, 1], [/piano|pno|grand/i, 0]].find(([re]) => re.test(t)); return r ? [r[1], 0] : null;
}
const nearest = (list, n) => list.reduce((b, t, i) => (!/Hz/.test(t) && Math.abs(semisOf(t) - n) < Math.abs(semisOf(list[b]) - n) ? i : b), 0);

/** init(): a fresh program; withName(d, name); stored(b): the program from the bytes that programToCommon keeps, or null. */
export function programFromCommon(c, { base, init, withName, stored }) {
  const r = emptyReport(), whole = c.extra?.family === FAMILY && c.extra.program ? stored(fromBase64(c.extra.program)) : null;
  if (whole) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = base ? Uint8Array.from(base) : init(), set = (k, v, what) => { if (!num(v)) return; P.write(d, k, Math.round(v)); if (what) r.mapped.push(what); }, U = (k, v, what) => { if (num(v)) set(k, fromUnit(clamp(v, 0, 1)), what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), rom = all.find((o) => /^(rom|sample):/.test(o.wave || '')), sines = all.length > 2 && all.every((o) => o.wave === 'sine') && !c.mix?.crossMod;
  const organ = sines || (rom && /organ|drawb/i.test(bare(rom.wave))), piano = !organ && rom ? pianoOf(rom.wave) : null, part = organ ? 'organ' : piano ? 'piano' : 'synth', x = CHAIN[part];
  for (const k of ['split', 'aux', 'delGlobal', 'compGlobal', 'verbSend', 'verbOn', 'rotorOn', 'set2']) set(k, 0); set('set1', 1); set('fxFocus', PARTS.indexOf(part));
  for (const p of PARTS) { set(`${p}On`, p === part ? 1 : 0); set(`${p}Zone`, 1); }
  if (part === 'organ') {
    const bars = Array(9).fill(0); let far = !!rom; for (const o of rom ? [] : all) { const [gap, n] = FEET.map((q, i) => [Math.abs(q - semi(o.coarse)), i]).sort((a, b) => a[0] - b[0])[0]; far ||= gap > 0; bars[n] = Math.max(bars[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
    if (rom) bars.fill(8, 0, 3); set('organ', 0); bars.forEach((v, n) => set(`bar${n + 1}I`, v)); (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
  } else if (part === 'piano') {
    set('type', piano[0]); set('model', piano[1]); set('variation', 0); set('pianoId', 0); (D.PIANOS.some((t) => bare(rom.wave).startsWith(t)) ? r.mapped : r.approximated).push(`Piano: ${D.PIANOS[piano[0]]} ${piano[1] + 1}`); if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the piano`);
  } else synthFrom(c, all, rom, { r, set, U });
  if (part !== 'synth') { if (c.filter) r.dropped.push('Filter (the synth section only)'); if (c.lfo?.length) r.dropped.push('LFOs'); const env = c.amp?.env; if (env && (env.attack > 0.05 || env.sustain < 0.95)) r.dropped.push('Envelopes (the synth section only)'); }
  if (num(c.voice?.octave)) set(part === 'organ' ? 'organOctU' : `${part}Oct`, clamp(Math.round(c.voice.octave), -6, 6), 'Octave'); if (num(c.amp?.level)) U(`${part}Level`, c.amp.level, 'Level');
  for (const k of ['fx1On', 'fx2On', 'delOn', 'ampOn', 'compOn']) set(k + x, 0); if (c.tone && (c.tone.bass || c.tone.treble)) { set(`ampOn${x}`, 1); set(`ampType${x}`, 0); set(`low${x}`, clamp(c.tone.bass ?? 0, -1, 1) * 60); set(`high${x}`, clamp(c.tone.treble ?? 0, -1, 1) * 60); set(`mid${x}`, 0); set(`drive${x}`, 0); r.mapped.push('Bass and treble'); }
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = String(e.type || k).toLowerCase(), what = `Effect ${t}`, fx = (n, type) => { set(`fx${n}Type${x}`, type); U(`fx${n}Rate${x}`, e.rate); U(`fx${n}Amt${x}`, e.level); set(`fx${n}On${x}`, 1, what); };
    const two = /phas/.test(t) ? 0 : /flang/.test(t) ? 1 : /ensemble/.test(t) ? 4 : /chor/.test(t) ? 2 : /vibe|univ/.test(t) ? 3 : -1, one = /trem/.test(t) ? 2 : /pan/.test(t) ? 0 : /wah/.test(t) ? 3 : /ring/.test(t) ? 4 : -1;
    if (two >= 0) fx(2, two); else if (one >= 0) fx(1, one); else if (/rotary|leslie/.test(t)) { set('rotorSrc', PARTS.indexOf(part)); set('rotorOn', 1, what); } else if (/comp/.test(t)) { U(`comp${x}`, e.level); set(`compOn${x}`, 1, what); }
    else if (/dist|drive|fuzz|amp/.test(t)) { if (!g(d, `ampOn${x}`)) set(`ampType${x}`, 0); U(`drive${x}`, e.level); set(`ampOn${x}`, 1, what); }
    else if (/delay|echo|ping/.test(t) || k === 'delay') { U(`delMix${x}`, e.level); U(`delFb${x}`, e.feedback ?? 0.25); set(`pong${x}`, /ping/.test(t) ? 1 : 0); if (num(e.time)) { const ms = e.time <= 1 ? e.time * 1000 : e.time; let best = 0; for (let i = 0; i < 128; i++) if (Math.abs(D.delayMs(i << 7) - ms) < Math.abs(D.delayMs(best << 7) - ms)) best = i; set(`delRate${x}`, best << 7); } set(`delOn${x}`, 1, what); }
    else if (/rev|room|stage|hall|plate|spring|cath/.test(t) || k === 'reverb') { for (const s of 'OPS') U(`wet${s}`, e.level); set('verb', /spring/.test(t) ? 0 : /room/.test(t) ? 1 : /stage|plate/.test(t) ? 2 : /cath/.test(t) ? 4 : 3); set('verbOn', 1, what); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}

function synthFrom(c, all, rom, { r, set, U }) {
  const o = all.find((q) => q.wave !== 'noise') ?? all[0], p = all.find((q) => q !== o), waveOf = (q) => { const w = q.wave || 'saw', pw = q.pulseWidth ?? 0; return w === 'supersaw' ? 5 : /^tri|sine/.test(w) ? 0 : w === 'pulse' || w === 'square' ? (pw > 0.6 ? 4 : pw > 0.17 ? 3 : 2) : 1; };
  const fm = !rom && (c.mix?.crossMod || 0) > 0 && all.filter((q) => q.wave === 'sine').length > 1; set('mode', rom ? 0 : fm ? 2 : 1); set('detune', 0); set('semi', 0); set('mix', 0); set('waveB', 0);
  if (rom) { const n = /^Sample (\d+)$/.exec(bare(rom.wave)); set('sample', n ? clamp(Number(n[1]), 1, 16384) - 1 : 0); set('sampleId', 0); (n ? r.mapped : r.approximated).push(n ? 'Sample number' : `${bare(rom.wave)} → a sample by its number: choose one the unit has`); if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the sampled one`); }
  else if (fm) { set('alg', 0); set('carB', nearest(D.CARRIER, semi(o.coarse))); for (const k of ['modB', 'modS']) set(k, nearest(D.MODULATOR, semi(p.coarse))); U('fmAmt', c.mix.crossMod); r.approximated.push('FM'); }
  else if (o) {
    if (o.wave === 'noise') { set('waveA', 1); set('waveB', 6); set('mix', 20, 'Noise'); } else { set('waveA', waveOf(o)); (o.wave === 'sine' ? r.approximated : r.mapped).push(o.wave === 'sine' ? 'Sine → triangle' : 'Waveform'); }
    if (p && o.wave !== 'supersaw' && o.wave !== 'noise') { const a = o.level ?? 1, b = p.level ?? 1; set('waveB', p.wave === 'noise' ? 6 : Math.min(4, waveOf(p)) + 1); set('semi', clamp(semi(p.coarse) - semi(o.coarse), -24, 24)); set('detune', clamp(Math.abs((p.fine || 0) - (o.fine || 0)) / 1.5, 0, 30)); set('mix', clamp(b - a, -1, 1) * 20, 'Second oscillator'); }
    if (all.length > 2) r.dropped.push(`${all.length - 2} more oscillator(s)`);
  }
  const v = c.voice || {}, f = c.filter, vel = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  if (v.mode) set('voice', Math.max(0, MODE.indexOf(v.mode)), 'Play mode'); set('glide', v.portamento && v.portamento.on !== false ? Math.max(1, Math.round(clamp(v.portamento.time ?? 0, 0, 1) * 3)) : 0); set('unison', v.mode === 'unison' || num(v.unisonDetune) ? clamp(Math.round((v.unisonDetune ?? 12) / 8), 1, 3) : 0);
  set('filterOn', f && (!rom || f.cutoff < 1) ? 1 : 0); if (f) { if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`); U('freq', f.cutoff, 'Filter frequency'); U('res', f.resonance, 'Resonance'); if (num(f.keyTrack)) set('track', clamp(f.keyTrack, 0, 1) * 3); U('envAmt', Math.abs(f.envDepth || 0)); if (f.envDepth < 0) r.approximated.push('Inverted filter envelope: upwards'); }
  for (const [e, k, what] of [[f?.env, '2', 'Filter envelope'], [c.amp?.env, '', 'Amp envelope']]) if (e) { const hold = (e.sustain ?? 1) >= 0.99; U(`attack${k}`, e.attack ?? 0, what); set(`decay${k}`, hold ? 127 : Math.min(126, fromUnit(clamp(e.decay ?? 0, 0, 1)))); U(`sustain${k}`, hold ? 0 : e.sustain); U(`release${k}`, e.release ?? 0); }
  const vib = Math.abs(c.pitch?.lfo1 || 0); set('vibOn', vib > 0 ? 1 : 0); set('vibAmt', clamp(vib, 0, 1) * 50); if (vib) { U('vibRate', c.lfo?.[0]?.rate, 'Vibrato'); } if (f?.lfo1) r.dropped.push('LFO to filter'); if (c.lfo?.length > 1) r.dropped.push('LFO 2'); if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  if (c.velocity) { set('dynamics', clamp(Math.abs(vel.level || 0), 0, 1) * 3, 'Velocity'); const q = clamp(Math.abs(vel.cutoff || 0), 0, 1); set('velOn', q > 0.05 ? 1 : 0); set('vel', clamp(Math.round(q * 3) - 1, 0, 2)); }
}
