// Nord Piano, Piano 2 and Piano 3 programs <-> the shared synth model (core/mainlib/common.js). The piano and the sample are
// sampled waves by type and number. Between two units of the same model a program comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { words } from './clavia-nordpiano123-params.js';

const TYPES = ['Grand', 'Upright', 'EPiano1', 'EPiano2', 'Clavinet', 'Harpsi'];
const CATS = ['ac-piano', 'ac-piano', 'el-piano', 'el-piano', 'keyboards', 'keyboards'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const KIND = [[/phas|stone|mu-tron/i, 'phaser'], [/flang/i, 'flanger'], [/chor|ensemble/i, 'chorus'], [/vibe|univ/i, 'vibe'], [/trem/i, 'tremolo'], [/pan/i, 'pan'], [/wah/i, 'wah'], [/ring/i, 'ring']];
const kindOf = (name) => KIND.find(([re]) => re.test(name))?.[1] ?? null;
/** The depth that the number behind a name stands for, 0 to 1. */
const depth = (list, i) => { const k = kindOf(list[i]), same = list.filter((x) => kindOf(x) === k); return same.length > 1 ? (same.indexOf(list[i]) + 1) / same.length : 0.5; };
const nearest = (list, kind, level) => { const at = list.map((_, i) => i).filter((i) => kindOf(list[i]) === kind); return at.length ? at.reduce((a, b) => (Math.abs(depth(list, b) - level) < Math.abs(depth(list, a) - level) ? b : a)) : -1; };
function pianoOf(wave) {
  const t = String(wave).replace(/^(rom|sample):/, ''), same = /^(.*) (\d+)$/.exec(t), k = same ? TYPES.indexOf(same[1]) : -1;
  if (k >= 0) return [k, Number(same[2]) - 1];
  const rules = [[/harpsi|hps|cembalo/i, 5], [/clav/i, 4], [/wur/i, 3], [/rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase|(elec|el\.?)(tric)?\s*p/i, 2], [/upright|honky/i, 1], [/piano|pno|grand/i, 0]], r = rules.find(([re]) => re.test(t));
  return r ? [r[1], null] : null;
}

export function translatorOf(key, U) {
  const FAMILY = `clavia-nordpiano${key[1]}`, W = words(key), one = key === 'p1', g = (d, id) => (U.has(id) ? U.read(d, id) : 0), w = (d, id, v) => { if (U.has(id)) U.write(d, id, v); };
  const pianoOn = (d) => one || g(d, 'pianoOn') === 1 || g(d, 'synOn') !== 1, synOn = (d) => !one && g(d, 'synOn') === 1;
  const room = (i) => W.verb[i].toLowerCase(), isComp = (i) => /^comp/i.test(W.amp[i]);

  function toCommon(d) {
    const p = pianoOn(d), s = synOn(d), src = p ? 0 : 1, on = (k) => g(d, `${k}On`) === 1 && (one || g(d, `${k}Part`) === src || g(d, `${k}Part`) === 2);
    const level = (id) => (one ? 1 : unit(g(d, id))), rel = g(d, 'release'), two = key === 'p2';
    const osc = [...(p ? [{ on: true, wave: `rom:${TYPES[g(d, 'type')]} ${g(d, 'm') + 1}`, coarse: 0, fine: 0, level: level('pianoLvl') }] : []), ...(s ? [{ on: true, wave: `sample:Sample ${g(d, 'sample')}`, coarse: p ? 12 * (g(d, 'synOct') - g(d, 'pianoOct')) : 0, fine: 0, level: level('synLvl') }] : [])];
    const amp = g(d, 'amp'), dyn = g(d, 'dynamics'), a = on('fx2') ? ['fx2', 'rate2'] : on('fx1') ? ['fx1', 'rate1'] : null;
    const env = p ? { attack: 0, decay: 0, sustain: 1, release: 0 } : { attack: unit(g(d, 'attack')), decay: !two && rel < 64 ? unit(rel, 63) : 0, sustain: !two && rel < 64 ? 0 : 1, release: two ? unit(rel) : rel > 64 ? unit(rel - 65, 62) : 0 };
    return {
      model: COMMON_MODEL, kind: 'patch', name: U.nameOf(d), voice: { mode: 'poly', octave: one ? 0 : g(d, p ? 'pianoOct' : 'synOct') - 7 }, osc,
      amp: { level: 1, lfo1: 0, lfo2: 0, pan: a?.[0] === 'fx1' && kindOf(W.fx1[g(d, 'fx1')]) === 'pan' ? 'auto' : 'off', env },
      ...(on('eq') ? { tone: { bass: bipolar(g(d, 'bass')), treble: bipolar(g(d, 'treble')) } } : {}),
      ...(!p && U.has('dynamics') ? { velocity: { on: dyn > 0, depths: { ...(dyn & 1 ? { level: 0.5 } : {}), ...(dyn & 2 ? { cutoff: 0.5 } : {}) } } } : {}),
      effects: {
        ...(a ? { modulation: { type: kindOf(W[a[0]][g(d, a[0])]), rate: unit(g(d, a[1])), level: depth(W[a[0]], g(d, a[0])) } } : {}),
        ...(on('amp') ? (isComp(amp) ? { compressor: { type: 'compressor', level: unit(g(d, 'drive')) } } : { distortion: { type: 'overdrive', level: unit(g(d, 'drive')) } }) : {}),
        ...(!one && on('del') ? { delay: { type: 'delay', level: unit(g(d, 'delWet')), feedback: g(d, 'feedback') / 4, time: 1 - unit(g(d, 'tempo')) } } : {}),
        ...(g(d, 'verbOn') ? { reverb: { type: room(g(d, 'verb')), level: unit(g(d, 'wet')) } } : {}),
      },
      extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      const d = fromBase64(c.extra.program);
      if (d.length === U.SIZE) { r.mapped.push('the whole program (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
    }
    const d = Uint8Array.from(base?.length === U.SIZE ? base : U.initProgram()), all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    const bare = (o) => String(o?.wave ?? '').replace(/^\w+:/, ''), sampled = all.filter((o) => /^(rom|sample):/.test(o.wave || ''));
    const keys = sampled.find((o) => pianoOf(o.wave)), pad = U.has('synOn') ? sampled.find((o) => o !== keys) : null, lv = (o) => fromUnit(o.level ?? 1);
    w(d, 'split', 0); w(d, 'transOn', 0); U.setId(d, 'p', 0); U.setId(d, 's', 0);
    if (keys || !pad) {
      const [type, m] = keys ? pianoOf(keys.wave) : [0, null], known = m != null && m <= U.FIELDS.m.max;
      w(d, 'pianoOn', 1); w(d, 'type', type); w(d, 'm', known ? m : 0); w(d, 'var', 0); if (keys) w(d, 'pianoLvl', lv(keys));
      if (known) r.mapped.push('Type and model number'); else r.approximated.push(keys ? `${bare(keys)} → ${U.pianos[type]} 1` : `Oscillators → ${U.pianos[0]} 1 (this unit plays pianos${one ? '' : ' and samples'} only)`);
    } else w(d, 'pianoOn', 0);
    w(d, 'synOn', pad ? 1 : 0);
    if (pad) {
      const n = /^Sample (\d+)$/.exec(bare(pad)), ok = n && Number(n[1]) <= U.FIELDS.sample.max;
      w(d, 'sample', ok ? Number(n[1]) : 0); w(d, 'synLvl', lv(pad)); if (ok) r.mapped.push('Sample number'); else r.approximated.push(`${bare(pad)} → a sample by its number: choose one the unit has`);
    }
    const rest = all.length - (keys ? 1 : 0) - (pad ? 1 : 0); if (rest > 0 && (keys || pad)) r.dropped.push(`${rest} oscillator(s) beyond the pianos and samples`);
    if (num(c.voice?.octave)) {
      const o = Math.max(-7, Math.min(6, Math.round(c.voice.octave))), up = pad && keys && num(pad.coarse) ? Math.round(pad.coarse / 12) : 0;
      if (one) { if (o) r.dropped.push('Octave (this unit has no octave shift)'); } else { w(d, 'pianoOct', 7 + o); w(d, 'synOct', 7 + Math.max(-7, Math.min(6, o + up))); r.mapped.push('Octave'); }
    }
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (always polyphonic)');
    const src = keys || !pad ? 0 : 1, turn = (k) => { w(d, `${k}On`, 1); w(d, `${k}Part`, src); };
    for (const k of ['eq', 'fx1', 'fx2', 'amp', 'del', 'verb']) w(d, `${k}On`, 0);
    if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { w(d, 'bass', fromBipolar(c.tone.bass ?? 0)); w(d, 'treble', fromBipolar(c.tone.treble ?? 0)); w(d, 'mid', 64); turn('eq'); r.mapped.push('Bass and treble'); }
    for (const [k, fx] of Object.entries(c.effects || {})) {
      if (!fx || (fx.level ?? 0) <= 0) continue;
      const name = String(fx.type || k).toLowerCase(), kind = kindOf(name), ok = () => r.mapped.push(`Effect ${name}`), lev = Math.min(1, fx.level);
      const two = kind ? nearest(W.fx2, kind, lev) : -1, first = kind ? nearest(W.fx1, kind, lev) : -1;
      if (two >= 0) { w(d, 'fx2', two); if (num(fx.rate)) w(d, 'rate2', fromUnit(fx.rate)); turn('fx2'); ok(); }
      else if (first >= 0) { w(d, 'fx1', first); if (num(fx.rate)) w(d, 'rate1', fromUnit(fx.rate)); turn('fx1'); ok(); }
      else if (/comp/.test(name)) { w(d, 'amp', W.amp.findIndex((_, i) => isComp(i))); w(d, 'drive', fromUnit(lev)); turn('amp'); ok(); }
      else if (/dist|drive|fuzz|amp/.test(name)) { w(d, 'amp', Math.max(0, W.amp.indexOf('Dist'))); w(d, 'drive', fromUnit(lev)); turn('amp'); ok(); }
      else if (/delay|echo/.test(name) && !one) { w(d, 'delWet', fromUnit(lev)); w(d, 'feedback', Math.min(3, Math.round((fx.feedback ?? 0.25) * 4))); if (num(fx.time)) w(d, 'tempo', fromUnit(1 - fx.time)); turn('del'); ok(); }
      else if (/rev|room|stage|hall|plate/.test(name) || k === 'reverb') {
        const same = W.verb.findIndex((_, i) => room(i) === name), near = W.verb.findIndex((_, i) => room(i).startsWith(/room/.test(name) ? 'room' : /stage|plate/.test(name) ? 'stage' : 'hall'));
        w(d, 'wet', fromUnit(lev)); w(d, 'verb', same >= 0 ? same : near); turn('verb'); ok();
      } else r.dropped.push(`Effect ${fx.type || k}`);
    }
    if (c.filter) r.dropped.push('Filter (the Nord Piano has none)');
    const env = c.amp?.env;
    if (env && pad) {
      w(d, 'attack', fromUnit(env.attack ?? 0)); w(d, 'release', key === 'p2' ? fromUnit(env.release ?? 0) : (env.sustain ?? 1) < 0.5 ? fromUnit(env.decay ?? 0, 63) : env.release > 0 ? 65 + fromUnit(env.release, 62) : 64);
      r.approximated.push('Envelope → Attack and Release');
      if (c.velocity) w(d, 'dynamics', c.velocity.on ? ((c.velocity.depths?.level ?? 0) > 0 ? 1 : 0) | ((c.velocity.depths?.cutoff ?? 0) > 0 ? 2 : 0) : 0);
    } else if (env && (env.attack > 0.05 || env.sustain < 0.95)) r.dropped.push(`Envelopes (${one ? 'a piano has none' : 'only samples have one'})`);
    if (c.lfo?.length) r.dropped.push('LFOs');
    return { data: U.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon, category: (d) => (pianoOn(d) ? CATS[g(d, 'type')] || 'none' : 'none') };
}
