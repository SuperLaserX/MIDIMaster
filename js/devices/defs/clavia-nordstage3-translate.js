// Nord Stage 3 programs <-> the shared synth model (core/mainlib/common.js). A program translates as its main section: the synth, the
// piano or the organ that is on in the panel in focus. Between two Stage 3 everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName } from './translate-helpers.js';
import * as D from './clavia-nordstage3-data.js';

const FAMILY = 'clavia-nordstage3', { P } = D, PARTS = ['organ', 'piano', 'synth'];
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], VOX = [-12, 0, 12, 24];
const num = (v) => typeof v === 'number' && Number.isFinite(v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), round3 = (v) => Math.round(v * 1000) / 1000;
const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : Number(v) || 0), isRom = (o) => /^(rom|sample):/.test(o?.wave || ''), bare = (w) => String(w).replace(/^(rom|sample):/, '');
const CLASSIC = [['sine'], ['triangle'], ['saw'], ['pulse', 0], ['pulse', 0.34], ['pulse', 0.8], ['saw'], ['pulse', 0]], MIXED = { 5: ['sine'], 6: ['triangle'], 7: ['saw'], 8: ['pulse', 0], 10: ['noise'], 11: ['noise'] };
const LFO = ['triangle', 'saw', 'saw-down', 'square', 'sample-hold'], FILTER = [['lpf', 12], ['lpf', 24], ['lpf', 24], ['lpf', 24], ['bpf', 24], ['hpf', 24]], MODE = ['poly', 'legato', 'mono'];
const wave = ([w, pw]) => ({ on: true, wave: w, coarse: 0, fine: 0, level: 1, ...(pw === undefined ? {} : { pulseWidth: pw }) });

function synthToCommon(d, s) {
  const g = (k) => P.read(d, k + s), config = g('config'), ctrl = round3(unit(g('ctrl'))), gap = g('pitch') - 12, bank = g('bank'), n = g('wave');
  const one = bank === 0 ? wave(CLASSIC[n] ?? CLASSIC[2]) : { on: true, wave: bank === 4 ? `sample:Sample ${n + 1}` : bank === 3 ? 'supersaw' : `rom:${D.WAVES[bank][n] ?? D.WAVES[1][0]}`, coarse: 0, fine: 0, level: 1 };
  const osc = [one], mix = { crossMod: 0 };
  if (config === 1) one.coarse = Math.round((g('ctrl') * 24) / 127); else if (config === 2) one.control1 = ctrl; else if (config === 3) { one.sync = true; one.control1 = ctrl; } else if (config === 4) osc.push({ ...one, coarse: gap });
  else if (MIXED[config]) { one.level = round3(1 - ctrl); osc.push({ ...wave(MIXED[config]), coarse: gap, level: ctrl }); } else if (config === 12 || config === 13) { mix.crossMod = ctrl; osc.push({ ...wave(['sine']), coarse: gap }); } else if (config === 14) { mix.ring = ctrl; osc.push({ ...wave(['sine']), coarse: gap, level: 0 }); }
  const env = (k) => { const hold = g(`${k}D`) === 127; return { attack: unit(g(`${k}A`)), decay: hold ? 0 : unit(g(`${k}D`)), sustain: hold ? 1 : 0, release: unit(g(`${k}R`)) }; };
  const mod = g('freqMod') / 60, om = g('oscMod') / 60, [type, slope] = FILTER[g('filter')], vel = {}, wheel = P.morph(d, `freq${s}`, 0), uni = g('unison');
  if (g('ampVel')) vel.level = round3(g('ampVel') / 3); if (mod < 0) vel.cutoff = round3(-mod);
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: MODE[g('voice')] || 'poly', portamento: { on: g('glide') > 0, time: unit(g('glide')) }, ...(uni ? { unisonDetune: uni * 8 } : {}) }, osc, mix,
    pitch: { lfo1: config === 1 && om < 0 ? round3(-om) : 0, envDepth: config === 1 && om > 0 ? round3(om) : 0 }, lfo: [{ wave: LFO[g('lfoWave')], rate: unit(g('lfoRate')) }],
    filter: { type, slope, cutoff: unit(g('freq')), resonance: unit(g('res')), keyTrack: round3(g('track') / 3), envDepth: round3(Math.max(0, mod)), lfo1: unit(g('freqLfo')), env: env('mod') },
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: env('amp') }, velocity: { on: Object.keys(vel).length > 0, depths: vel }, ...(wheel ? { controller: { depths: { cutoff: clamp(wheel / 127, -1, 1) } } } : {}),
  };
}

