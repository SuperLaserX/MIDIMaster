// Patches of the Boss GT-3 family <-> the shared model's effects (core/mainlib/common.js), for a patch built by gtPatch
// (boss-gt-kit-params.js). The whole patch travels in `extra`, so another unit of the same model gets every byte.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { BEATS } from './boss-gt-kit-params.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v);
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1);
/** The unit's display has other characters at these codes. */
export const SYMBOLS = { 0x5c: '¥', 0x7e: '→', 0x7f: '←' };
const BACK = new Map([['\\', 0x5c], ...Object.entries(SYMBOLS).map(([c, s]) => [s, Number(c)])]);
export const NAME_CHARS = Array.from({ length: 96 }, (_, i) => SYMBOLS[32 + i] ?? String.fromCharCode(32 + i)).join('');
export const readName = (d, at, n) => Array.from(d.slice(at, at + n), (c) => SYMBOLS[c] ?? (c >= 32 && c < 126 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function writeName(d, name, at, n) {
  const t = [...String(name ?? '')];
  for (let i = 0; i < n; i++) { const c = i < t.length ? BACK.get(t[i]) ?? t[i].charCodeAt(0) : 32; d[at + i] = c >= 32 && c <= 0x7f ? c : 32; }
  return d;
}

/** Translator of one model. An equalizer of three bands with a frequency and Q each has keys like 'eq_low_freq'. */
export function gtTranslator(P, { family, model }) {
  const K = P.byKey, get = (d, key) => readParam(d, K.get(key)), text = (d, key) => { const p = K.get(key), v = get(d, key); return p.options ? p.options.find(([x]) => x === v)?.[1] ?? '' : p.format(v); };
  const nameOf = (d, at = P.NAME, n = P.CHARS) => readName(d, at, n), setName = (d, t, at = P.NAME, n = P.CHARS) => writeName(d, t, at, n);
  /** Where an effect can sit: the effect of the chain, its number among the kinds of it, and the keys of its settings there. */
  const homes = (tag) => { const at = P.EFFECTS.flatMap((e) => { const kind = e.kinds?.findIndex(([t]) => t === tag) ?? -1; return kind >= 0 ? [{ e, kind, kinds: e.share?.[tag] ?? [kind], key: (n) => `${e.prefixed ? `${e.key}_` : ''}${tag.toLowerCase()}_${n}` }] : []; }), e = P.EFFECTS.find((x) => x.tag === tag); return at.length ? at : e ? [{ e, kind: -1, key: (n) => `${tag.toLowerCase()}_${n}` }] : []; };
  /** The one of its places where an effect is on. */
  const has = (tag) => homes(tag).length > 0, on = (d, tag) => homes(tag).find((h) => P.isOn(d, h.e) && (h.kind < 0 || h.kinds.includes(get(d, `${h.e.key}_kind`))));
  const sub = (d, e) => { const t = P.kindOf(d, e)?.[0]; return t ? e.texts?.[t] ?? t : e.name; };
  /** The effects that are on, in the order of the chain. */
  const summary = (d) => P.chainOf(d).map((n) => P.EFFECTS[n]).filter((e) => e.on != null && P.isOn(d, e)).map((e) => sub(d, e)).join(' > ') || 'No effect on';
  const THREE = [['low', 'Low', 125], ['mid', 'Mid', 660], ['hi', 'High', 4000]].filter(([x]) => K.has(`eq_${x}_freq`)), eq3 = (d) => THREE.map(([x, name]) => ({ name, kind: 'peak', hz: hz(text(d, `eq_${x}_freq`)), q: parseFloat(text(d, `eq_${x}_q`)), gain: get(d, `eq_${x}_gain`) - 20 }));
  const eqOf = (d, k) => { if (THREE.length) return eq3(d); const dB = (n) => get(d, `${k}_${n}`) - 20, mid = (name, x) => ({ name, kind: 'peak', hz: hz(text(d, `${k}_${x}_f`)), q: parseFloat(text(d, `${k}_${x}_q`)), gain: dB(`${x}_eq`) }); return [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: dB('low_eq') }, mid('Low mid', 'lo_mid'), mid('High mid', 'hi_mid'), { name: 'High', kind: 'highshelf', hz: 10000, gain: dB('high_eq') }]; };
  /** A time in ms; a note length is worked out from the patch's tempo. */
  const time = (d, key, step = 1) => { const p = K.get(key), v = get(d, key), note = p.note?.(v); return note ? Math.round(BEATS[note] * 60000 / (40 + get(d, 'mst_master_bpm'))) : v * step; };
  const LINES = [['FL', 'Flanger'], ['PH', 'Phaser'], ['VB', 'Vibrato'], ['CE', 'Chorus', 'effect_level'], ['2CE', 'Chorus', 'lo_level', 'lo_rate', 'lo_depth'], ['TR', 'Tremolo'], ['PAN', 'Auto pan'], ['UV', 'Uni-V'], ['RT', 'Rotary', null, 'rate_fast'], ['AW', 'Wah', 'level']];

  const PREAMP = ['pre_volume', 'pre_gain', 'pre_a_gain'].find((k) => K.has(k)), AMP = K.has('pre_type') ? 'pre_type' : 'pre_a_type'; // the later units have no Volume and Master, the GT-8 two channels
  const SHIFT = has('PS') ? ['PS', 'ps1'] : ['HR', 'hr1'], shifted = (d, k) => ({ type: 'Pitch shifter', cents: 100 * (get(d, k(`${SHIFT[1]}_pitch`)) - 24) + get(d, k(`${SHIFT[1]}_fine`)) - 50, level: clamp01(get(d, k(`${SHIFT[1]}_level`)) / 100) });
  const LIMITERS = P.spec.limiters ?? [1], FINE = K.has('dd_dlytime_f'), LONGEST = Math.min(1800, (K.get('dd_dlytime')?.plainMax ?? 1800) * (FINE ? 20 : 1)), limits = (d) => !!on(d, 'LM') || (K.has('cs_type') && !!on(d, 'CS') && LIMITERS.includes(get(d, 'cs_type')));

  function toCommon(d) {
    const effects = {}, pct = (k) => clamp01(get(d, k) / 100), full = (k) => clamp01(get(d, k) / K.get(k).max), is = (tag) => on(d, tag);
    if (is('CS') || is('LM') || is('ACS')) { const type = limits(d) ? 'limiter' : 'compressor'; effects.dynamics = { type, level: 1, stages: [{ type }] }; }
    if (is('NS')) effects.dynamics = { type: effects.dynamics?.type ?? 'gate', level: 1, stages: [...(effects.dynamics?.stages ?? []), { type: 'gate' }] };
    if (is('OD')) effects.distortion = { type: text(d, 'od_type'), drive: full('od_drive'), level: 1 };
    else if (is('PRE')) effects.distortion = { type: text(d, AMP), drive: full(PREAMP), level: 1 };
    if (is('EQ')) effects.eq = { type: 'EQ', bands: eqOf(d, 'eq') }; else if (is('SEQ')) effects.eq = { type: 'EQ', bands: eqOf(d, is('SEQ').key('').slice(0, -1)) };
    for (const [tag, type, lev, rate = 'rate', depth = 'depth'] of LINES) if (!effects.modulation && is(tag)) { const { key } = is(tag); effects.modulation = { type: tag === 'TR' && K.has('tr_mode') && get(d, 'tr_mode') ? 'Auto pan' : type, rate: pct(key(rate)), depth: pct(key(depth)), level: lev ? pct(key(lev)) : 1 }; }
    if (is('HR') && (!K.has('hr_hr1_mode') || get(d, 'hr_hr1_mode') === 4)) effects.pitch = { type: 'Harmonist', level: pct(is('HR').key('hr1_level')) }; else if (is(SHIFT[0])) effects.pitch = shifted(d, is(SHIFT[0]).key);
    if (is('DD') && K.has('dd_d1_time') && /^Dual/.test(text(d, 'dd_type'))) effects.delay = { type: 'Delay', ms: time(d, 'dd_d1_time'), feedback: pct('dd_d1_feedback'), level: pct('dd_d1_level') };
    else if (is('DD')) { const note = K.get('dd_dlytime').note?.(get(d, 'dd_dlytime')); effects.delay = { type: 'Delay', ms: time(d, 'dd_dlytime', FINE ? 20 : 1) + (note || !FINE ? 0 : get(d, 'dd_dlytime_f')), feedback: pct('dd_feedback'), level: pct('dd_effect_level') }; }
    else if (is('SDD')) { const { key } = is('SDD'); effects.delay = { type: 'Delay', ms: time(d, key('dlytime')), feedback: pct(key('feedback')), level: pct(key('effect_level')) }; }
    if (is('RV')) { const seconds = (get(d, 'rv_rev_time') + 1) / 10, pre = get(d, 'rv_pre_delay'); effects.reverb = { type: text(d, 'rv_type'), seconds, time: seconds / 10, preDelayMs: pre, preDelay: clamp01(pre / 500), level: pct('rv_effect_level') }; }
    const data = Array.from(d);
    return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family, model, type: summary(d), data, match: hashBytes(data) } };
  }

  const nearest = (options, want) => { let best = options[0][0], gap = Infinity; for (const [v, t] of options) { const x = Math.abs(Math.log(hz(t) / want)); if (x < gap) { gap = x; best = v; } } return best; };
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === family && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
    const d = P.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), used = new Set();
    const put = (key, v, what) => { if (num(v)) { const p = K.get(key); writeParam(d, p, Math.max(p.min ?? 0, Math.min(p.plainMax ?? p.max ?? v, Math.round(v)))); if (what) r.approximated.push(what); } }, pick = (key, i) => writeParam(d, K.get(key), i);
    /** Switch an effect on, and give the keys of its settings; false when its place in the unit holds another one already. */
    const use = (tag, k, what) => {
      const all = homes(tag), h = all.find((x) => !used.has(x.e.key)); done.add(k);
      const mate = h ? null : all.find((x) => x.kinds.length > 1), other = mate && get(d, `${mate.e.key}_kind`), both = mate && mate.kinds.find((n) => n !== mate.kind && Object.values(mate.e.share).some((l) => l[0] === other && l.includes(n)));
      if (both != null) { pick(`${mate.e.key}_kind`, both); r.mapped.push(`${what} as ${tag}`); return mate.key; }
      if (!h) { r.dropped.push(`${what}: ${all.length ? `${all[0].e.name} is in use` : 'not in this unit'}`); return false; } used.add(h.e.key); pick(`${h.e.key}_on`, 1); if (h.kind >= 0) pick(`${h.e.key}_kind`, h.kind); r.mapped.push(`${what} as ${tag}`); return h.key;
    };
    if (c?.name) setName(d, c.name);
    const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
    if (squeeze) { const limit = /limit/i.test(squeeze.type) || squeeze.ratio > 10; use(limit && !K.has('cs_type') ? 'LM' : 'CS', 'dynamics', 'Dynamics'); if (K.has('cs_type')) pick('cs_type', limit ? LIMITERS.at(-1) : 0); }
    if (gate) use('NS', 'dynamics', 'Gate');
    const dist = live(fx.distortion);
    if (dist && use('OD', 'distortion', 'Distortion')) { const t = String(dist.type ?? ''), o = K.get('od_type').options, like = (re) => o.find(([, n]) => re.test(n))?.[0], hit = o.find(([, n]) => n === t)?.[0] ?? (/metal/i.test(t) ? like(/metal/i) : /fuzz/i.test(t) ? like(/fuzz/i) : /over|\bod\b|tube|warm/i.test(t) ? like(/od/i) : like(/dist/i)); pick('od_type', hit ?? 0); put('od_drive', num(dist.drive) ? K.get('od_drive').max * clamp01(dist.drive) : NaN, 'Drive'); }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
    if (bands.length && THREE.length && use('EQ', 'eq', 'EQ')) {
      const free = new Set(THREE), gap = ([, , mid], f) => Math.abs(Math.log(f / mid)); let left = 0;
      for (const b of [...bands].sort((a, c) => (a.hz ?? 0) - (c.hz ?? 0))) {
        const f = b.hz > 0 ? b.hz : /low/.test(b.kind ?? '') ? 100 : /high/.test(b.kind ?? '') ? 8000 : 700, to = [...free].sort((x, y) => gap(x, f) - gap(y, f))[0]; if (!to) { left++; continue; }
        free.delete(to); const k = `eq_${to[0]}`; put(`${k}_gain`, b.gain + 20, `EQ ${to[1].toLowerCase()}`); pick(`${k}_freq`, nearest(K.get(`${k}_freq`).options, f)); pick(`${k}_q`, b.q > 0 && !/shelf/.test(b.kind ?? '') ? Math.max(0, Math.min(5, Math.round(Math.log2(b.q)) + 1)) : 0);
      }
      if (left) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
    } else if (bands.length && !THREE.length && use('EQ', 'eq', 'EQ')) {
      const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2);
      if (low) put('eq_low_eq', low.gain + 20, 'EQ low'); if (high) put('eq_high_eq', high.gain + 20, 'EQ high');
      if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
      two.forEach((b, i) => { if (!b) return; const k = i ? 'eq_hi_mid' : 'eq_lo_mid'; put(`${k}_eq`, b.gain + 20, 'EQ mid'); if (num(b.hz) && b.hz > 0) pick(`${k}_f`, nearest(K.get(`${k}_f`).options, b.hz)); if (num(b.q) && b.q > 0) pick(`${k}_q`, Math.max(0, Math.min(5, Math.round(Math.log2(b.q)) + 1))); });
      const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
    }
    const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch), scaled = (v) => (num(v) ? 100 * clamp01(v) : NaN);
    if (mod) {
      const t = String(mod.type ?? ''), pan = /pan/i.test(t), tag = /uni-?v/i.test(t) && has('UV') ? 'UV' : /flang/i.test(t) ? 'FL' : /phas/i.test(t) ? 'PH' : /vibr/i.test(t) ? 'VB' : /rotar|leslie/i.test(t) && has('RT') ? 'RT' : pan && has('PAN') ? 'PAN' : pan || /trem/i.test(t) ? 'TR' : /wah/i.test(t) ? 'AW' : 'CE';
      done.add('chorus');
      const k = use(tag, 'modulation', 'Modulation');
      if (k) { if (tag === 'TR' && K.has('tr_mode')) pick('tr_mode', pan ? 1 : 0); if (tag === 'VB') pick(k('trigger'), 1); put(k(tag === 'RT' ? 'rate_fast' : 'rate'), scaled(mod.rate), 'Modulation rate'); put(k('depth'), scaled(mod.depth), 'Modulation depth'); if (tag === 'CE') put('ce_effect_level', scaled(mod.level), 'Modulation level'); }
    }
    const move = pitch && use(SHIFT[0], 'pitch', 'Pitch');
    if (move) { const k = move(SHIFT[1]), cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); pick(`${k}_mode`, 1); put(`${k}_pitch`, semis + 24); put(`${k}_fine`, cents - 100 * semis + 50); put(`${k}_level`, num(pitch.level) ? scaled(pitch.level) : 50); }
    const delay = live(fx.delay);
    if (delay && use('DD', 'delay', 'Delay')) { const ms = Math.round(delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN)), fine = FINE; if (ms > LONGEST) r.approximated.push(`Delay ${ms} ms -> ${LONGEST} ms`); if (num(ms)) { const m = Math.min(LONGEST, Math.max(0, ms)); put('dd_dlytime', fine ? Math.floor(m / 20) : m, 'Delay time'); if (fine) put('dd_dlytime_f', m % 20); } put('dd_feedback', scaled(delay.feedback ?? 0), 'Feedback'); put('dd_effect_level', scaled(delay.level), 'Delay level'); }
    const reverb = live(fx.reverb);
    if (reverb && use('RV', 'reverb', 'Reverb')) {
      const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN), o = K.get('rv_type').options, like = (re) => o.find(([, n]) => re.test(n))?.[0], same = o.find(([, n]) => n === t)?.[0];
      pick('rv_type', same ?? (/plate/i.test(t) ? like(/plate/i) : /room|ambien|chamber/i.test(t) ? like(/room/i) : like(/hall/i)) ?? 0); put('rv_rev_time', 10 * sec - 1, 'Reverb time'); put('rv_pre_delay', reverb.preDelayMs, 'Pre delay'); put('rv_effect_level', scaled(reverb.level), 'Reverb level');
    }
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
    if (!used.size) r.dropped.push('Nothing the unit has: all effects are off');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, nameOf, setName, summary };
}
