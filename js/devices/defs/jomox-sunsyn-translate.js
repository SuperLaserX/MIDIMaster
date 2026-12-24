// SunSyn singles <-> the shared synth model (core/mainlib/common.js). Two VCOs, two RCOs (waves of a wave set, whose content
// does not travel) and noise into one filter; Envelope 1 is the filter's, Envelope 2 the volume's. How far the knobs reach in
// seconds or hertz is not known: they are carried by position. The same model gets every byte back from `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp } from './translate-helpers.js';
import { PARAMS, MULTI_PARAMS, SOURCES, DESTINATIONS } from './jomox-sunsyn-params.js';
import { SINGLE, MULTI, VOICES, NAME_AT, NAME_LENGTH, initSingle, initMulti, readName, writeName } from './jomox-sunsyn-memory.js';

export const FAMILY = 'jomox-sunsyn';
const num = (v) => typeof v === 'number' && Number.isFinite(v), u = (v) => v / 255;
const OCT = [-24, -12, 0, 12, 24], LFO_WAVE = ['triangle', 'saw-down', 'saw', 'square', 'sample-hold'];
const LFO_FROM = { triangle: 0, sine: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, pulse: 3, 'sample-hold': 4, random: 4, 'sample-glide': 4 };
const plain = (s) => s.replace(/[▲▼]/g, ' ').trim();
const to = (name) => DESTINATIONS.indexOf(name);

export function toCommon(d) {
  const { get } = paramIO(PARAMS), g = (k) => get(d, k), k = (x) => u(g(x));
  const vco = (n) => ({ on: k(`vco${n}.level`) > 0, wave: g(`vco${n}.wave`) ? 'pulse' : 'saw', coarse: OCT[g(`vco${n}.range`)] + (n === 2 ? g('semi') : 0), fine: n === 2 ? Math.round(100 * k('cents')) : 0, pulseWidth: clamp(100 * k(`vco${n}.pw`), 1, 99) / 100, level: k(`vco${n}.level`), ...(n === 2 && g('sync') ? { sync: true } : {}) });
  const rco = (n) => { const t = g(`rco${n}.tune`) / 16, c = Math.round(t); return { on: k(`rco${n}.level`) > 0, wave: `rom:SunSyn wave ${g('bank') + 1}-${String(g(`rco${n}.wave`) + 1).padStart(3, '0')}`, coarse: 12 * (g(`rco${n}.oct`) - 1) + c, fine: Math.round(100 * (t - c)), level: k(`rco${n}.level`) }; };
  /** How strongly LFO n reaches a destination through the routing elements. */
  const via = (n, ...dst) => { let most = 0; for (let i = 1; i <= 4; i++) if (dst.includes(g(`r${i}.dst`)) && g(`r${i}.s${n}`) === SOURCES[n - 1].length - 1) most = Math.max(most, k(`r${i}.amt`)); return most; };
  const his = [1, 2, 3, 4].filter((i) => !g(`lo${i}`)).length, mode = g('mode');
  const env = (e) => ({ attack: k(`${e}.a`), decay: k(`${e}.d`), sustain: k(`${e}.s`), release: k(`${e}.r`) });
  const pitch = [to('VCO 1 FM'), to('VCO 2 FM')], cut = [to('VCF Cutoff')], amp = [to('VCA AM')];
  const vel = {}, WORD = { 19: 'cutoff', 26: 'level' };
  for (let i = 1; i <= 8; i++) { const w = WORD[g(`v${i}.dst`)], a = g(`v${i}.amt`); if (w && a) vel[w] = a / 128; }
  return {
    model: COMMON_MODEL, kind: 'patch', name: plain(readName(d, NAME_AT.singles)),
    voice: { mode: g('unison') ? 'unison' : ['poly', 'poly', 'mono', 'legato'][mode], portamento: { on: !!g('porta'), time: g('glide') / 127 }, octave: 0 },
    osc: [vco(1), vco(2), rco(1), rco(2), ...(k('noise') > 0 ? [{ on: true, wave: 'noise', level: k('noise') }] : [])],
    pitch: { lfo1: via(1, ...pitch), lfo2: via(2, ...pitch) },
    filter: { type: his === 4 ? 'hpf' : his ? 'bpf' : 'lpf', slope: g('poles') ? 12 : 24, cutoff: k('cutoff'), resonance: k('reso'), keyTrack: k('track'), envDepth: (g('inv') ? -1 : 1) * k('vcfEnv'), lfo1: via(1, ...cut), lfo2: via(2, ...cut), env: env('e1') },
    amp: { level: k('out.level'), lfo1: via(1, ...amp), lfo2: via(2, ...amp), env: env('e2') },
    lfo: [1, 2].map((n) => ({ wave: LFO_WAVE[g(`lfo${n}.wave`)], rate: g(`lfo${n}.speed`) / 127, fade: k(`lfo${n}.delay`) })),
    velocity: { on: !!Object.keys(vel).length, depths: vel },
    extra: { family: FAMILY, model: FAMILY, single: toBase64(d), match: hashBytes(d.slice(0, NAME_AT.singles)) },
  };
}

