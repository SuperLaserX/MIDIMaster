// Nord Stage 4 programs <-> the shared synth model (core/mainlib/common.js). A program translates as its main layer: the synth, piano or
// organ layer that plays loudest. Between two Stage 4 everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName } from './translate-helpers.js';
import * as D from './clavia-nordstage4-data.js';
import { layerOn, scene } from './clavia-nordstage4-params.js';

const FAMILY = 'clavia-nordstage4', { P } = D, PARTS = { O: 'organ', P: 'piano', S: 'synth' }, LAYERS = ['OA', 'OB', 'PA', 'PB', 'SA', 'SB', 'SC'];
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], VOX = [-12, 0, 12, 24];
const num = (v) => typeof v === 'number' && Number.isFinite(v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), round3 = (v) => Math.round(v * 1000) / 1000;
const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : Number(v) || 0), isRom = (o) => /^(rom|sample):/.test(o?.wave || ''), bare = (w) => String(w).replace(/^(rom|sample):/, '');
const PURE = [['sine'], ['triangle'], ['saw'], ['pulse', 0], ['pulse', 0.34], ['pulse', 0.8], ['noise']], SYNCED = [...PURE.slice(0, 6), ['saw'], ['saw'], ['pulse', 0]], SHAPE = [['triangle'], ['saw'], ['pulse', 0], ['sine'], ['sine']], SHAPE_SINE = [['saw'], ['pulse', 0], ['pulse', 0.34], ['sine'], ['sine'], ['saw'], ['pulse', 0]];
const SUB = [[['pulse', 0], -12], [['pulse', 0.5], -24], [['sine'], -12]], MULTI = [[0], [12], [7], [19], [12, 24], [19, -12]];
const LFO = ['triangle', 'saw-down', 'saw', 'square', 'sample-hold'], FILTER = [['lpf', 12], ['lpf', 24], ['lpf', 24], ['lpf', 12], ['bpf', 12], ['hpf', 24]], MODE = ['poly', 'mono', 'legato'];
const wave = ([w, pw]) => ({ on: true, wave: w, coarse: 0, fine: 0, level: 1, ...(pw === undefined ? {} : { pulseWidth: pw }) });
const WAVE_NAMES = D.WAVES[3].flatMap((l, c) => l.map((name, n) => ({ name, c, n }))), partialSemis = (n) => Math.round(12 * Math.log2(n ? n : 0.5));

function oscToCommon(d, x) {
  const g = (k) => P.read(d, k + x), ctrl = round3(unit(g('ctrl'))), mix = { crossMod: 0 }, n = g('wave'), cat = g('cat'), bank = g('bank'); let osc;
  if (!g('mode')) { const id = g('sampleId'); osc = [{ ...wave(['sine']), wave: `sample:${D.SAMPLE_CATS[Math.min(25, Math.floor(id / 100))]} ${id % 100}` }]; } else if (bank === 3) osc = [{ ...wave(['sine']), wave: `rom:${D.WAVES[3][cat]?.[n] ?? D.WAVES[3][0][0]}` }];
  else if (bank) { mix.crossMod = ctrl; osc = [wave(['sine']), { ...wave(['sine']), coarse: bank === 1 ? partialSemis(n) : n - 12 }]; } else if (cat === 1) { const [w, c] = SUB[n] ?? SUB[0]; osc = [wave(['saw']), { ...wave(w), coarse: c, level: ctrl }]; } else if (cat === 2) osc = [{ ...wave(SYNCED[n] ?? ['saw']), sync: true, control1: ctrl }];
  else if (cat === 3 || cat === 4) osc = [{ ...wave((cat === 3 ? SHAPE : SHAPE_SINE)[n] ?? ['saw']), control1: ctrl }]; else if (cat === 5) osc = [wave(['saw']), ...(MULTI[n] ?? [0]).map((c) => ({ ...wave(['saw']), coarse: c, fine: Math.round(ctrl * 50) }))]; else if (cat === 6) osc = [{ ...wave(['saw']), wave: 'supersaw' }];
  else if (cat === 7) osc = [n === 2 ? { ...wave(['sine']), wave: 'rom:Bell' } : wave(['noise'])]; else osc = [wave(PURE[n] ?? ['saw'])];
  for (const o of osc) { o.coarse += g('coarse'); o.fine = clamp(o.fine + g('fine'), -50, 50); } return { osc, mix };
}
function synthToCommon(d, x) {
  const g = (k) => P.read(d, k + x), { osc, mix } = oscToCommon(d, x), uni = g('unison'), [type, slope] = FILTER[g('filter')] ?? FILTER[1], dest = g('lfoDest'), depth = unit(g('lfoAmt')), wheel = P.morph(d, `freq${x}`, 0), vel = {};
  const env = (k) => { const hold = g(`${k}D`) === 127; return { attack: unit(g(`${k}A`)), decay: hold ? 0 : unit(g(`${k}D`)), sustain: hold ? 1 : 0, release: unit(g(`${k}R`)) }; };
  if (g('ampVel')) vel.level = round3(g('ampVel') / 3); if (g('freqVel')) vel.cutoff = 0.5;
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: MODE[g('voice')] || 'poly', portamento: { on: g('glide') > 0, time: unit(g('glide')) }, ...(uni ? { unisonDetune: uni * 8 } : {}) }, osc, mix,
    pitch: { lfo1: dest === 2 ? depth : 0, envDepth: g('oscDest') ? round3(g('oscAmt') / 60) : 0 }, lfo: [{ wave: LFO[g('lfoWave')], rate: unit(g('lfoRate')) }],
    filter: g('filterOn') ? { type, slope, cutoff: unit(g('freq')), resonance: unit(g('res')), keyTrack: round3(g('track') / 3), envDepth: unit(g('freqAmt')), lfo1: dest === 3 ? depth : 0, env: env('freq') } : { type: 'lpf', slope: 24, cutoff: 1, resonance: 0, keyTrack: 0, envDepth: 0, lfo1: 0, env: env('freq') },
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: env('amp') }, velocity: { on: Object.keys(vel).length > 0, depths: vel }, ...(wheel ? { controller: { depths: { cutoff: clamp(wheel / 127, -1, 1) } } } : {}),
  };
}

