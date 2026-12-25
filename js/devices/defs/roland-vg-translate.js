// Patches of the VG-99 / VB-99 <-> the shared model's effects (core/mainlib/common.js). The instrument itself is a model that follows the
// strings, so what other units can use of a patch is its effects: those of side A, or of side B where A has none. The whole patch travels in
// `extra`, so the same model gets every byte back.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v);
const hz = (t) => parseFloat(t) * (/k/.test(t) ? 1000 : 1);
/** Length of a note in quarter notes: 1/8 = 0.5, 1/8. = 0.75, 1/8T = 1/3. */
const beats = (t) => { const m = /^1\/(\d+)([.T]?)$/.exec(t); return m ? (4 / Number(m[1])) * (m[2] === '.' ? 1.5 : m[2] === 'T' ? 2 / 3 : 1) : null; };

// offsets of side A; side B stands 0x800 higher
const FX = {
  vg99: { comp: [0x282b, 0x282c], ns: [0x287e, 0x287f], reverb: [0x2875, 0x2876, 0x2877, 0x2878, 0x287c] },
  vb99: { comp: [0x2875, 0x2876], ns: [0x2840, 0x2841], reverb: null },
};
const [OD, ODTYPE, DRIVE, ODLEV, AMP, AMPTYPE, GAIN, EQ, DELAY, DTYPE, DTIME, DFB, DLEV, CHORUS, RATE, DEPTH, CLEV] = [0x2833, 0x2834, 0x2835, 0x2838, 0x280d, 0x280e, 0x280f, 0x2848, 0x2854, 0x2855, 0x2856, 0x2859, 0x286b, 0x286d, 0x286f, 0x2870, 0x2874];
const MIXREV = [0x1020, 0x1021, 0x1022, 0x1023, 0x1027], BPM = 0x15, MODS = [0x2a00, 0x2c00];
// MOD type, shared name, offsets of rate, depth and level in the MOD block (null: the effect has none)
const LINES = [[8, 'Flanger', 0x26, 0x27, 0x2c], [7, 'Phaser', 0x1f, 0x20, 0x24], [6, 'Tremolo', 0x1c, 0x1d], [9, 'Auto pan', 0x2f, 0x30], [10, 'Vibrato', 0x31, 0x32], [11, 'Uni-V', 0x35, 0x36, 0x37], [26, 'Rotary', 0x85, 0x88], [27, 'Chorus', 0x8a, 0x8b, 0x8d]];
const PITCH = 23;