export function fromCommon(c) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.single && fromBase64(c.extra.single);
  if (own?.length === SINGLE) { if (c.name && c.name !== plain(readName(own, NAME_AT.singles))) writeName(own, NAME_AT.singles, c.name.slice(0, NAME_LENGTH)); r.mapped.push('the whole single (the same instrument)'); return { data: own, report: r, choices: [] }; }
  const d = initSingle(), { set: put, param } = paramIO(PARAMS, r);
  const set = (key, x, what) => { if (num(x)) put(d, key, Math.max(param(key).min ?? 0, Math.min(param(key).max ?? 255, param(key).max === 255 ? x * 255 : param(key).max === 127 ? x * 127 : x)), what); };
  const say = (list, text) => r[list].push(text);
  writeName(d, NAME_AT.singles, [...String(c?.name ?? 'Init')].map((ch) => (ch >= ' ' && ch <= '~' ? ch : ' ')).join('').slice(0, NAME_LENGTH));

  // oscillators: the first two tones on the VCOs, the next two on the RCOs, whose waves cannot be chosen by name
  const all = (c?.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), noise = all.find((o) => o.wave === 'noise'), tones = all.filter((o) => o.wave !== 'noise');
  const semis = (o) => (num(o.coarse) ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : 0) + (num(o.fine) ? o.fine : 0) / 100 + 12 * (c?.voice?.octave || 0);
  if (c?.osc) { put(d, 'vco1.level', 0); put(d, 'vco2.level', 0); }
  tones.slice(0, 2).forEach((o, i) => {
    const v = `vco${i + 1}`, w = String(o.wave || 'saw'), pulse = /square|pulse/.test(w), x = semis(o);
    put(d, `${v}.wave`, pulse ? 1 : 0); say(pulse || w === 'saw' ? 'mapped' : 'approximated', pulse || w === 'saw' ? `${v.toUpperCase()} wave` : `${v.toUpperCase()}: ${w.replace(/^(rom|sample):/, '')} → saw`);
    if (pulse) set(`${v}.pw`, o.pulseWidth ?? 0.5, `${v.toUpperCase()} pulse width`);
    set(`${v}.level`, o.level ?? 1, `${v.toUpperCase()} level`);
    if (i === 0) { const at = Math.round(clamp(x / 12, -2, 2)); put(d, 'vco1.range', at + 2); say(Math.abs(at * 12 - x) < 0.02 ? 'mapped' : 'approximated', Math.abs(at * 12 - x) < 0.02 ? 'VCO1 range' : 'VCO 1: the nearest octave (it has no tuning of its own)'); } else {
      const oct = Math.max(-2, Math.min(2, Math.floor((x + 0.004) / 12))), rest = Math.max(0, Math.min(15.99, x - 12 * oct)), whole = Math.floor(rest + 0.004);
      put(d, 'vco2.range', oct + 2); put(d, 'semi', whole); put(d, 'cents', Math.max(0, Math.round(255 * (rest - whole)))); say(Math.abs(12 * oct + rest - x) < 0.02 ? 'mapped' : 'approximated', 'VCO2 range, semitones and cents');
      if (o.sync) put(d, 'sync', 1, 'VCO sync');
    }
  });
  tones.slice(2, 4).forEach((o, i) => { const x = semis(o), oct = Math.round(clamp(x / 12, -1, 1)); set(`rco${i + 1}.level`, o.level ?? 1); put(d, `rco${i + 1}.oct`, oct + 1); put(d, `rco${i + 1}.tune`, clamp(16 * (x - 12 * oct), -128, 127)); say('approximated', `RCO ${i + 1}: level and pitch; choose its wave`); });
  if (tones.length > 4) say('dropped', `oscillators 5-${tones.length}`);
  if (noise) set('noise', noise.level ?? 0.5, 'noise');
  if (c?.mix?.crossMod) say('dropped', 'cross modulation'); if (c?.mix?.ring) say('dropped', 'ring modulation');

  // filter, volume
  const f = c?.filter;
  if (f) {
    set('cutoff', f.cutoff, 'cutoff'); set('reso', f.resonance, 'resonance'); set('track', Math.max(0, f.keyTrack ?? 0), f.keyTrack ? 'filter key tracking' : '');
    if (f.type === 'hpf') for (const i of [1, 2, 3, 4]) put(d, `lo${i}`, 0); else if (f.type === 'bpf') { put(d, 'lo3', 0); put(d, 'lo4', 0); }
    say(['lpf', 'hpf', 'bpf', undefined].includes(f.type) ? 'mapped' : 'approximated', ['lpf', 'hpf', 'bpf', undefined].includes(f.type) ? 'filter type' : `${f.type} filter → low-pass`);
    if (f.slope && f.slope < 24) put(d, 'poles', 1, 'filter slope');
    if (num(f.envDepth)) { set('vcfEnv', Math.abs(f.envDepth), 'filter envelope depth'); put(d, 'inv', f.envDepth < 0 ? 1 : 0); }
  } else if (c?.osc) { set('cutoff', 1); }
  for (const [e, from, what] of [['e1', f?.env, 'filter envelope'], ['e2', c?.amp?.env, 'volume envelope']]) if (from) { set(`${e}.a`, from.attack); set(`${e}.d`, from.decay); set(`${e}.s`, from.sustain); set(`${e}.r`, from.release); say('mapped', what); }
  set('out.level', c?.amp?.level ?? 1);

  // LFOs: a routing element each way they go
  (c?.lfo ?? []).slice(0, 2).forEach((l, i) => { if (!l) return; const n = `lfo${i + 1}`; if (l.wave in LFO_FROM) { put(d, `${n}.wave`, LFO_FROM[l.wave]); say(l.wave === 'sine' ? 'approximated' : 'mapped', l.wave === 'sine' ? `LFO ${i + 1}: sine → triangle` : `LFO ${i + 1} wave`); } set(`${n}.speed`, l.rate, `LFO ${i + 1} speed`); set(`${n}.delay`, l.fade); });
  const ways = [['pitch', 'VCO 1 FM', c?.pitch], ['pitch', 'VCO 2 FM', c?.pitch], ['filter', 'VCF Cutoff', f], ['volume', 'VCA AM', c?.amp]]; let used = 0;
  for (const [what, dst, from] of ways) {
    const a = Math.abs(from?.lfo1 || 0), b = Math.abs(from?.lfo2 || 0);
    if (!a && !b) continue;
    used++; if (a) put(d, `r${used}.s1`, 7); if (b) put(d, `r${used}.s2`, 7);
    put(d, `r${used}.dst`, to(dst)); set(`r${used}.amt`, Math.max(a, b)); say('approximated', `LFO to ${what}: Routing ${used}`);
  }
  const vel = c?.velocity?.depths ?? {};
  let v = 0; for (const [name, dst] of [['level', 26], ['cutoff', 19]]) if (num(vel[name]) && vel[name]) { v++; put(d, `v${v}.dst`, dst); put(d, `v${v}.amt`, clamp(vel[name] * 127, -128, 127), `velocity to ${name}`); }
  if (c?.voice) { const m = c.voice.mode; put(d, 'mode', { mono: 2, legato: 3 }[m] ?? 0, 'voice mode'); if (m === 'unison') put(d, 'unison', 1); if (c.voice.portamento) { put(d, 'porta', c.voice.portamento.on ? 1 : 0); set('glide', c.voice.portamento.time, 'glide'); } }
  if (c?.pitch?.envDepth) say('dropped', 'pitch envelope'); if (c?.effects && Object.keys(c.effects).length) say('dropped', 'effects (the SunSyn has none)');
  return { data: d, report: tidy(r), choices: [] };
}