/** The section a program is about: on, in the panel in focus (or the other), loudest first. */
function mainOf(d) {
  const f = P.read(d, 'focus'), on = P.read(d, 'panels');
  for (const i of [f, 1 - f]) if (on & (i + 1)) { const s = D.SLOTS[i], list = PARTS.filter((p) => P.read(d, `${p}On${s}`)).sort((a, b) => P.read(d, `${b}Level${s}`) - P.read(d, `${a}Level${s}`)); if (list.length) return { s, part: list[0] }; }
  return { s: D.SLOTS[f], part: 'organ' };
}
const KIND = ['ac-piano', 'ac-piano', 'el-piano', 'keyboards', 'keyboards', 'keyboards'];
export const programCategory = (d) => { const m = mainOf(d); return m.part === 'organ' ? 'organ' : m.part === 'piano' ? KIND[P.read(d, `type${m.s}`)] ?? 'ac-piano' : 'other-synth'; };
const FX1 = ['auto-pan', 'tremolo', 'ring', 'wah', 'auto-wah', 'auto-wah'], FX2 = ['phaser', 'phaser', 'flanger', 'vibe', 'chorus', 'chorus'];

/** What the Head Library keeps of a program: its file, name and place, not what is played now. */
const STORED = P.size + 36;
export function programToCommon(d, name) {
  const { s, part } = mainOf(d), g = (k) => P.read(d, k + s), me = PARTS.indexOf(part), synth = part === 'synth' ? synthToCommon(d, s) : null, x = g('organPreset') & 1 ? 'II' : 'I', model = g('organ');
  const organ = () => (model === 2 ? [{ on: true, wave: 'rom:Farf organ', coarse: 0, fine: 0, level: 1 }] : (model === 1 ? VOX : SEMIS).map((c, n) => { const v = P.read(d, `bar${n + 1}${x}${s}`); return { on: v > 0, wave: 'sine', coarse: c, fine: 0, level: v / 8 }; }));
  const osc = synth ? synth.osc : part === 'organ' ? organ() : [{ on: true, wave: `rom:${D.PIANOS[g('type')] ?? D.PIANOS[0]}`, coarse: 0, fine: 0, level: 1 }];
  const use = (k) => g(`${k}On`) && g(`${k}Src`) === me, fx = {}, plain = { lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } };
  if (use('fx2')) fx.modulation = { type: FX2[g('fx2Type')], rate: unit(g('fx2Rate')), level: unit(g('fx2Amt')) };
  if (use('fx1')) fx[fx.modulation ? 'modulation2' : 'modulation'] = { type: FX1[g('fx1Type')], rate: unit(g('fx1Rate')), level: unit(g('fx1Amt')) };
  if (use('del')) fx.delay = { type: g('pong') ? 'ping-pong' : 'delay', time: Math.round(D.delayMs(g('delRate'))), feedback: unit(g('delFb')), level: unit(g('delMix')) };
  if (use('amp') && g('ampType') < 4) fx.distortion = { type: 'amp', level: unit(g('ampDrive')) };
  if (use('rot')) fx.rotary = { type: 'rotary', level: 1 };
  if (g('verbOn')) fx.reverb = { type: g('verb') > 3 ? 'hall' : 'room', level: unit(g('wet')) };
  if (g('compOn')) fx.compressor = { type: 'compressor', level: unit(g('comp')) };
  return { ...(synth || { model: COMMON_MODEL, kind: 'patch' }), name, osc, voice: { ...(synth?.voice || { mode: 'poly' }), octave: g(`${part}Oct`) }, amp: { ...(synth?.amp || plain), level: unit(g(`${part}Level`)) }, effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(D.HEAD_END, P.size)), program: toBase64(d.slice(0, STORED)) } };
}

