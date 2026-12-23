// The K5000W's own sounds <-> the shared model of the Head Library (core/mainlib/common.js); its singles A, E, F and its combis
// go through kawai-k5000-translate.js.
//
// A single of B is a K5000 single with two PCM sources, so it goes the same way; a wave from elsewhere becomes one that a fixed
// sound of the unit's with a like name plays (the OS has no names for its waves). Drum kit: another unit's drums become the
// instruments the fixed kit B120 has on the same keys. The bytes themselves travel along and come back whole.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, tidy, nearestName } from './translate-helpers.js';
import { initSingle } from './kawai-k5000.js';
import { srcAt, waveOf } from './kawai-k5000-params.js';
import { WAVE_USERS, STANDARD_KIT } from './kawai-k5000w-data.js';

const FAMILY = 'kawai-k5000w', FIRST_NOTE = 25;
const PLAIN = { sine: 266, saw: 272, square: 284, triangle: 266, noise: 223, pulse: 284, supersaw: 272, 'double-saw': 272 }; // Sine, Saw Ld1, SquarLd1, Seashore
/** What names elsewhere call a sound -> a fixed sound here. */
const LIKE = [[/e\.? ?p|elec.*piano|rhodes|wurli/i, 'E.Piano1'], [/piano/i, 'Gr.Piano'], [/clav/i, 'Clavi'], [/harpsi/i, 'Hrpschrd'], [/organ/i, 'Drawbar1'], [/string|orch|violin/i, 'Strings1'], [/choir|voice|vox|aah|ooh/i, 'ChorAah1'], [/brass/i, 'BrasSect'], [/trumpet/i, 'Trumpet'], [/trombone/i, 'Trombone'], [/horn/i, 'FrenchHr'], [/sax/i, 'AltoSax1'], [/flute/i, 'Flute1'],
  [/nylon|gut/i, 'NylonGt1'], [/dist.*g|od.*g/i, 'Distortd'], [/g(ui)?ta?r|steel/i, 'SteelGt1'], [/slap/i, 'SlapBas1'], [/syn.*bass/i, 'SynBass1'], [/bass/i, 'FngBass1'], [/vib/i, 'Vibes'], [/marimba/i, 'Marimba'], [/bell/i, 'TubulBel'], [/harp/i, 'Harp'], [/square|pulse/i, 'SquarLd1'], [/saw/i, 'Saw Ld1'], [/noise|breath/i, 'Seashore']];

function waveFor(wave) {
  if (PLAIN[wave] !== undefined) return [PLAIN[wave], wave];
  const text = String(wave).replace(/^(rom|sample):/, ''), own = nearestName(text, WAVE_USERS);
  if (own >= 0) return [own, WAVE_USERS[own]];
  const like = LIKE.find(([re]) => re.test(text))?.[1], at = like ? WAVE_USERS.indexOf(like) : -1;
  return at >= 0 ? [at, like] : [PLAIN.saw, 'Saw Ld1'];
}

