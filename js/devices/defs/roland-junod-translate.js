// The patches, performances and rhythm sets of the JUNO-D in the shared sound model (core/mainlib/common.js). docs/devices/roland-junod.md
// The filter, envelope, LFO and velocity settings of a tone are offsets (-64 to +63) to the tone's own values, which the unit never tells:
// 0.5 in the shared model is the tone's own value.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes, placeFeatureReported } from './translate-helpers.js';

const FAMILY = 'roland-junod', num = Number.isFinite;
const PLAIN = [['saw', 'Saw Wave'], ['square', 'Square Wave2'], ['sine', 'Sine'], ['triangle', 'JD Triangle'], ['supersaw', 'JP SuperSaw']];
const INS = { eq: 1, overdrive: 2, distortion: 3, phaser: 4, enhancer: 6, wah: 7, rotary: 8, compressor: 9, limiter: 10, chorus: 14, flanger: 15, delay: 17, pitch: 23, reverb: 25, lofi: 42, tremolo: 44, pan: 45 };
const REVERBS = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning delay'];
const [ROOM, , , , HALL, PLATE, DELAY, PAN_DELAY] = REVERBS.map((_, i) => i);
const same = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const WHAT = { patch: 'patch', performance: 'performance', rhythm: 'rhythm set' };

