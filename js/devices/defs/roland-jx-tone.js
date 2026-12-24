// The tone of the JX-8P (the JX-10 and MKS-70 play the same one): 59 bytes, as its message and its memory hold it: 10 characters,
// a spare byte, 48 bytes of settings (four do nothing). Settings, value texts and the translator, from the JX-8P's own operating system (its
// panel's ROM and its voice board's); docs/devices/roland-jx8p.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp } from './translate-helpers.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const TONE = 59, NAME = 10, FIRST = 11;
/** The characters the name buttons give. */
export const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -.*/\\';
export const getName = (d) => String.fromCharCode(...[...d.slice(0, NAME)].map((c) => ((c &= 127) < 32 || c > 126 ? 32 : c))).trimEnd();
export const setName = (d, text) => { const out = Uint8Array.from(d); for (let i = 0; i < NAME; i++) out[i] = CHARS.includes(text[i] ?? ' ') ? (text[i] ?? ' ').charCodeAt(0) : 32; return out; };

export const G = { dco1: 'DCO-1', dco2: 'DCO-2', dco: 'DCO', mix: 'Mixer', vcf: 'HPF and VCF', vca: 'VCA', lfo: 'LFO', env1: 'ENV-1', env2: 'ENV-2', chorus: 'Chorus' };
const RANGE = ["16'", "8'", "4'", "2'"], WAVE = ['Noise', 'Square', 'Pulse', 'Sawtooth'], AMOUNT = ['OFF', '1', '2', '3'];
const SOURCE = ['ENV-2 inverted', 'ENV-2', 'ENV-1 inverted', 'ENV-1'];
const sign = (v) => (v > 0 ? `+${v}` : String(v));
/** The 32 steps of a DCO's tuning in semitones, as the display writes them and the voice board plays them. */
const STEPS = [-12, -12, -11, -10, -9, -8, -7, -7, -6, -5, -4, -3, -2, -1, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 7, 8, 9, 10, 11, 12, 12];
export const semitones = (v) => STEPS[v >> 2 & 31];
const tuneByte = (s) => (s === 0 ? 64 : s === 12 ? 127 : 4 * STEPS.indexOf(s) + 2);
/** Fine tuning: 64 and 63 are both 0 on the display, 127 is +64, 0 is -64. */
const fine = (v) => (v > 63 ? (v === 127 ? 64 : v - 64) : v === 0 ? -64 : v - 63);
/** As the display writes it, which has a -0 too. */
export const fineText = (v) => (v === 63 ? '-0' : sign(fine(v)));