const pianoOf = (w) => { const t = bare(w), same = D.PIANOS.indexOf(t); return same >= 0 ? same : ([[/clav|harpsi/i, 3], [/wur|rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase/i, 2], [/upright/i, 1], [/piano|pno|grand/i, 0]].find(([re]) => re.test(t)) || [0, -1])[1]; };

/** init(): a fresh program; withName(d, name); stored(b): the program from the bytes that programToCommon keeps, or null. */
export function programFromCommon(c, { base, init, withName, stored }) {
  const r = emptyReport(), whole = c.extra?.family === FAMILY && c.extra.program ? stored(fromBase64(c.extra.program)) : null;
  if (whole) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = base ? Uint8Array.from(base) : init();
  P.write(d, 'panels', 1); P.write(d, 'focus', 0); P.write(d, 'split', 0); P.write(d, 'dualKb', 0);
  const set = (id, v, what) => { if (!num(v)) return; P.write(d, `${id}A`, Math.round(v)); if (what) r.mapped.push(what); }, U = (id, v, what) => { if (num(v)) set(id, fromUnit(clamp(v, 0, 1)), what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), rom = all.find(isRom), known = rom && D.WAVES.findIndex((l) => l.includes(bare(rom.wave))), piano = rom && known < 0 ? pianoOf(rom.wave) : -1;
  const sines = all.length > 2 && all.every((o) => o.wave === 'sine') && !c.mix?.crossMod, part = piano >= 0 ? 'piano' : sines || (rom && known < 0 && /organ|drawb/i.test(rom.wave)) ? 'organ' : 'synth';
  for (const p of PARTS) { set(`${p}On`, p === part ? 1 : 0); set(`${p}Zone`, 9); }
  if (part === 'piano') { set('type', piano, 'Piano'); set('model', 0); set('variation', 0); P.write(d, 'pianoIdA', 0); if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the piano`); }
  if (part === 'organ') {
    const bars = Array(9).fill(0); let far = !!rom;
    for (const o of rom ? [] : all) { const [gap, n] = SEMIS.map((x, i) => [Math.abs(x - semi(o.coarse)), i]).sort((a, b) => a[0] - b[0])[0]; far ||= gap > 0; bars[n] = Math.max(bars[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
    if (rom) bars.fill(8, 0, 3);
    set('organ', 0); set('organPreset', 0); bars.forEach((v, n) => set(`bar${n + 1}I`, v)); (far ? r.approximated : r.mapped).push('Drawbars');
  }
  if (part === 'synth') synthFrom(c, all, { r, set, U, d, known, rom }); else { if (c.filter) r.dropped.push('Filter (the synth section only)'); if (c.lfo?.length) r.dropped.push('LFOs'); }
  if (num(c.voice?.octave)) set(`${part}Oct`, clamp(Math.round(c.voice.octave), -6, 6), 'Octave');
  if (num(c.amp?.level)) U(`${part}Level`, c.amp.level, 'Level');
  const me = PARTS.indexOf(part);
  for (const id of ['fx1On', 'fx2On', 'delOn', 'ampOn', 'rotOn', 'verbOn', 'compOn']) set(id, 0);
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue;
    const t = String(e.type || k).toLowerCase(), lvl = fromUnit(clamp(e.level, 0, 1)), what = `Effect ${t}`;
    const two = /phas/.test(t) ? 0 : /flang/.test(t) ? 2 : /vibe|univ/.test(t) ? 3 : /chor|ensemble/.test(t) ? 4 : -1, one = /ring/.test(t) ? 2 : /trem/.test(t) ? 1 : /pan/.test(t) ? 0 : /auto-?\s*wah|touch/.test(t) ? 4 : /wah/.test(t) ? 3 : -1;
    const fx = (n, type) => { set(`fx${n}Type`, type); set(`fx${n}Src`, me); set(`fx${n}Amt`, lvl); if (num(e.rate)) U(`fx${n}Rate`, e.rate); if (n === 1) set('fx1Clk', 0); set(`fx${n}On`, 1, what); };
    if (/delay|echo|ping/.test(t) || k === 'delay') { set('delOn', 1, what); set('delSrc', me); set('delClk', 0); set('delMix', lvl); U('delFb', e.feedback); if (num(e.time)) { const ms = e.time <= 1 ? e.time * 1000 : e.time; let best = 0; for (let i = 0; i < 128; i++) if (Math.abs(D.delayMs(i << 7) - ms) < Math.abs(D.delayMs(best << 7) - ms)) best = i; set('delRate', best << 7); } set('pong', /ping/.test(t) ? 1 : 0); }
    else if (/rev|hall|room|plate/.test(t) || k === 'reverb') { set('verbOn', 1, what); set('wet', lvl); set('verb', /hall|plate/.test(t) ? 4 : 0); } else if (/rotary|leslie/.test(t)) { set('rotOn', 1, what); set('rotSrc', me); } else if (/compress/.test(t)) { set('compOn', 1, what); set('comp', lvl); }
    else if (two >= 0) fx(2, two); else if (one >= 0) fx(1, one); else if (/dist|drive|fuzz|amp/.test(t)) { set('ampOn', 1, what); set('ampSrc', me); set('ampType', 0); set('ampDrive', lvl); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}

function synthFrom(c, all, { r, set, U, d, known, rom }) {
  const tuned = all.filter((o) => o.wave !== 'noise'), o = tuned[0] || all[0], p = tuned[1], noise = all.find((x) => x.wave === 'noise');
  P.write(d, 'sampleIdA', 0); set('config', 0); set('oscMod', 0); set('presetId', 0); set('preset', 0); for (let n = 1; n < 9; n++) P.write(d, `n${n}A`, 0);
  if (o) {
    const w = o.wave || 'saw', fm = c.mix?.crossMod || 0;
    if (rom === o) {
      if (known >= 0) { set('bank', known); set('wave', D.WAVES[known].indexOf(bare(w)), 'Waveform'); } else { const name = bare(w), n = Math.max(0, /organ|drawb/i.test(name) ? 7 : /\be\.?p\b|rhod|tine|wurl/i.test(name) ? 27 : /bell|glock|vibe/i.test(name) ? 40 : /clav/i.test(name) ? 36 : nearestName(name, D.WAVES[1])); set('bank', 1); set('wave', n); r.approximated.push(`${name} → ${D.WAVES[1][n]}`); }
    } else if (w === 'supersaw') { set('bank', 3); set('wave', 0); r.approximated.push('Super saw: super wave 1'); } else {
      const n = { sine: 0, triangle: 1, 'triangle-mod': 1, saw: 2, pulse: (o.pulseWidth ?? 0) > 0.6 ? 5 : (o.pulseWidth ?? 0) > 0.17 ? 4 : 3, square: 3 }[w]; set('bank', 0); set('wave', n ?? 2); (n === undefined || w === 'triangle-mod' ? r.approximated : r.mapped).push('Waveform');
    }
    const gap = p ? clamp(semi(p.coarse) - semi(o.coarse), -12, 48) : 0, share = p ? (p.level ?? 1) / ((o.level ?? 1) + (p.level ?? 1) || 1) : 0, free = P.read(d, 'bankA') < 3;
    if (o.sync && free) { set('config', 3); U('ctrl', o.control1 ?? 0.3); } else if (fm > 0 && p && free) { set('config', 12); U('ctrl', fm, 'FM'); set('pitch', gap + 12); } else if (c.mix?.ringMod > 0) { set('config', 14); U('ctrl', c.mix.ring, 'Ring modulation'); set('pitch', gap + 12); } else if (p) {
      const n = { sine: 5, triangle: 6, saw: 7, pulse: 8, square: 8 }[p.wave];
      if (p.wave === w && free && Math.abs(share - 0.5) < 0.1) { set('config', 4); set('ctrl', 64); set('pitch', gap + 12, 'Second oscillator'); } else { set('config', n ?? 7); U('ctrl', share, 'Second oscillator'); set('pitch', gap + 12); if (n === undefined) r.approximated.push('Second oscillator as a saw'); }
    } else if (noise && noise !== o) { set('config', 10); U('ctrl', (noise.level ?? 1) / ((o.level ?? 1) + (noise.level ?? 1) || 1), 'Noise'); } else if (semi(o.coarse) > 0 && semi(o.coarse) <= 24 && free) { set('config', 1); set('ctrl', Math.round((semi(o.coarse) * 127) / 24), 'Pitch'); } else if (num(o.control1) && o.control1 > 0 && free) { set('config', 2); U('ctrl', o.control1, 'Shape'); }
    if (tuned.length > 2) r.dropped.push(`${tuned.length - 2} more oscillator(s)`); if (noise && p) r.dropped.push('Noise');
  }
  const v = c.voice || {}, f = c.filter || {}, l = c.lfo?.[0], vel = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  if (v.mode) set('voice', Math.max(0, MODE.indexOf(v.mode)), 'Play mode'); set('unison', v.mode === 'unison' || num(v.unisonDetune) ? clamp(Math.round((v.unisonDetune ?? 12) / 8), 1, 3) : 0); if (v.portamento) U('glide', v.portamento.on === false ? 0 : v.portamento.time, 'Glide');
  if (f.type) { const n = f.type === 'lpf' ? (f.slope <= 12 ? 0 : 1) : FILTER.findIndex(([t]) => t === f.type); set('filter', n < 0 ? 1 : n); (n < 0 ? r.approximated : r.mapped).push(`Filter ${f.type}`); }
  U('freq', f.cutoff, 'Filter frequency'); U('res', f.resonance, 'Resonance'); if (num(f.keyTrack)) set('track', Math.round(clamp(f.keyTrack, 0, 1) * 3)); if (num(f.lfo1)) U('freqLfo', Math.abs(f.lfo1), 'Filter LFO');
  set('freqMod', f.envDepth ? Math.round(clamp(Math.abs(f.envDepth), 0, 1) * 60) : -Math.round(clamp(Math.abs(vel.cutoff || 0), 0, 1) * 60)); if (f.envDepth < 0) r.approximated.push('Inverted filter envelope: upwards');
  for (const [e, k, what] of [[f.env, 'mod', 'Mod envelope'], [c.amp?.env, 'amp', 'Amp envelope']]) if (e) { const hold = (e.sustain ?? 1) >= 0.3; U(`${k}A`, e.attack ?? 0, what); set(`${k}D`, hold ? 127 : Math.min(126, fromUnit(clamp(e.decay ?? 0, 0, 1)))); U(`${k}R`, e.release ?? 0); if (e.sustain > 0.02 && e.sustain < 0.98) r.approximated.push(`${what} sustain`); }
  if (l) { const n = { triangle: 0, sine: 0, saw: 1, 'saw-up': 1, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 }[l.wave]; set('lfoWave', n ?? 0); set('lfoClk', 0); U('lfoRate', l.rate, 'LFO'); } if (c.lfo?.length > 1) r.dropped.push('LFO 2');
  if (P.read(d, 'configA') === 1 && (c.pitch?.lfo1 || c.pitch?.envDepth)) set('oscMod', Math.round(clamp(c.pitch.envDepth ? c.pitch.envDepth : -Math.abs(c.pitch.lfo1), -1, 1) * 60)); else if (c.pitch?.lfo1 || c.pitch?.envDepth) r.dropped.push('Pitch modulation');
  if (c.velocity) set('ampVel', Math.round(clamp(Math.abs(vel.level || 0), 0, 1) * 3), 'Velocity');
  const w = c.controller?.depths?.cutoff; P.setMorph(d, 'freqA', 0, num(w) ? Math.round(clamp(w, -1, 1) * 127) : 0); if (num(w) && w) r.mapped.push('Wheel to filter');
}