export function vgTranslator(built, { id, N, L, typeText, init }) {
  const { bySx } = built, F = FX[id];
  const P = (sx) => { const p = bySx.get(sx); if (!p) throw new Error(`${id}: no setting ${sx.toString(16)}`); return p; };
  const get = (d, sx) => P(sx).read(d), text = (d, sx) => { const p = P(sx), v = p.read(d); return p.options ? p.options.find(([x]) => x === v)?.[1] ?? '' : p.format?.(v) ?? String(v); };
  const nameOf = (d) => String.fromCharCode(...d.slice(0, 16)).trimEnd();
  const setName = (d, t) => { const s = String(t ?? ''); for (let i = 0; i < 16; i++) { const c = i < s.length ? s.charCodeAt(i) : 32; d[i] = c >= 32 && c <= 125 ? c : 32; } };
  const clean = (t) => t.replace(/ \(\d+\)$/, '');

  /** The effects of a side that are on, in the order of its chain. */
  function summary(d) {
    const own = { COMP: F.comp[0], 'OD/DS': OD, AMP, EQ, DELAY, CHORUS, NS: F.ns[0], ...(F.reverb ? { REVERB: F.reverb[0], WAH: 0x283f } : {}) };
    const sides = ['A', 'B'].map((s, n) => {
      const at = n * 0x800, on = [...d.slice(P(0x2800 + at).offset, P(0x2800 + at).offset + L.links)].map((e) => L.chain[e]).flatMap((e) => {
        const m = /^MOD([12])$/.exec(e ?? ''); if (m) { const b = MODS[m[1] - 1] + at; return get(d, b) ? [typeText.get(get(d, b + 1)) ?? e] : []; }
        return own[e] !== undefined && get(d, own[e] + at) ? [e] : [];
      });
      return on.length ? `${s}: ${on.join(' > ')}` : '';
    }).filter(Boolean);
    return sides.join('; ') || 'No effect on';
  }

  function toCommon(d) {
    const effects = {}, pct = (sx) => clamp01(get(d, sx) / 100), side = (sx) => [0, 0x800].find((s) => get(d, sx + s));
    const ms = (sx) => { const t = text(d, sx), b = beats(t); return b === null ? parseFloat(t) : Math.round((b * 60000) / parseFloat(text(d, BPM))); };
    const rate = (sx) => clamp01(Math.min(100, get(d, sx)) / 100); // the values above 100 are note lengths
    let s = side(F.comp[0]);
    if (s !== undefined) { const type = /LIM|RACK|160/.test(text(d, F.comp[1] + s)) ? 'limiter' : 'compressor'; effects.dynamics = { type, level: 1, stages: [{ type }] }; }
    if (side(F.ns[0]) !== undefined) effects.dynamics = { type: effects.dynamics?.type ?? 'gate', level: 1, stages: [...(effects.dynamics?.stages ?? []), { type: 'gate' }] };
    s = side(OD); if (s !== undefined) effects.distortion = { type: clean(text(d, ODTYPE + s)), drive: clamp01(get(d, DRIVE + s) / P(DRIVE).max), level: 1 };
    else { s = side(AMP); if (s !== undefined) effects.distortion = { type: clean(text(d, AMPTYPE + s)), drive: clamp01(get(d, GAIN + s) / P(GAIN).max), level: 1 }; }
    s = side(EQ);
    if (s !== undefined) {
      const dB = (o) => get(d, EQ + s + o) - 20, mid = (name, o) => ({ name, kind: 'peak', hz: hz(text(d, EQ + s + o)), q: parseFloat(text(d, EQ + s + o + 1)), gain: dB(o + 2) });
      effects.eq = { type: 'EQ', bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: dB(2) }, mid('Low mid', 3), mid('High mid', 6), { name: 'High', kind: 'highshelf', hz: 10000, gain: dB(9) }] };
    }
    for (const at of [0, 0x800]) for (const m of MODS) {
      const b = m + at; if (!get(d, b)) continue;
      const t = get(d, b + 1), l = LINES.find(([x]) => x === t);
      if (l && !effects.modulation) effects.modulation = { type: l[1], rate: rate(b + l[2]), depth: pct(b + l[3]), level: l[4] ? pct(b + l[4]) : 1 };
      if (t === PITCH && !effects.pitch) effects.pitch = { type: 'Pitch shifter', cents: 100 * (get(d, b + 0x6e) - 24) + get(d, b + 0x6f) - 50, level: pct(b + 0x72) };
      if (t === 22 && !effects.pitch) effects.pitch = { type: 'Harmonist', level: pct(b + 0x65) };
    }
    s = side(CHORUS); if (s !== undefined && !effects.modulation) effects.modulation = { type: 'Chorus', rate: rate(RATE + s), depth: pct(DEPTH + s), level: pct(CLEV + s) };
    s = side(DELAY);
    if (s !== undefined) effects.delay = /^DUAL/.test(text(d, DTYPE + s)) ? { type: 'Delay', ms: ms(0x285b + s), feedback: pct(0x285d + s), level: pct(0x285f + s) } : { type: 'Delay', ms: ms(DTIME + s), feedback: pct(DFB + s), level: pct(DLEV + s) };
    const r = F.reverb && side(F.reverb[0]) !== undefined ? F.reverb.map((x) => x + side(F.reverb[0])) : get(d, MIXREV[0]) ? MIXREV : null;
    if (r) { const seconds = parseFloat(text(d, r[2])), pre = get(d, r[3]); effects.reverb = { type: text(d, r[1]), seconds, time: clamp01(seconds / 10), preDelayMs: pre, preDelay: clamp01(pre / 500), level: pct(r[4]) }; }
    const data = Array.from(d);
    return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: id, model: N, type: summary(d), data, match: hashBytes(data) } };
  }

  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === id && Array.isArray(x.data) && x.data.length === built.size) { r.mapped.push('Patch (exact)'); const d = Uint8Array.from(x.data, (v) => v & 127); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
    const d = base?.length === built.size ? Uint8Array.from(base) : init(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set();
    const put = (sx, v, what) => { if (!num(v)) return; const p = P(sx); p.set(d, Math.max(p.min, Math.min(p.max, Math.round(v)))); if (what) r.approximated.push(what); };
    const list = (sx) => { const p = P(sx); return p.options ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => [p.min + i, p.format?.(p.min + i) ?? String(p.min + i)]); };
    const like = (sx, re) => list(sx).find(([, t]) => re.test(t))?.[0], pc = (v) => (num(v) ? 100 * clamp01(v) : NaN);
    const nearest = (sx, want) => { let best = null, gap = Infinity; for (const [v, t] of list(sx)) { const f = hz(t); if (!(f > 0)) continue; const g = Math.abs(Math.log(f / want)); if (g < gap) { gap = g; best = v; } } return best; };
    // start with both sides' effects off: only what the sound has is switched on
    for (const at of [0, 0x800]) for (const sw of [F.comp[0], F.ns[0], OD, EQ, DELAY, CHORUS, ...(F.reverb ? [F.reverb[0], 0x283f] : []), ...MODS]) put(sw + at, 0);
    put(MIXREV[0], 0);
    if (c?.name) setName(d, c.name);
    const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((q) => /comp|limit/i.test(q?.type ?? ''));
    if (dyn) done.add('dynamics');
    if (squeeze) { put(F.comp[0], 1, 'Dynamics'); put(F.comp[1], (/limit/i.test(squeeze.type) || squeeze.ratio > 10 ? like(F.comp[1], /LIM/) : null) ?? 0); }
    if (stages.some((q) => /gate|suppress/i.test(q?.type ?? ''))) put(F.ns[0], 1, 'Gate');
    const dist = live(fx.distortion);
    if (dist) {
      const t = String(dist.type ?? ''), same = (sx) => list(sx).find(([, n]) => clean(n) === t)?.[0]; done.add('distortion');
      if (same(ODTYPE) === undefined && same(AMPTYPE) !== undefined) { put(AMP, 1); put(AMPTYPE, same(AMPTYPE)); put(GAIN, num(dist.drive) ? clamp01(dist.drive) * P(GAIN).max : NaN, 'Distortion'); } else {
        put(OD, 1, 'Distortion'); put(ODTYPE, same(ODTYPE) ?? (/metal/i.test(t) ? like(ODTYPE, /METAL/) : /fuzz/i.test(t) ? like(ODTYPE, /FUZZ/) : /dist|ds/i.test(t) ? like(ODTYPE, /DIST|DS/) : like(ODTYPE, /OD/)) ?? 0);
        put(DRIVE, num(dist.drive) ? clamp01(dist.drive) * P(DRIVE).max : NaN);
      }
    }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
    if (fx.eq) done.add('eq');
    if (bands.length) {
      const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2);
      put(EQ, 1); if (low) put(EQ + 2, low.gain + 20, 'EQ low'); if (high) put(EQ + 9, high.gain + 20, 'EQ high');
      if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
      two.forEach((b, i) => { if (!b) return; const o = EQ + (i ? 6 : 3); if (num(b.hz) && b.hz > 0) put(o, nearest(o, b.hz)); if (num(b.q) && b.q > 0) put(o + 1, nearest(o + 1, b.q)); put(o + 2, b.gain + 20, 'EQ mid'); });
      const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
    }
    const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null);
    if (mod) {
      const t = String(mod.type ?? ''), l = LINES.find(([, n]) => n === t) ?? LINES.find(([, n]) => ({ Flanger: /flang/i, Phaser: /phas/i, Tremolo: /trem/i, 'Auto pan': /pan/i, Vibrato: /vibr/i, 'Uni-V': /uni-?v/i, Rotary: /rotar|leslie/i })[n]?.test(t));
      done.add('modulation'); done.add('chorus');
      const at = !l || l[1] === 'Chorus' ? [RATE, DEPTH, CLEV] : [l[2], l[3], l[4]].map((o) => (o ? MODS[0] + o : null));
      if (!l || l[1] === 'Chorus') { put(CHORUS, 1); if (!/chorus|ensemble/i.test(t)) r.approximated.push(`${t || 'Modulation'} -> Chorus`); } else { put(MODS[0], 1); put(MODS[0] + 1, l[0]); if (l[1] === 'Vibrato') put(MODS[0] + 0x33, 1); if (l[1] === 'Rotary') put(MODS[0] + 0x83, 1); }
      put(at[0], pc(mod.rate), 'Modulation rate'); put(at[1], pc(mod.depth), 'Modulation depth'); if (at[2]) put(at[2], pc(mod.level), 'Modulation level');
    }
    const pitch = live(fx.pitch);
    if (pitch) {
      const b = MODS[1], cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100);
      done.add('pitch'); put(b, 1); put(b + 1, /harmon/i.test(pitch.type ?? '') ? 22 : PITCH); put(b + 0x6e, semis + 24); put(b + 0x6f, cents - 100 * semis + 50, 'Pitch'); put(b + (/harmon/i.test(pitch.type ?? '') ? 0x65 : 0x72), pc(pitch.level));
    }
    const delay = live(fx.delay);
    if (delay) {
      const ms = Math.round(delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN)), most = 1800; done.add('delay');
      if (ms > most) r.approximated.push(`Delay ${ms} ms -> ${most} ms`);
      put(DELAY, 1); put(DTYPE, 0); put(DTIME, Math.max(1, Math.min(most, ms)), 'Delay time'); put(DFB, pc(delay.feedback), 'Delay feedback'); put(DLEV, pc(delay.level), 'Delay level');
    }
    const reverb = live(fx.reverb);
    if (reverb) {
      const o = F.reverb ?? MIXREV, t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN); done.add('reverb');
      put(o[0], 1); put(o[1], list(o[1]).find(([, n]) => n === t)?.[0] ?? like(o[1], /plate/i.test(t) ? /PLATE/ : /spring/i.test(t) && F.reverb ? /SPRING/ : /ambi/i.test(t) ? /AMB/ : /room|chamber/i.test(t) ? /ROOM/ : /HALL/) ?? 0);
      put(o[2], 10 * sec - 1, 'Reverb time'); put(o[3], reverb.preDelayMs, 'Pre-delay'); put(o[4], pc(reverb.level), 'Reverb level');
    }
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
    if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, summary };
}