export function k5000wTranslator({ P, INIT, single, nameIn, instText }) {
  const maps = Object.fromEntries(Object.entries(P).map(([k, l]) => [k, new Map(l.map((p) => [p.key, p]))]));
  const io = (object, d) => ({ get: (k) => readParam(d, maps[object].get(k)), set: (k, v) => writeParam(d, maps[object].get(k), Math.round(v)) });
  const extra = (key, d) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(d) });
  const wide = (d) => { const x = initSingle(); x.set(d); return x; };
  function own(c, key, r) {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== INIT[key]().length) return null;
    r.mapped.push(`all ${d.length} bytes (K5000W)`);
    return { data: Uint8Array.from(d), report: r };
  }
  const start = (key, base) => Uint8Array.from(base?.length === INIT[key]().length ? base : INIT[key]());

  function pcmToCommon(d) {
    const c = single.toCommon(wide(d));
    c.osc.forEach((o, s) => { const w = waveOf(d, s); if (WAVE_USERS[w]) o.wave = `rom:${WAVE_USERS[w]}`; });
    return { ...c, extra: extra('pcm', d) };
  }
  function pcmFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'pcm', r);
    if (same) return same;
    const osc = (c.osc || []).filter((o) => o && o.on !== false), used = osc.slice(0, 2);
    // the wave goes by its name here, so the shared translation is given a wave it knows
    const { data, report } = single.fromCommon({ ...c, extra: undefined, osc: used.length ? used.map(({ harmonics: _h, ...o }) => ({ ...o, wave: 'noise' })) : [{ wave: 'noise' }], ...(c.mix ? { mix: { ...c.mix, noise: 0 } } : {}) }, wide(start('pcm', base)));
    const d = data.slice(0, INIT.pcm().length);
    report.mapped = report.mapped.filter((t) => !/^S\d noise$/.test(t));
    [0, 1].forEach((s) => {
      const [w, name] = waveFor(used[s]?.wave || 'saw');
      d[srcAt(s) + 28] = w >> 7; d[srcAt(s) + 29] = w & 127;
      if (used[s]) report.approximated.push(`S${s + 1} ${String(used[s].wave || 'saw').replace(/^(rom|sample):/, '')} → wave ${w + 1} (${name})`);
    });
    if (osc.length > 2) report.dropped.push(`${osc.length - 2} oscillator(s) beyond the two sources`);
    return { data: d, report: tidy(report) };
  }

  function instToCommon(d) {
    const { get } = io('inst', d);
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameIn({ object: 'inst', data: d }),
      osc: [{ on: get('wave') > 0, wave: `rom:K5000W percussion wave ${get('wave')}`, coarse: get('coarse'), fine: Math.round(get('fine') * 50 / 63), level: get('vol') / 127 }],
      filter: { type: 'lpf', on: true, cutoff: get('cutoff') / 127 },
      amp: { level: get('vol') / 127, env: { attack: get('aatk') / 127, decay: get('adcy') / 127, sustain: get('alev') / 127, release: get('arel') / 127 } },
      velocity: { on: get('avl') > 0, depths: { amp: get('avl') / 63, cutoff: get('vcut') / 63 } },
      extra: extra('inst', d),
    };
  }
  function instFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'inst', r);
    if (same) return same;
    const d = start('inst', base), { set } = io('inst', d), o = (c.osc || []).find((x) => x && x.on !== false), e = c.amp?.env;
    if (o) { set('coarse', clamp(o.coarse ?? 0, -24, 24)); set('fine', clamp((o.fine ?? 0) * 63 / 50, -63, 63)); r.approximated.push('Wave left as it is: the unit\'s percussion waves have no names'); }
    if (typeof c.filter?.cutoff === 'number' && c.filter.on !== false) { set('cutoff', clamp(c.filter.cutoff * 127, 0, 127)); r.mapped.push('Filter cutoff'); }
    if (typeof c.amp?.level === 'number') set('vol', clamp(c.amp.level * 127, 0, 127));
    if (e) { set('aatk', clamp((e.attack ?? 0) * 127, 0, 127)); set('adcy', clamp((e.decay ?? 0.5) * 127, 0, 127)); set('alev', clamp((e.sustain ?? 1) * 127, 0, 127)); set('arel', clamp((e.release ?? 0.2) * 127, 0, 127)); r.mapped.push('Amplifier envelope'); }
    if (c.velocity) { set('avl', c.velocity.on === false ? 0 : clamp(Math.abs(c.velocity.depths?.amp ?? 0) * 63, 0, 63)); r.mapped.push('Velocity'); }
    if ((c.osc || []).length > 1) r.dropped.push('Further oscillators: an instrument has one wave');
    return { data: d, report: tidy(r) };
  }

  function kitToCommon(d) {
    const { get } = io('kit', d), notes = [];
    for (const p of P.kit) if (p.note && get(p.key)) notes.push({ note: p.note, wave: `rom:K5000W ${instText(get(p.key))}`, coarse: 0, fine: 0, level: 1, pan: 0 });
    return { model: COMMON_MODEL, kind: 'rhythm', name: nameIn({ object: 'kit', data: d }), level: get('vol') / 127, notes, extra: extra('kit', d) };
  }
  function kitFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'kit', r);
    if (same) return same;
    const d = start('kit', base), { set } = io('kit', d);
    if (c.name) single.setName(d, c.name);
    let n = 0, out = 0;
    for (const x of c.notes || []) {
      const at = x?.note - FIRST_NOTE;
      if (!(at >= 0 && at < STANDARD_KIT.length)) { out++; continue; }
      set(`n${x.note}`, STANDARD_KIT[at]); n++;
    }
    if (n) r.approximated.push(`${n} key(s): the instruments of the fixed kit B120 on the same keys`);
    if (out) r.dropped.push(`${out} key(s) outside 25-88`);
    if (typeof c.level === 'number') set('vol', clamp(c.level * 127, 0, 127));
    return { data: d, report: tidy(r) };
  }
  return { pcmToCommon, pcmFromCommon, instToCommon, instFromCommon, kitToCommon, kitFromCommon };
}