/** [number, key, label, group, what the display calls it, more]. */
const ROWS = [
  [0, 'range1', 'RANGE', G.dco1, 'DCO1 RANG', { list: RANGE }], [1, 'wave1', 'WAVEFORM', G.dco1, 'DCO1 WF', { list: WAVE }], [2, 'tune1', 'TUNE', G.dco1, 'DCO1 TUNE', { tune: true }],
  [3, 'lfo1', 'LFO', G.dco1, 'DCO1 LFO'], [4, 'envTo1', 'ENV', G.dco1, 'DCO1 ENV'],
  [5, 'range2', 'RANGE', G.dco2, 'DCO2 RANG', { list: RANGE }], [6, 'wave2', 'WAVEFORM', G.dco2, 'DCO2 WF', { list: WAVE }], [7, 'xmod', 'CROSS MOD', G.dco2, 'XMOD', { list: ['OFF', 'SYNC 1', 'SYNC 2', 'XMOD'] }],
  [8, 'tune2', 'TUNE', G.dco2, 'DCO2 TUNE', { tune: true }], [9, 'fine2', 'FINE TUNE', G.dco2, 'DCO2 FTUN', { format: fineText }], [10, 'lfo2', 'LFO', G.dco2, 'DCO2 LFO'], [11, 'envTo2', 'ENV', G.dco2, 'DCO2 ENV'],
  [15, 'dcoDyna', 'DYNAMICS', G.dco, 'DCO DYNA', { list: AMOUNT }], [16, 'dcoMode', 'ENV MODE', G.dco, 'DCO MODE', { list: SOURCE }],
  [17, 'mix1', 'DCO-1', G.mix, 'MIX DCO1'], [18, 'mix2', 'DCO-2', G.mix, 'MIX DCO2'], [19, 'mixEnv', 'ENV', G.mix, 'MIX ENV', { more: ' How much the envelope moves the level of DCO-2.' }],
  [20, 'mixDyna', 'DYNAMICS', G.mix, 'MIX DYNA', { list: AMOUNT }], [21, 'mixMode', 'ENV MODE', G.mix, 'MIX MODE', { list: SOURCE }],
  [22, 'hpf', 'HPF', G.vcf, 'HPF FREQ', { list: ['0', '1', '2', '3'] }], [23, 'cutoff', 'FREQ', G.vcf, 'VCF FREQ'], [24, 'reso', 'RES', G.vcf, 'VCF RES'], [25, 'vcfLfo', 'LFO', G.vcf, 'VCF LFO'], [26, 'vcfEnv', 'ENV', G.vcf, 'VCF ENV'],
  [27, 'vcfKey', 'KEY', G.vcf, 'VCF KEY'], [28, 'vcfDyna', 'DYNAMICS', G.vcf, 'VCF DYNA', { list: AMOUNT }], [29, 'vcfMode', 'ENV MODE', G.vcf, 'VCF MODE', { list: SOURCE }],
  [30, 'level', 'LEVEL', G.vca, 'VCA LEVEL'], [31, 'vcaDyna', 'DYNAMICS', G.vca, 'VCA DYNA', { list: AMOUNT }], [47, 'vcaMode', 'ENV MODE', G.vca, 'VCA MODE', { list: ['GATE', null, 'ENV-2'] }],
  [32, 'chorus', 'CHORUS', G.chorus, 'CHORUS', { list: ['OFF', '1', '2'] }],
  [33, 'lfoWave', 'WAVEFORM', G.lfo, 'LFO WF', { list: ['Random', 'Square', 'Sine'] }], [34, 'lfoDelay', 'DELAY', G.lfo, 'LFO DELAY'], [35, 'lfoRate', 'RATE', G.lfo, 'LFO RATE'],
  ...[['env1', 36, 'ENV1'], ['env2', 41, 'ENV2']].flatMap(([k, n, t]) => [['a', 'ATTACK', 'ATT'], ['d', 'DECAY', 'DECY'], ['s', 'SUSTAIN', 'SUS'], ['r', 'RELEASE', 'REL'], ['Key', 'KEY FOLLOW', 'KEY']].map(([x, label, short], i) => [n + i, `${k}${x}`, label, G[k], `${t} ${short}`, i === 4 ? { list: AMOUNT } : {}])),
];
export const PARAMS = ROWS.map(([number, key, label, group, shown, m = {}]) => {
  const at = FIRST + number, { list, tune, more = '', ...rest } = m, help = `${shown} on the display.${more}`;
  const base = { number, key, label, group, offset: at, size: 1, help, shown };
  if (list) return { ...base, shift: 5, bits: 2, options: list.flatMap((t, v) => (t === null ? [] : [[v, t]])) };
  if (tune) return { ...base, control: 'fader', min: -12, max: 12, format: sign, get: (d) => semitones(d[at]), set: (d, v) => { if (semitones(d[at]) !== v) d[at] = tuneByte(v); }, help: `${help} In semitones.` };
  return { ...base, control: 'fader', min: 0, max: 127, ...rest };
});
/** The cards of the PG-800, choices over sliders. */
export const rows = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
export const PG800 = [
  rows(G.dco1, ['range1', 'wave1'], ['tune1', 'lfo1', 'envTo1']), rows(G.dco2, ['range2', 'wave2', 'xmod'], ['tune2', 'fine2', 'lfo2', 'envTo2']),
  rows(G.mix, ['mixDyna', 'mixMode'], ['mix1', 'mix2', 'mixEnv']), rows(G.vcf, ['hpf', 'vcfDyna', 'vcfMode'], ['cutoff', 'reso', 'vcfLfo', 'vcfEnv', 'vcfKey']), rows(G.vca, ['vcaDyna', 'vcaMode'], ['level']),
  rows(G.lfo, ['lfoWave'], ['lfoDelay', 'lfoRate']), rows(G.dco, ['dcoDyna', 'dcoMode']), rows(G.chorus, ['chorus']), rows(G.env1, ['env1a', 'env1d', 'env1s', 'env1r'], ['env1Key']), rows(G.env2, ['env2a', 'env2d', 'env2s', 'env2r'], ['env2Key']),
];
export const GROUP_INFO = {
  [G.env1]: { envelope: { keys: { attack: 'env1a', decay: 'env1d', sustain: 'env1s', release: 'env1r' } } },
  [G.env2]: { note: 'Also the envelope of the VCA.', envelope: { keys: { attack: 'env2a', decay: 'env2d', sustain: 'env2s', release: 'env2r' } } },
};
export const paramAt = (n) => PARAMS.find((p) => p.number === n);
/** The 59 bytes, a choice as the first of the values that mean it (the unit looks at two bits). */
export const tidyTone = (d) => {
  const out = Uint8Array.from({ length: TONE }, (_, i) => (d[i] ?? 0) & 127); out[NAME] = 32;
  for (const p of PARAMS) if (p.options) { const v = out[p.offset] >> 5; out[p.offset] = 32 * (p.options.some(([x]) => x === v) ? v : v === 1 ? 0 : 2); }
  return out;
};
export function makeTone(o = {}, name = 'INIT TONE') {
  const d = new Uint8Array(TONE); d[NAME] = 32; for (const n of [2, 8, 9]) d[FIRST + n] = 64;
  const { set } = paramIO(PARAMS), base = { range1: 1, wave1: 3, range2: 1, wave2: 3, dcoMode: 3, mix1: 127, mixMode: 3, cutoff: 90, vcfKey: 64, vcfMode: 1, level: 100, vcaMode: 2, vcaDyna: 1, lfoWave: 2, lfoRate: 60, env1s: 127, env2s: 127, env2r: 20, ...o };
  for (const [k, v] of Object.entries(base)) set(d, k, v);
  return setName(d, name);
}
export const initTone = () => makeTone();