const levelOf = (d, x) => P.read(d, `${PARTS[x[0]]}Level${x[1]}`);
/** The layer a program is about: of those that are on, the loudest one that does not play another instrument. */
function mainOf(d) {
  const on = LAYERS.filter((x) => layerOn(d, x) && P.read(d, `${PARTS[x[0]]}On${scene(d)}`) && !(x[0] === 'S' && P.read(d, `externOn${x}`))); return on.sort((a, b) => levelOf(d, b) - levelOf(d, a))[0] ?? 'PA';
}
const KIND = ['ac-piano', 'ac-piano', 'el-piano', 'keyboards', 'keyboards', 'keyboards'];
export const programCategory = (d) => { const x = mainOf(d); return x[0] === 'O' ? 'organ' : x[0] === 'P' ? KIND[P.read(d, `type${x}`)] ?? 'ac-piano' : 'other-synth'; };
const FX1 = ['auto-pan', 'auto-pan', 'tremolo', 'tremolo', 'ring', 'ring', 'auto-wah', 'auto-wah', 'wah', 'wah', 'tremolo', 'tremolo'], FX2 = ['phaser', 'phaser', 'flanger', 'flanger', 'chorus', 'chorus', 'vibe', 'vibe', 'ensemble', 'ensemble', 'rotary', 'rotary'];

/** What the Head Library keeps of a program: its file, name and place, not what is played now. */
const STORED = P.size + 36;
export function programToCommon(d, name) {
  const x = mainOf(d), part = PARTS[x[0]], g = (k) => P.read(d, k + x), c = x[0] === 'O' ? 'O' : x, e = (k) => P.read(d, k + c), synth = part === 'synth' ? synthToCommon(d, x) : null, model = part === 'organ' ? g('model') : 0;
  const organ = () => (model === 2 ? [{ on: true, wave: 'rom:Farf organ', coarse: 0, fine: 0, level: 1 }] : (model === 1 ? VOX : model === 5 ? [-12, 0] : SEMIS).map((semis, n) => { const v = g(`bar${n + 1}`); return { on: v > 0, wave: 'sine', coarse: semis, fine: 0, level: v / 8 }; }));
  const osc = synth ? synth.osc : part === 'organ' ? organ() : [{ on: true, wave: `rom:${D.PIANOS[g('type')] ?? D.PIANOS[0]}`, coarse: 0, fine: 0, level: 1 }], fx = {}, plain = { lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } };
  if (P.read(d, 'fxOn')) {
    if (e('fx2On')) fx.modulation = { type: FX2[e('fx2Type')], rate: unit(e('fx2Rate')), level: unit(e('fx2Amt')) }; if (e('fx1On')) fx[fx.modulation ? 'modulation2' : 'modulation'] = { type: FX1[e('fx1Type')], rate: unit(e('fx1Rate')), level: unit(e('fx1Amt')) };
    if (e('delOn')) fx.delay = { type: e('pong') ? 'ping-pong' : 'delay', time: Math.round(D.delayMs(e('delRate'))), feedback: unit(e('delFb')), level: unit(e('delMix')) }; if (e('ampOn') && e('ampType') < 7) fx.distortion = { type: 'amp', level: unit(e('ampDrive')) };
    if (e('verbOn')) fx.reverb = { type: e('verb') > 7 ? 'hall' : e('verb') < 2 ? 'spring' : 'room', level: unit(e('wet')) }; if (e('compOn')) fx.compressor = { type: 'compressor', level: unit(e('comp')) };
  }
  if ((part === 'organ' && P.read(d, 'rotOn')) || (P.read(d, 'fxOn') && e('ampOn') && e('ampType') === 7)) fx.rotary = { type: 'rotary', level: 1 };
  return { ...(synth || { model: COMMON_MODEL, kind: 'patch' }), name, osc, voice: { ...(synth?.voice || { mode: 'poly' }), octave: g('oct') }, amp: { ...(synth?.amp || plain), level: unit(levelOf(d, x)) }, effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(D.HEAD_END, P.size)), program: toBase64(d.slice(0, STORED)) } };
}

