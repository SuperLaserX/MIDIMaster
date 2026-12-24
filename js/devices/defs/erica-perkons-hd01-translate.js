// Perkons kits <-> the shared synth model (core/mainlib/common.js): four rhythm notes, each with its sound; the first is also
// the sound a synth reads. The same model gets every byte back.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { ID, SIZE, VOICES, BY_KEY, engine, initKit, putWord, read, switchFor, word, write } from './erica-perkons-hd01-data.js';

export const FAMILY = 'erica-perkons-hd01';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const FILTERS = ['bpf', 'hpf', 'lpf'], KEYS = [36, 45, 38, 42];
const PLACE = [[/hat|hh\b|cym|crash|ride|cowbell|shak|tamb/i, 3], [/snare|sd\b|clap|rim|stick/i, 2], [/kick|bass ?drum|bd\b/i, 0], [/tom|perc|conga|bongo|drum/i, 1]];
const BY_NOTE = { 35: 0, 36: 0, 37: 2, 38: 2, 39: 2, 40: 2, 41: 1, 43: 1, 45: 1, 47: 1, 48: 1, 50: 1, 42: 3, 44: 3, 46: 3, 49: 3, 51: 3, 52: 3, 53: 3, 55: 3, 57: 3, 59: 3 };
/** TUNE in half steps from middle C: eight octaves from C0. */
const semis = (x) => ((x >> 4) * 12) / 512 - 48;
const tuneFor = (s) => clamp(((s + 48) * 512 * 16) / 12, 0, 65532);

/** The waves of what a voice plays, near enough: [wave, level] each. */
function waves(d, v, e) {
  const p1 = unit(read(d, v, ID.P1)), p2 = unit(read(d, v, ID.P2));
  if (v < 2) { const w = ['sine', 'saw', 'sine'][e.algo]; return e.algo === 0 && e.mode === 1 ? [[w, 0.85], ['noise', 0.15]] : [[w, 1]]; }
  if (v === 2) return [e.mode === 1 ? [['sine', 1]] : [['triangle', 1 - p1 / 2], ['noise', p1 / 2]], [['noise', 1]], [['saw', 1]]][e.algo];
  return e.algo === 1 && e.mode > 0 ? [['square', p2], ['noise', 1 - p2]] : [['noise', 1]];
}
function sound(d, v) {
  const e = engine(d, v), k = (i) => unit(read(d, v, i)), s = semis(word(d, v, ID.TUNE)), coarse = Math.round(s), fine = Math.round((s - coarse) * 100), decay = read(d, v, ID.DECAY);
  const lfo = [['tune', 'pitch'], ['cutoff', 'filter'], ['level', 'amp']].map(([id, target]) => ({ target, depth: BY_KEY.get(`m${id}${v + 1}`).options && (d[BY_KEY.get(`m${id}${v + 1}`).offset] / 10) * unit(BY_KEY.get('llevel').get(d)) })).filter((x) => x.depth > 0).map((x) => ({ wave: 'sine', rate: unit(BY_KEY.get('lrate').get(d, {})), fade: 0, ...x }));
  return {
    osc: waves(d, v, e).filter(([, l]) => l > 0).map(([wave, level]) => ({ on: true, wave, level, ...(wave === 'noise' ? {} : { coarse, fine }) })),
    filter: { type: FILTERS[read(d, v, ID.FILTER)], slope: 12, cutoff: k(ID.CUTOFF), resonance: 0, envDepth: 0 },
    ...(v < 2 ? { pitch: { envDepth: k(ID.P2), env: { attack: 0, decay: e.p1 === 'Pitch decay' ? k(ID.P1) : 0.25 } } } : {}),
    amp: { level: k(ID.LEVEL), env: { attack: e.p2 === 'Attack' ? k(ID.P2) : 0, decay: unit(decay), sustain: decay === 127 ? 1 : 0, release: 0 } },
    ...(lfo.length ? { lfo } : {}),
    ...(read(d, v, ID.DRIVE) ? { effects: { distortion: { type: 'overdrive', level: k(ID.DRIVE) } } } : {}),
  };
}

export function toCommon(d) {
  const notes = VOICES.map((label, v) => ({ note: KEYS[v], label, name: engine(d, v).name, level: unit(read(d, v, ID.LEVEL)), pan: 0, muteGroup: 0, sound: sound(d, v) }));
  return { model: COMMON_MODEL, kind: 'rhythm', name: 'Kit', voice: { mode: 'mono' }, ...notes[0].sound, notes, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), kit: toBase64(d) } };
}