// ------------------------------------------------------------------ the presets in the unit's own EPROM
export const PRESETS = 64;
export const PRESET_NAMES = ['PIANO 1', 'PIANO 2', 'PIANO 3', 'CELLO SECT', 'ARCOSTRING', 'LO STRINGS', 'HI STRINGS', 'VOICES', 'ORGAN 1', 'ORGAN 2', 'PIPE ORGAN', 'TIMBALES', 'MUSIC BOX', 'WINDCHIMES', 'E. BASS', 'SYNTH BASS',
  'SOUNDTRACK', 'FAT FIFTH', 'RES BELL', 'WAVEAURA', 'T O M S', 'CLAV', 'RES LEAD', 'SQUARELEAD', 'SYNC LEAD', 'POLY BRASS', 'SOFT BRASS', 'STAB BRASS', 'AGOGO BELL', 'CHURCHBELL', 'BUBBLES', 'PSYCHMELLO',
  'PIANO 4', 'PIANO 5', 'PIANO 6', 'STRNGBRASS', 'BRIGHT BOW', 'STRINGS 1', 'STRINGS 2', 'CHOIR', 'MAY.S WIND', 'MARIMBA', 'HARPSICH', 'KALIMBA', 'XMAS BELLS', 'VIBES', 'UPRITEBASS', 'SYNTH CLAV',
  'RECORDERS', 'FLUTES', 'ACCORDION', 'HARMONICA', 'LOG DRUM', 'METALLET', 'POLY SYNTH', 'TOUCH SYNC', 'GUITARCLAV', 'SYNC PLUK', 'SLAPBACK', 'OVERTONES', 'SYNDULCIMR', 'TONE ECHO', 'G O N G', 'JX-JET'];
/** 64 tones in a program EPROM of 16 KB, known by their form: names, a space, 48 values below 128. */
export function findPresets(image) {
  if (image.length !== 0x4000) return null;
  const good = (at) => image[at + NAME] === 32 && image.subarray(at, at + NAME).every((c) => c < 128 && CHARS.includes(String.fromCharCode(c))) && image.subarray(at + FIRST, at + TONE).every((v) => v < 128);
  for (let at = 0; at + PRESETS * TONE <= image.length; at++) {
    if (!good(at) || !upTo(PRESETS).every((i) => good(at + i * TONE))) continue;
    const names = upTo(PRESETS).map((i) => getName(image.subarray(at + i * TONE, at + i * TONE + NAME)).trim());
    if (new Set(names).size > 50 && names.every((n) => n.length > 2)) return image.slice(at, at + PRESETS * TONE);
  }
  return null;
}