const pianoOf = (w) => { const t = bare(w), same = D.PIANOS.indexOf(t); return same >= 0 ? same : ([[/clav|harpsi/i, 3], [/wur|rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase/i, 2], [/upright/i, 1], [/piano|pno|grand/i, 0]].find(([re]) => re.test(t)) || [0, -1])[1]; };

/** init(): a fresh program; withName(d, name); stored(b): the program from the bytes that programToCommon keeps, or null. */
export function programFromCommon(c, { base, init, withName, stored }) {
  const r = emptyReport(), whole = c.extra?.family === FAMILY && c.extra.program ? stored(fromBase64(c.extra.program)) : null;
  if (whole) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = base ? Uint8Array.from(base) : init(), w = (k, v) => P.write(d, k, Math.round(v));
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), rom = all.find(isRom), known = rom && WAVE_NAMES.find((q) => q.name === bare(rom.wave)), piano = rom && !known ? pianoOf(rom.wave) : -1;
  const sines = all.length > 2 && all.every((o) => o.wave === 'sine') && !c.mix?.crossMod, part = piano >= 0 ? 'piano' : sines || (rom && !known && /organ|drawb/i.test(rom.wave)) ? 'organ' : 'synth', x = { organ: 'OA', piano: 'PA', synth: 'SA' }[part], chain = part === 'organ' ? 'O' : x;
  for (const k of ['scene', 'split', 'aux', 'compGlobal', 'delGlobal', 'verbGlobal', 'pianoGroup', 'synthGroup', 'groupFilter', 'groupArp', 'groupLfo', 'rotOn']) w(k, 0); w('fxOn', 1); w('fxFocus', { organ: 0, piano: 1, synth: 2 }[part]);
  for (const p of ['organ', 'piano', 'synth']) { w(`${p}OnI`, p === part ? 1 : 0); w(`${p}LayersI`, 1); w(`${p}FocusI`, 0); }
  const set = (id, v, what) => { if (!num(v)) return; w(id + x, v); if (what) r.mapped.push(what); }, U = (id, v, what) => { if (num(v)) set(id, fromUnit(clamp(v, 0, 1)), what); }, fxSet = (id, v) => { if (num(v)) w(id + chain, v); };
  set('zone', 5);
  if (part === 'piano') { set('type', piano, 'Piano'); set('model', 0); set('variation', 0); w('pianoIdPA', 0); if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the piano`); }
  if (part === 'organ') {
    const bars = Array(9).fill(0); let far = !!rom;
    for (const o of rom ? [] : all) { const [gap, n] = SEMIS.map((q, i) => [Math.abs(q - semi(o.coarse)), i]).sort((a, b) => a[0] - b[0])[0]; far ||= gap > 0; bars[n] = Math.max(bars[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
    if (rom) bars.fill(8, 0, 3); set('model', 0); set('presetOn', 1); bars.forEach((v, n) => set(`bar${n + 1}`, v)); (far ? r.approximated : r.mapped).push('Drawbars');
  }
  if (part === 'synth') synthFrom(c, all, { r, set, U, d, known, rom }); else { if (c.filter) r.dropped.push('Filter (the synth section only)'); if (c.lfo?.length) r.dropped.push('LFOs'); }
  if (num(c.voice?.octave)) set('oct', clamp(Math.round(c.voice.octave), -6, 6), 'Octave'); if (num(c.amp?.level)) { w(`${part}LevelA`, fromUnit(clamp(c.amp.level, 0, 1))); r.mapped.push('Level'); }
  for (const id of ['fx1On', 'fx2On', 'delOn', 'ampOn', 'verbOn', 'compOn']) fxSet(id, 0);
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue;
    const t = String(e.type || k).toLowerCase(), lvl = fromUnit(clamp(e.level, 0, 1)), what = () => r.mapped.push(`Effect ${t}`);
    const two = /phas/.test(t) ? 0 : /flang/.test(t) ? 2 : /vibe|univ/.test(t) ? 6 : /ensemble/.test(t) ? 8 : /chor/.test(t) ? 4 : -1, one = /ring/.test(t) ? 4 : /trem/.test(t) ? 2 : /pan/.test(t) ? 0 : /auto-?\s*wah|touch/.test(t) ? 7 : /wah/.test(t) ? 8 : -1;
    const fx = (n, type) => { fxSet(`fx${n}Type`, type); fxSet(`fx${n}Amt`, lvl); if (num(e.rate)) fxSet(`fx${n}Rate`, fromUnit(clamp(e.rate, 0, 1))); if (n === 1) fxSet('fx1Clk', 0); fxSet(`fx${n}On`, 1); what(); };
    if (/delay|echo|ping/.test(t) || k === 'delay') { fxSet('delOn', 1); fxSet('delClk', 0); fxSet('delMix', lvl); if (num(e.feedback)) fxSet('delFb', fromUnit(clamp(e.feedback, 0, 1))); if (num(e.time)) { const ms = e.time <= 1 ? e.time * 1000 : e.time; let best = 0; for (let i = 0; i < 128; i++) if (Math.abs(D.delayMs(i << 7) - ms) < Math.abs(D.delayMs(best << 7) - ms)) best = i; fxSet('delRate', best << 7); } fxSet('pong', /ping/.test(t) ? 1 : 0); what(); }
    else if (/rev|hall|room|plate|spring/.test(t) || k === 'reverb') { fxSet('verbOn', 1); fxSet('wet', lvl); fxSet('verb', /hall|plate/.test(t) ? 8 : /spring/.test(t) ? 0 : 4); what(); } else if (/rotary|leslie/.test(t)) { if (part === 'organ') w('rotOn', 1); else { fxSet('ampOn', 1); fxSet('ampType', 7); } what(); } else if (/compress/.test(t)) { fxSet('compOn', 1); fxSet('comp', lvl); what(); }
    else if (two >= 0) fx(2, two); else if (one >= 0) fx(1, one); else if (/dist|drive|fuzz|amp/.test(t)) { fxSet('ampOn', 1); fxSet('ampType', 1); fxSet('ampDrive', lvl); what(); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}

function synthFrom(c, all, { r, set, U, d, known, rom }) {
  const tuned = all.filter((o) => o.wave !== 'noise'), o = tuned[0] || all[0], p = tuned[1], noise = all.find((q) => q.wave === 'noise');
  set('externOn', 0); set('mode', 1); set('bank', 0); set('cat', 0); set('wave', 2); set('ctrl', 0); set('oscAmt', 0); set('fine', 0); set('coarse', 0);
  if (o) {
    const w = o.wave || 'saw', fm = c.mix?.crossMod || 0, pw = o.pulseWidth ?? 0, gap = p ? semi(p.coarse) - semi(o.coarse) : 0;
    set('coarse', clamp(semi(o.coarse), -24, 24)); set('fine', clamp(Math.round(o.fine || 0), -50, 50));
    if (rom === o) { const name = bare(w), at = nearestName(/\be\.?p\b|rhod|tine|wurl/i.test(name) ? 'Full Tines' : /bell|glock|vibe/i.test(name) ? 'Bell' : name, WAVE_NAMES.map((q) => q.name)), best = known ?? WAVE_NAMES[Math.max(0, at)]; set('bank', 3); set('cat', best.c); set('wave', best.n); known ? r.mapped.push('Waveform') : r.approximated.push(`${name} → ${best.name}`); }
    else if (w === 'supersaw') { set('cat', 6); set('wave', 0, 'Super saw'); } else if (fm > 0 && p) { set('bank', 2); set('cat', 0); set('wave', clamp(gap, -12, 48) + 12); U('ctrl', fm, 'FM'); } else if (w === 'noise') set('wave', 6, 'Noise');
    else {
      const n = { sine: 0, triangle: 1, 'triangle-mod': 1, saw: 2, pulse: pw > 0.6 ? 5 : pw > 0.17 ? 4 : 3, square: 3 }[w] ?? 2, multi = MULTI.findIndex((l) => l.length === 1 && l[0] === gap);
      if (o.sync) { set('cat', 2); set('wave', n); U('ctrl', o.control1 ?? 0.3, 'Sync'); } else if (p && w === 'saw' && p.wave === 'saw' && multi >= 0) { set('cat', 5); set('wave', multi, 'Two saws'); U('ctrl', clamp(Math.abs((p.fine || 0) - (o.fine || 0)) / 50, 0, 1)); } else if (p && w === 'saw' && gap === -12) { set('cat', 1); set('wave', p.wave === 'sine' ? 2 : 0); U('ctrl', p.level ?? 1, 'Sub oscillator'); }
      else { set('wave', n, 'Waveform'); if (p) r.dropped.push('Second oscillator'); if (w === 'pulse' && !p && num(o.control1) && o.control1 > 0) { set('cat', 3); set('wave', 2); U('ctrl', o.control1); } }
    }
    if (tuned.length > 2) r.dropped.push(`${tuned.length - 2} more oscillator(s)`); if (noise && noise !== o) r.dropped.push('Noise');
  }
  const v = c.voice || {}, f = c.filter || {}, l = c.lfo?.[0], vel = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  if (v.mode) set('voice', Math.max(0, MODE.indexOf(v.mode)), 'Play mode'); set('unison', v.mode === 'unison' || num(v.unisonDetune) ? clamp(Math.round((v.unisonDetune ?? 12) / 8), 1, 3) : 0); if (v.portamento) U('glide', v.portamento.on === false ? 0 : v.portamento.time, 'Glide');
  set('filterOn', 1); if (f.type) { const n = f.type === 'lpf' ? (f.slope <= 12 ? 0 : 1) : FILTER.findIndex(([t]) => t === f.type); set('filter', n < 0 ? 1 : n); (n < 0 ? r.approximated : r.mapped).push(`Filter ${f.type}`); }
  U('freq', f.cutoff, 'Filter frequency'); U('res', f.resonance, 'Resonance'); if (num(f.keyTrack)) set('track', Math.round(clamp(f.keyTrack, 0, 1) * 3)); U('freqAmt', Math.abs(f.envDepth || 0)); if (f.envDepth < 0) r.approximated.push('Inverted filter envelope: upwards');
  for (const [e, k, what] of [[f.env, 'freq', 'Filter envelope'], [c.amp?.env, 'amp', 'Amp envelope']]) if (e) { const hold = (e.sustain ?? 1) >= 0.3; U(`${k}A`, e.attack ?? 0, what); set(`${k}D`, hold ? 127 : Math.min(126, fromUnit(clamp(e.decay ?? 0, 0, 1)))); U(`${k}R`, e.release ?? 0); if (e.sustain > 0.02 && e.sustain < 0.98) r.approximated.push(`${what} sustain`); }
  const pitch = Math.abs(c.pitch?.lfo1 || 0), cut = Math.abs(f.lfo1 || 0); set('lfoDest', cut > pitch ? 3 : pitch ? 2 : 0); set('lfoAmt', fromUnit(clamp(Math.max(pitch, cut), 0, 1))); if (pitch && cut) r.dropped.push('One of two LFO destinations');
  if (l) { const n = { triangle: 0, sine: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, 'sample-hold': 4, random: 4 }[l.wave]; set('lfoWave', n ?? 0); set('lfoClk', 0); U('lfoRate', l.rate, 'LFO'); } if (c.lfo?.length > 1) r.dropped.push('LFO 2');
  if (c.pitch?.envDepth) { set('oscDest', 1); set('oscAmt', Math.round(clamp(c.pitch.envDepth, -1, 1) * 60), 'Pitch envelope'); }
  if (c.velocity) { set('ampVel', Math.round(clamp(Math.abs(vel.level || 0), 0, 1) * 3), 'Velocity'); set('freqVel', Math.abs(vel.cutoff || 0) > 0.1 ? 1 : 0); }
  const w = c.controller?.depths?.cutoff; P.setMorph(d, 'freqSA', 0, num(w) ? Math.round(clamp(w, -1, 1) * 127) : 0); if (num(w) && w) r.mapped.push('Wheel to filter');
}