/** The whole memory only goes back into a SunSyn. */
export const memoryNative = (name, size, init) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-memory`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-memory` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push('The whole memory of another model');
    return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
  },
});

// ------------------------------------------------------------------ multis: eight voices with a single, a channel, a volume and an output
export const multiName = (d) => plain(readName(d, NAME_AT.multis));
export function multiToCommon(d) {
  const { get } = paramIO(MULTI_PARAMS);
  const parts = Array.from({ length: VOICES }, (_, i) => { const g = (k) => get(d, `${k}${i + 1}`); return { part: i + 1, on: g('vol') > 0, channel: g('channel'), program: g('single'), name: `Single ${String(g('single')).padStart(3, '0')}`, level: u(g('vol')) }; });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: multiName(d), parts, extra: { family: FAMILY, model: FAMILY, multi: toBase64(d), match: hashBytes(d) } };
}
export function multiFromCommon(c, base) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.multi && fromBase64(c.extra.multi);
  if (own?.length === MULTI) { r.mapped.push('the whole multi'); return { data: own, report: r }; }
  const d = Uint8Array.from(base?.length === MULTI ? base : initMulti()), { set } = paramIO(MULTI_PARAMS, r), parts = (c?.parts ?? []).filter(Boolean);
  if (c?.name) writeName(d, NAME_AT.multis, [...String(c.name)].map((ch) => (ch >= ' ' && ch <= '~' ? ch : ' ')).join('').slice(0, NAME_LENGTH));
  if (parts.length) for (let i = 1; i <= VOICES; i++) set(d, `vol${i}`, 0);
  parts.slice(0, VOICES).forEach((p, i) => { set(d, `vol${i + 1}`, p.on === false ? 0 : (p.level ?? 1) * 255, 'level of each part'); if (Number.isInteger(p.channel)) set(d, `channel${i + 1}`, p.channel & 15, 'MIDI channel of each part'); });
  if (parts.length) r.approximated.push('Each part has one voice; choose its single');
  if (parts.length > VOICES) r.dropped.push(`parts ${VOICES + 1}-${parts.length}`);
  return { data: d, report: tidy(r) };
}