export function junodTranslator({ patch, performance, rhythm, defaults, byOs, PART, TONE_OF, KIT_KEYS, KITS, TONES, mfx, fxFirst, readText, setText }) {
  const tones = TONES.slice(0, 640), plain = PLAIN.map(([id, label]) => ({ id, label, value: tones.indexOf(label) })), waveOf = (n) => plain.find((x) => x.value === n)?.id ?? `rom:${TONES[n] ?? n}`;
  const u = (v) => v / 127, s64 = (v) => (v - 64) / (v < 64 ? 64 : 63), rel = (v) => (1 + s64(v)) / 2;
  const from64 = (x) => 64 + (x < 0 ? 64 : 63) * Math.max(-1, Math.min(1, x)), unRel = (x) => from64(2 * x - 1), panOf = (v) => (v ? Math.max(-1, (v - 64) / 63) : 0);
  const io = (built) => {
    const seen = new Map();
    const at = (part, os) => { const key = `${part.key}|${os}`; if (!seen.has(key)) seen.set(key, byOs(built, part, os)); return seen.get(key); };
    return (d, r) => ({
      at, g: (part, os) => readParam(d, at(part, os)),
      set: (part, os, v, what) => { if (!num(v)) return; const p = at(part, os); writeParam(d, p, clamp(v, p.min, p.max)); if (what) r.mapped.push(what); },
    });
  };
  const [ioP, ioF, ioR] = [patch, performance, rhythm].map(io);
  const keep = (kind, d) => ({ family: FAMILY, model: FAMILY, [kind]: toBase64(d), match: hashBytes(d) });
  function kept(c, kind, size) {
    const d = c?.extra?.family === FAMILY && c.extra[kind] ? fromBase64(c.extra[kind]) : null;
    if (d?.length !== size) return null;
    const r = emptyReport();
    r.mapped.push(`the whole ${WHAT[kind]}`);
    return { data: d, report: r };
  }
  const start = (built, base) => (base?.length === built.size ? Uint8Array.from(base) : defaults(built));

  // ------------------------------------------------------------ effects: multi-effects, chorus and reverb of a patch or performance
  function effectsOf(d, built, send = { chorus: 1, reverb: 1 }) {
    const [, m, c, v] = built.parts, b = (part, i) => d[part.offset + i], type = b(m, 0), out = {}, level = u(b(v, 3)) * send.reverb;
    if (type) out.modulation = { type: mfx[type]?.[0] ?? '', level: 1 };
    if (b(c, 2) && send.chorus) out.chorus = { type: ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback chorus', 'Flanger', 'Short delay', 'Short delay'][b(c, 0)], level: u(b(c, 2)) * send.chorus, rate: u(b(c, 5)), depth: u(b(c, 6)) };
    if (!level) return out;
    if (b(v, 0) >= DELAY) out.delay = { type: b(v, 0) === PAN_DELAY ? 'panning-lr' : 'stereo', level, time: u(b(v, 4)), feedback: u(b(v, 5)) }; else out.reverb = { type: REVERBS[b(v, 0)], level, time: u(b(v, 4)) };
    return out;
  }
  /** Write the effects; the answer says which sends are needed. */
  function effectsInto(d, built, fx, r) {
    const [, m, c, v] = built.parts, uses = { mfx: false, chorus: false, reverb: false }, put = (part, i, x) => { if (num(x)) d[part.offset + i] = clamp(x, 0, 127); };
    const setType = (t) => { d[m.offset] = t; d.set(fxFirst(t), m.offset + 3); uses.mfx = t > 0; };
    const on = (x) => (x?.level > 0 ? x : null), mod = on(fx?.modulation), chorus = on(fx?.chorus), dl = on(fx?.delay), rv = on(fx?.reverb);
    setType(0); d[c.offset + 2] = 0; d[v.offset + 3] = 0;
    if (mod) {
      const name = String(mod.type ?? '').toUpperCase(), exact = mfx.findIndex(([s]) => s === name), t = exact >= 0 ? exact : /OVERD/.test(name) ? INS.overdrive : INS[effectKind(mod.type)];
      if (t > 0) { setType(t); if (exact >= 0) r.mapped.push(`Multi-effects ${name}`); else r.approximated.push(`Effect ${mod.type} → ${mfx[t][0]} (its settings at their first values)`); } else r.dropped.push(`Effect ${mod.type}`);
    }
    if (chorus) { put(c, 0, /flang/i.test(chorus.type) ? 5 : 2); put(c, 2, 127 * chorus.level); put(c, 5, 127 * chorus.rate); put(c, 6, 127 * chorus.depth); uses.chorus = true; r.mapped.push('Chorus'); }
    if (rv) { put(v, 0, /room/i.test(rv.type) ? ROOM : /plate/i.test(rv.type) ? PLATE : HALL); put(v, 3, 127 * rv.level); put(v, 4, 127 * rv.time); uses.reverb = true; r.mapped.push('Reverb'); }
    if (dl && !rv) { put(v, 0, /pan|cross|ping/i.test(dl.type) ? PAN_DELAY : DELAY); put(v, 3, 127 * dl.level); put(v, 4, 127 * dl.time); put(v, 5, 127 * dl.feedback); uses.reverb = true; r.mapped.push('Delay'); }
    if (dl && rv) { if (uses.mfx) r.dropped.push('Delay (the reverb and the multi-effects are in use)'); else { setType(INS.delay); r.approximated.push(`Delay → ${mfx[INS.delay][0]} (its settings at their first values)`); } }
    return uses;
  }

  // ------------------------------------------------------------ patch
  const [P, , , , ...TONE] = patch.parts;
  function patchToCommon(d) {
    const { g } = ioP(d), c = (os) => g(P, os), mode = c('Key Mode'), on = mode ? TONE : [TONE[0]], [one] = on, bend = g(one, 'Pitch Bend Range'), filter = g(one, 'Filter LFO');
    const most = (os) => Math.max(...on.map((t) => u(g(t, os)))), depth = s64(g(one, 'LFO Depth'));
    return {
      model: COMMON_MODEL, kind: 'patch', name: readText(d), osc: on.map((t) => ({ wave: waveOf(g(t, 'No.')), coarse: g(t, 'Coarse Tune') - 64, fine: g(t, 'Fine Tune') - 64 })),
      voice: { mode: c('Solo Switch') === 1 ? 'mono' : 'poly', portamento: { on: !!g(one, 'Portamento Sw'), time: u(g(one, 'Portamento Time')) }, bendUp: bend, bendDown: bend },
      mix: { balance: mode ? 0 - s64(c('Tone Balance')) : -1 }, pitch: { lfo1: filter ? 0 : depth },
      filter: { cutoff: rel(g(one, 'Cutoff Freq')), resonance: rel(g(one, 'Resonance')), lfo1: filter ? depth : 0 },
      amp: { level: u(c('Patch Level')), env: { attack: rel(g(one, 'Attack Time')), decay: rel(g(one, 'Decay Time')), release: rel(g(one, 'Release Time')) } },
      lfo: [{ rate: rel(g(one, 'LFO Rate')), fade: rel(g(one, 'LFO Delay')) }],
      effects: effectsOf(d, patch, { chorus: most('Chorus Send Lvl'), reverb: most('Reverb Send Lvl') }), extra: keep('patch', d),
    };
  }
  function patchFromCommon(c, base) {
    const own = kept(c, 'patch', patch.size);
    if (own) return own;
    const r = emptyReport(), choices = [], d = start(patch, base), { set, at } = ioP(d, r), v = c?.voice ?? {}, f = c?.filter ?? {}, a = c?.amp ?? {}, p = c?.pitch ?? {}, l = c?.lfo?.[0];
    const all = (c?.osc ?? []).filter((o) => o && o.on !== false && o.level !== 0), list = all.filter((o) => o.wave !== 'noise');
    if (all.length > list.length || c?.mix?.noise) r.dropped.push('Noise');
    if (!list.length) list.push({ wave: 'saw' });
    // a sound with the name of a tone is that tone
    const byName = same(c?.name) && !/^init/i.test(c.name) ? tones.findIndex((s) => same(s) === same(c.name)) : -1, pair = byName >= 0 ? [{ ...list[0], wave: `rom:${tones[byName]}` }] : list.slice(0, 2);
    if (byName < 0 && list.length > 2) r.dropped.push(`${list.length - 2} oscillator(s) beyond the two tones`);
    if (c?.name) { setText(d, 0, c.name); r.mapped.push('Name'); }
    set(P, 'Key Mode', pair.length > 1 ? 2 : 0);
    if (pair.length > 1) { const [x, y] = pair.map((o) => o.level ?? 1); set(P, 'Tone Balance', from64(0 - ((c?.mix?.balance ?? 0) + (y - x) / Math.max(x, y))), 'Tone balance'); }
    if (num(a.level)) set(P, 'Patch Level', 127 * a.level, 'Patch level');
    if (v.mode) { set(P, 'Solo Switch', /mono|legato/.test(v.mode) ? 1 : 0, 'Voice mode'); if (v.mode === 'unison') r.dropped.push('Unison'); }
    const uses = effectsInto(d, patch, c?.effects, r), offset = new Set(), by = (t, os, x, what) => { if (num(x)) { set(t, os, unRel(x)); offset.add(what); } };
    pair.forEach((o, i) => {
      const t = TONE[i], w = String(o.wave || 'saw'), named = /^(rom|sample):(.*)$/.exec(w);
      let n = named ? nearestName(named[2], tones) : -1;
      if (n >= 0) { const s = `Tone ${tones[n]}`; if (same(tones[n]) === same(named[2])) r.mapped.push(s); else r.approximated.push(`${named[2]} → ${s}`); }
      if (n < 0) n = placeFeatureReported(r, choices, `Tone ${i + 1}`, 'osc-wave', w, plain, 'saw', { apply: (x, y, init) => { const q = at(t, 'No.'); writeParam(x, q, y ?? readParam(init, q)); } });
      set(t, 'No.', n);
      const semis = ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (v.octave ?? 0);
      set(t, 'Coarse Tune', 64 + clamp(semis, -48, 48), 'Tuning'); set(t, 'Fine Tune', 64 + clamp(o.fine ?? 0, -50, 50));
      by(t, 'Cutoff Freq', f.cutoff, 'Cutoff'); by(t, 'Resonance', f.resonance, 'Resonance'); by(t, 'Attack Time', a.env?.attack, 'Attack'); by(t, 'Decay Time', a.env?.decay, 'Decay'); by(t, 'Release Time', a.env?.release, 'Release');
      by(t, 'LFO Rate', l?.rate, 'LFO rate'); by(t, 'LFO Delay', l?.fade, 'LFO fade');
      const toFilter = Math.abs(f.lfo1 ?? 0) > Math.abs(p.lfo1 ?? 0), depth = toFilter ? f.lfo1 : p.lfo1;
      if (num(depth)) { set(t, 'Filter LFO', toFilter ? 1 : 0); set(t, 'LFO Depth', from64(depth), 'LFO depth'); if (f.lfo1 && p.lfo1) r.dropped.push(toFilter ? 'LFO to the pitch' : 'LFO to the filter'); }
      if (num(v.bendUp)) { set(t, 'Pitch Bend Range', clamp(v.bendUp, 0, 24), 'Bend range'); if (num(v.bendDown) && v.bendDown !== v.bendUp) r.approximated.push('One bend range for up and down'); }
      if (v.portamento) { set(t, 'Portamento Sw', v.portamento.on ? 1 : 0, 'Portamento'); if (num(v.portamento.time)) set(t, 'Portamento Time', 127 * v.portamento.time); }
      set(t, 'MFX Switch', uses.mfx ? 1 : 0); set(t, 'Chorus Send Lvl', uses.chorus ? 127 : 0); set(t, 'Reverb Send Lvl', uses.reverb ? 127 : 0);
    });
    for (const s of offset) r.approximated.push(`${s} → an offset to the tone's own`);
    if (num(a.env?.sustain)) r.dropped.push('Sustain level');
    if (f.type && f.type !== 'lpf') r.dropped.push(`Filter type ${f.type}`);
    if (f.env || f.envDepth) r.dropped.push('Filter envelope');
    if (p.envDepth) r.dropped.push('Pitch envelope');
    if (a.lfo1) r.dropped.push('LFO to the volume');
    if (c?.lfo?.[1] && (p.lfo2 || f.lfo2 || a.lfo2)) r.dropped.push('LFO 2');
    if (c?.mix?.ring) r.dropped.push('Ring modulation');
    if (c?.mix?.crossMod) r.dropped.push('Cross modulation');
    if (pair.some((o) => o.sync)) r.dropped.push('Oscillator sync');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------ performance
  const [F] = performance.parts, isKit = (d, p) => [86, 120].includes(d[p.offset]);
  const nameOf = (d, p) => { const q = performance.params.find((x) => x.offset === p.offset + 2), v = d[p.offset + 2]; return (q.dynamic(d).options.find(([x]) => x === v)?.[1] ?? '').replace(/^\d+ ?/, ''); };
  function perfToCommon(d) {
    const { g } = ioF(d);
    return {
      model: COMMON_MODEL, kind: 'performance', name: readText(d), keyMode: 'multi',
      parts: PART.map((p) => ({ on: !!g(p, 'Receive Sw'), channel: g(p, 'Receive Ch'), name: nameOf(d, p), program: { bank: d[p.offset] * 128 + d[p.offset + 1], number: d[p.offset + 2] }, level: u(g(p, 'Level')), pan: panOf(g(p, 'Pan')), rhythm: isKit(d, p), sends: { chorus: u(g(p, 'Chorus Send Lvl')), reverb: u(g(p, 'Reverb Send Lvl')) } })),
      effects: effectsOf(d, performance), extra: keep('performance', d),
    };
  }
  function perfFromCommon(c, base) {
    const own = kept(c, 'performance', performance.size);
    if (own) return own;
    const r = emptyReport(), d = start(performance, base), { set } = ioF(d, r), all = (c?.parts ?? []).filter(Boolean), layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c?.keyMode);
    if (c?.name) { setText(d, 0, c.name); r.mapped.push('Name'); }
    if (all.length > 16) r.dropped.push(`${all.length - 16} part(s) beyond the sixteen`);
    if (layered && new Set(all.map((p) => p.channel)).size > 1) r.approximated.push('The parts are on one channel, so that they play together');
    let left = 0;
    PART.forEach((part, i) => {
      const p = all[i], k = `Part ${i + 1}`;
      if (!p) { set(part, 'Receive Sw', 0); return; }
      set(part, 'Receive Sw', p.on === false ? 0 : 1, `${k} receive switch`);
      const channel = layered ? all[0].channel : p.channel;
      if (num(channel)) set(part, 'Receive Ch', channel & 15, `${k} channel`);
      const n = p.name && !p.rhythm ? patchPlace(p.name) : p.name ? KITS.findIndex((s) => same(s) === same(p.name)) : -1;
      if (p.rhythm && n >= 0 && n < 11) { d.set([86, 64, n], part.offset); r.mapped.push(`${k} sound ${p.name}`); } else if (!p.rhythm && n) { if (n !== -1) { d.set(n, part.offset); r.mapped.push(`${k} sound ${p.name}`); } else left++; } else left++;
      if (!!p.rhythm !== isKit(d, part)) d.set(p.rhythm ? [86, 64, 0] : [87, 64, 0], part.offset);
      if (num(p.level)) set(part, 'Level', 127 * p.level, `${k} level`);
      if (num(p.pan)) set(part, 'Pan', Math.max(1, 64 + 63 * p.pan));
      if (num(p.sends?.chorus)) set(part, 'Chorus Send Lvl', 127 * p.sends.chorus);
      if (num(p.sends?.reverb)) set(part, 'Reverb Send Lvl', 127 * p.sends.reverb);
      if (p.transpose || p.fine) r.dropped.push(`${k} tuning (it belongs to the patch)`);
      if ((num(p.low) && p.low > 0) || (num(p.high) && p.high < 127)) r.dropped.push(`${k} key range`);
      if ((num(p.velLow) && p.velLow > 1) || (num(p.velHigh) && p.velHigh < 127)) r.dropped.push(`${k} velocity range`);
    });
    if (left) r.approximated.push(`Choose the sounds of ${left} part(s): another unit's program numbers do not apply here`);
    if (num(c?.tempo)) r.dropped.push('Tempo (a system setting)');
    if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
    if (Object.values(c?.effects ?? {}).some((x) => x?.level > 0)) { const uses = effectsInto(d, performance, c.effects, r); set(F, 'MFX Source', 0); if (uses.mfx) r.approximated.push('Turn on the multi-effects of the parts that need them'); }
    return { data: d, report: tidy(r) };
  }
  /** The bank and program of a preset patch by its name, or -1. */
  const PLACES = new Map();
  function patchPlace(name) {
    if (!PLACES.size) { const q = performance.params.find((x) => x.offset === PART[0].offset + 2), t = new Uint8Array(performance.size); for (let b = 4; b >= 0; b--) { t.set([87, 64 + b], PART[0].offset); for (const [v, s] of q.dynamic(t).options) PLACES.set(same(s.replace(/^\d+ /, '')), [87, 64 + b, v]); } }
    return PLACES.get(same(name)) ?? -1;
  }

  // ------------------------------------------------------------ rhythm set
  function rhythmToCommon(d) {
    const { g } = ioR(d), notes = [], keys = KIT_KEYS[d[12]];
    for (const [note, t] of TONE_OF) {
      const n = keys?.[note - 21];
      if (n === undefined || n < 0) continue;
      notes.push({ note, wave: `rom:${TONES[n]}`, coarse: g(t, 'Pitch') - 60, fine: 0, level: u(g(t, 'Level')), pan: panOf(g(t, 'Pan')) });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', name: readText(d), notes, extra: keep('rhythm', d) };
  }
  const words = (s) => new Set(String(s).toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1));
  function rhythmFromCommon(c, base) {
    const own = kept(c, 'rhythm', rhythm.size);
    if (own) return own;
    const r = emptyReport(), d = start(rhythm, base), { set } = ioR(d, r), notes = (c?.notes ?? []).filter((n) => num(n?.note)), nameOfNote = (n) => /^rom:(.*)$/.exec(n.wave ?? '')?.[1] ?? n.name ?? '';
    // the keys keep the sounds of a preset set: the one whose keys have the most words in common
    const want = notes.map((n) => [n.note, words(nameOfNote(n))]), score = KIT_KEYS.map((keys, k) => (k === 9 || k === 10 ? 0 : want.reduce((sum, [note, w]) => sum + (keys[note - 21] >= 0 && [...words(TONES[keys[note - 21]])].some((x) => w.has(x)) ? 1 : 0), 0)));
    const best = score.indexOf(Math.max(...score));
    if (c?.name) { setText(d, 0, c.name); r.mapped.push('Name'); }
    d[12] = best;
    r.approximated.push(`Sounds → ${KITS[best]} (a rhythm set keeps the sounds of a preset set)`);
    let count = 0;
    for (const n of notes) {
      const t = TONE_OF.get(n.note);
      if (!t) { r.dropped.push(`Key ${n.note} (the rhythm set has keys 21-108)`); continue; }
      if (num(n.level)) set(t, 'Level', 127 * n.level); if (num(n.pan)) set(t, 'Pan', Math.max(1, 64 + 63 * n.pan)); if (num(n.coarse)) set(t, 'Pitch', 60 + clamp(n.coarse, -60, 67));
      count++;
    }
    r.mapped.push(`${count} drum key(s): pitch, level, pan`);
    if (notes.some((n) => n.filter || n.env)) r.dropped.push('Filters and envelopes of the keys');
    return { data: d, report: tidy(r) };
  }
  return { patchToCommon, patchFromCommon, perfToCommon, perfFromCommon, rhythmToCommon, rhythmFromCommon };
}