// ------------------------------------------------------------------ translator
const FAMILY = 'roland-jx-tone';
const WAVES = ['noise', 'square', 'pulse', 'saw'], cents = (v) => fine(v) * 50 / 64;
export function toCommon(d) {
  const { get } = paramIO(PARAMS), g = (k) => get(d, k), u = (k, m = 127) => g(k) / m;
  const env = (n) => adsr(u(`env${n}a`), u(`env${n}d`), u(`env${n}s`), u(`env${n}r`)), src = (k) => (g(k) >= 2 ? 1 : 2), sgn = (k) => (g(k) & 1 ? 1 : -1);
  const osc = [1, 2].map((n) => ({ wave: WAVES[g(`wave${n}`)], coarse: 12 * (g(`range${n}`) - 1) + g(`tune${n}`), level: u(`mix${n}`), ...(n === 2 ? { fine: cents(d[FIRST + 9]), sync: g('xmod') === 1 || g('xmod') === 2 } : {}), ...(WAVES[g(`wave${n}`)] === 'pulse' ? { pulseWidth: 0.25 } : {}) }));
  const amp = g('vcaMode') ? env(2) : adsr(0, 0, 1, 0), pe = env(src('dcoMode'));
  return {
    model: COMMON_MODEL, kind: 'patch', name: getName(d).trim(), voice: { mode: 'poly' }, osc, mix: { crossMod: g('xmod') >= 2 ? 1 : 0 },
    pitch: { lfo1: Math.max(u('lfo1'), u('lfo2')), envDepth: sgn('dcoMode') * Math.max(u('envTo1'), u('envTo2')), env: { attack: pe.attack, decay: pe.decay }, target: !g('envTo1') && !g('lfo1') && (g('envTo2') || g('lfo2')) ? 'osc2' : 'osc1+2' },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('vcfKey'), envDepth: sgn('vcfMode') * u('vcfEnv'), lfo1: u('vcfLfo'), env: env(src('vcfMode')) },
    amp: { level: u('level'), env: amp },
    lfo: [{ wave: ['sample-hold', 'square', 'sine'][g('lfoWave')], rate: u('lfoRate'), fade: u('lfoDelay') }],
    velocity: { on: ['vcaDyna', 'vcfDyna', 'mixDyna', 'dcoDyna'].some(g), depths: { 'amp level': u('vcaDyna', 3), 'filter envelope': u('vcfDyna', 3) } },
    effects: { modulation: { type: 'Chorus', level: g('chorus') ? 1 : 0, rate: g('chorus') / 2 } },
    extra: { family: FAMILY, model: FAMILY, tone: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.tone ? fromBase64(c.extra.tone) : null;
  if (mine?.length === TONE) { r.mapped.push('the whole tone (the JX synthesizers share it)'); return { data: tidyTone(mine), report: r }; }
  let d = base?.length === TONE ? tidyTone(base) : initTone();
  const { set } = paramIO(PARAMS, r), num = (v) => Number.isFinite(v), u = (k, v, what, m = 127) => { if (num(v)) set(d, k, clamp(Math.round(m * v), 0, m), what || undefined); };
  const list = (c.osc || []).filter((o) => o?.wave && o.level !== 0), at = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0);
  if (list.length) {
    if (list.length > 2) r.dropped.push(list.length === 3 ? 'a third oscillator' : `${list.length - 2} more oscillators`);
    [1, 2].forEach((n) => {
      const o = list[n - 1];
      if (!o) { set(d, `mix${n}`, 0); return; }
      const w = { saw: 3, supersaw: 3, square: 1, triangle: 1, sine: 1, pulse: 2, noise: 0 }[o.wave] ?? 3, wide = w === 1 && num(o.pulseWidth) && Math.abs(o.pulseWidth - 0.5) > 0.1 ? 2 : w;
      set(d, `wave${n}`, wide, `oscillator ${n}`); if (!/^(saw|square|pulse|noise)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as ${WAVES[wide]}`);
      if (Math.abs(o.pwmDepth || 0)) r.dropped.push('pulse width modulation (try two waves slightly apart)');
      const pitch = at(o), oct = clamp(Math.round(pitch / 12), -1, 2), rest = pitch - 12 * oct;
      set(d, `range${n}`, oct + 1); set(d, `tune${n}`, clamp(Math.round(rest), -12, 12), 'pitch'); if (Math.abs(rest) > 12) r.approximated.push('oscillator pitch');
      u(`mix${n}`, o.level ?? 1, 'levels');
      if (n === 2) { const f = clamp(Math.round((o.fine || 0) - (list[0].fine || 0)) * 64 / 50, -63, 63); d[FIRST + 9] = f < 0 ? 63 + f : 64 + f; set(d, 'xmod', o.sync ? 1 : c.mix?.crossMod ? 3 : 0, o.sync ? 'oscillator sync' : c.mix?.crossMod && 'cross modulation'); }
    });
  }
  if (c.mix?.ring) r.dropped.push('ring modulation');
  const f = c.filter, a = c.amp?.env, p = c.pitch;
  const env = (n, e, what) => { if (e) { u(`env${n}a`, e.attack, what); u(`env${n}d`, e.decay); u(`env${n}s`, e.sustain ?? 0); u(`env${n}r`, e.release ?? 0); } };
  if (a) { env(2, a, 'amplifier envelope'); set(d, 'vcaMode', 2); }
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('vcfKey', f.keyTrack, 'filter key follow'); u('vcfLfo', Math.abs(f.lfo1 || 0), f.lfo1 && 'LFO to the filter');
    if (f.env) { env(1, f.env, 'filter envelope'); set(d, 'vcfMode', 3); }
    if (num(f.envDepth)) { u('vcfEnv', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'vcfMode', (f.env ? 2 : 0) + (f.envDepth < 0 ? 0 : 1)); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  if (p) {
    for (const [k, v, what] of [['lfo', p.lfo1, 'LFO to the pitch'], ['env', p.envDepth, 'pitch envelope']]) for (const n of [1, 2]) u(k === 'lfo' ? `lfo${n}` : `envTo${n}`, n === 1 && p.target === 'osc2' ? 0 : Math.abs(v || 0), v && what);
    if (p.envDepth) { if (!f?.env) env(1, { ...p.env }, 'pitch envelope times'); else r.approximated.push('the pitch envelope as the filter\'s'); }
    set(d, 'dcoMode', p.envDepth < 0 ? 2 : 3);
  }
  u('level', c.amp?.level, 'level');
  const l = c.lfo?.[0];
  if (l) { u('lfoRate', l.rate, 'LFO speed'); u('lfoDelay', l.fade); if (l.wave) { set(d, 'lfoWave', { 'sample-hold': 0, random: 0, square: 1 }[l.wave] ?? 2, 'LFO waveform'); if (!/^(sample-hold|random|square|sine)$/.test(l.wave)) r.approximated.push(`LFO ${l.wave} as sine`); } }
  if (c.lfo?.[1] && [p, f, c.amp].some((x) => x?.lfo2)) r.dropped.push('the second LFO');
  if (c.velocity) {
    const v = c.velocity.on === false ? {} : c.velocity.depths || {}, find = (re) => Math.max(0, ...Object.entries(v).filter(([k]) => re.test(k)).map(([, x]) => Math.abs(x) || 0)), step = (x) => (x ? clamp(Math.round(3 * x), 1, 3) : 0);
    set(d, 'vcaDyna', step(find(/amp|level|volume/i)), 'velocity'); set(d, 'vcfDyna', step(find(/filter|cutoff/i)));
  }
  for (const [k, x] of Object.entries(c.effects || {})) {
    if (!x?.level) { if (k === 'modulation' && x) set(d, 'chorus', 0); continue; }
    if (k === 'modulation' && /chorus|ensemble/i.test(x.type || '')) set(d, 'chorus', (x.rate ?? 0) > 0.6 ? 2 : 1, 'chorus'); else r.dropped.push(x.type ? `${k}: ${x.type}` : k);
  }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison (on the Patch page)');
  if (c.voice?.portamento?.on) r.dropped.push('portamento (on the Patch page)');
  if (num(c.voice?.bendUp)) r.dropped.push('bender range (on the Patch page)');
  if (c.name != null) { d = setName(d, [...String(c.name).toUpperCase()].filter((x) => CHARS.includes(x)).join('').slice(0, NAME)); r.mapped.push('name'); }
  return { data: tidyTone(d), report: tidyReport(r) };
}