function place(d, v, s, r) {
  const w = (i, x) => write(d, v, i, clamp(x, 0, 127)), play = (algo, mode) => { write(d, v, ID.ALGO, switchFor(algo)); write(d, v, ID.MODE, switchFor(mode)); };
  const all = (s.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tone = all.find((o) => o.wave !== 'noise'), noise = all.find((o) => o.wave === 'noise');
  const a = tone ? tone.level ?? 1 : 0, b = noise ? noise.level ?? 1 : 0, share = a + b ? b / (a + b) : 0;
  let attack = false;
  if (v < 2) { play(share > 0.05 ? 0 : 2, share > 0.05 ? 1 : 0); if (share > 0.05) { w(ID.P1, 0); r.approximated.push('Noise → a noise transient'); } }
  else if (v === 2) { play(share > 0.9 ? 1 : 0, share < 0.05 ? 1 : 0); w(ID.P1, share > 0.9 ? 0 : share * 254); }
  else if (share < 0.95 && tone) { play(1, 1); w(ID.P1, 64); w(ID.P2, (1 - share) * 127); r.mapped.push('Noise and tone'); }
  else { play(0, 0); attack = true; }
  if (all.length) r.approximated.push('Waves → the nearest algorithm');
  if (all.length > (noise ? 2 : 1)) r.dropped.push('Further oscillators');
  if (tone && num(tone.coarse)) { putWord(d, v, ID.TUNE, tuneFor(tone.coarse + (tone.fine ?? 0) / 100)); r.mapped.push('Pitch'); }
  const f = s.filter, type = FILTERS.indexOf(f?.type);
  write(d, v, ID.FILTER, type < 0 ? 2 : type); w(ID.CUTOFF, type < 0 ? 127 : (f.cutoff ?? 1) * 127);
  if (type >= 0) r.mapped.push('Filter'); if (f?.resonance > 0.05) r.dropped.push('Resonance'); if (f?.envDepth) r.dropped.push('Filter envelope');
  const depth = s.pitch?.envDepth ?? 0;
  if (v < 2) { w(ID.P2, Math.max(0, depth) * 127); if (share <= 0.05) w(ID.P1, (s.pitch?.env?.decay ?? 0.25) * 127); if (depth > 0) r.mapped.push('Pitch envelope'); }
  if (depth < 0 || (depth && v > 1)) r.dropped.push('Pitch envelope');
  const e = s.amp?.env;
  if (e) { w(ID.DECAY, Math.min(e.sustain > 0.5 ? 110 : 126, (e.decay ?? 0.3) * 127)); if (attack) w(ID.P2, (e.attack ?? 0) * 127); r.mapped.push('Envelope'); if (e.sustain > 0) r.approximated.push('Sustain → decay'); }
  if (num(s.amp?.level)) w(ID.LEVEL, s.amp.level * 127);
  const fx = Object.values(s.effects ?? {}).filter((x) => x && (x.level ?? 0) > 0), bad = fx.find((x) => /dist|drive|fuzz/i.test(x.type ?? ''));
  w(ID.DRIVE, bad ? bad.level * 127 : 0); if (bad) r.mapped.push('Overdrive'); if (fx.length > (bad ? 1 : 0)) r.dropped.push('Effects other than overdrive');
  for (const [id, target] of [['tune', 'pitch'], ['cutoff', 'filter'], ['level', 'amp']]) {
    const l = (s.lfo ?? []).find((x) => x?.target === target && num(x.depth));
    d[BY_KEY.get(`m${id}${v + 1}`).offset] = l ? clamp(Math.abs(l.depth) * 10, 0, 8) : 0;
    if (l) r.approximated.push('LFO → the one LFO of the kit (kit files only)');
  }
}

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.kit) {
    const d = fromBase64(c.extra.kit);
    if (d.length === SIZE) { r.mapped.push('The whole kit (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
  }
  const d = Uint8Array.from(base?.length === SIZE ? base : initKit()), notes = (c?.notes ?? []).filter((n) => n?.sound), taken = new Set();
  if (notes.length) {
    const free = (v) => (v != null && v >= 0 && !taken.has(v) ? v : undefined);
    const todo = notes.map((n) => { const text = `${n.label ?? ''} ${n.name ?? ''}`, v = free(VOICES.indexOf(n.label)) ?? free(PLACE.find(([re]) => re.test(text))?.[1]) ?? free(BY_NOTE[n.note]); if (v != null) taken.add(v); return [n, v]; });
    let left = 0;
    for (const [n, at] of todo) {
      const v = at ?? [0, 1, 2, 3].find((x) => !taken.has(x));
      if (v == null) { left++; continue; }
      taken.add(v); place(d, v, n.sound, r);
      if (num(n.level)) write(d, v, ID.LEVEL, clamp(n.level * 127, 0, 127));
      if (n.pan) r.dropped.push('Pan');
    }
    if (left) r.dropped.push(`${left} drum sound${left === 1 ? '' : 's'}: the unit has four voices`);
  } else if (c?.osc?.length) { place(d, 0, c, r); r.approximated.push('One sound: it becomes Voice 1, the other voices stay'); } else r.dropped.push('Drum sounds made of samples: this instrument has none');
  if (c?.name) r.dropped.push('Name: kits of this unit have none');
  return { data: d, report: tidy(r), choices: [] };
}
