// Boss SE-50 patches <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so another SE-50 gets
// every byte; other units get what they have of it. Patches from elsewhere go into the algorithm of the unit that has the most of them.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as P from './boss-se50-params.js';

const FAMILY = 'boss-se50', A = { hall: 0, room: 2, plate: 3, ambience: 4, gate: 5, delay: 9, pitch: 11, rotary: 16, keys: 18, guitar: 20 };
const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), HZ = P.KINDS.f.options.map(([, t]) => parseFloat(t) * (/k/.test(t) ? 1000 : 1));
/** The algorithm and its effects that are on. */
export const summary = (d) => { const a = P.algorithm(d), on = a.switches.map(([h]) => h).filter((h) => P.isOn(d, h)); return `${a.name}${on.length ? `: ${on.join(' > ')}` : ''}`; };

export function toCommon(raw) {
  const d = P.fit(raw), a = P.algorithm(d), effects = {}, has = (h) => a.heads.includes(h) && P.isOn(d, h);
  const v = (h, l) => { const s = a.settings.find((x) => x.head === h && x.label === l); return s && P.valueOf(s, d); }, text = (h, l) => { const s = a.settings.find((x) => x.head === h && x.label === l), w = s && P.viewOf(s), n = s && P.valueOf(s, d); return !s ? undefined : w.options ? w.options[n]?.[1] : w.format(n); };
  const pct = (h, l, other = 1) => { const n = v(h, l); return n === undefined ? other : clamp01(n / 100); }, ms = (h, l = 'Pre-delay') => parseFloat(text(h, l) ?? 0);
  const stages = [], dyn = (type, more) => stages.push({ type, ...more });
  if (has('Compressor')) dyn('compressor'); if (has('Limiter')) dyn('limiter', { ratio: parseFloat(text('Limiter', 'Ratio')) }); if (has('Noise suppressor') && v('Noise suppressor', 'Threshold') > 0) dyn('gate');
  if (stages.length) effects.dynamics = { type: stages[0].type, level: 1, stages };
  if (has('Overdrive')) effects.distortion = { type: v('Overdrive', 'Mode') > 1 ? 'Distortion' : 'Overdrive', drive: pct('Overdrive', 'Drive'), level: 1 };
  if (has('Equalizer')) effects.eq = { type: 'EQ', bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: v('Equalizer', 'Low EQ') - 12 }, { name: 'Mid', kind: 'peak', hz: HZ[v('Equalizer', 'Mid frequency')], q: 1, gain: v('Equalizer', 'Mid EQ') - 12 }, { name: 'High', kind: 'highshelf', hz: 10000, gain: v('Equalizer', 'High EQ') - 12 }] };
  const mod = [['Phaser', 'Phaser', 'Rate', 'Depth'], ['Flanger', 'Flanger', 'Rate', 'Depth'], ['Chorus', 'Chorus', 'Rate', 'Depth'], ['Panning', 'Auto pan', 'Rate', 'Depth']].find(([h]) => has(h));
  if (mod) effects.modulation = { type: mod[1], rate: pct(mod[0], mod[2]), depth: pct(mod[0], mod[3]), level: pct(mod[0], 'Level') };
  if (has('Rotary')) { const fast = v('Rotary', 'Speed'); effects.modulation = { type: 'Rotary', rate: pct('Rotary', fast ? 'High rate fast' : 'High rate slow'), depth: pct('Rotary', 'Separation'), level: 1 }; }
  const shift = ['Pitch 1', 'Pitch left'].find(has); if (shift) effects.pitch = { type: 'Pitch shifter', cents: 100 * (v(shift, 'Pitch') - (a.n === A.pitch ? 24 : 12)) + 2 * v(shift, 'Fine') - 50, level: shift === 'Pitch 1' ? pct(shift, 'Level') : pct(shift, 'Effect level') };
  const tap = ['Delay', 'Delay left', 'Delay 1'].find(has);
  if (tap) { const r = v('Delay right', 'Time'), back = has('Delay center') ? 'Delay center' : tap; effects.delay = { type: 'Delay', ms: v(tap, 'Time'), ...(r === undefined ? {} : { msR: r }), feedback: pct(back, 'Feedback', 0), level: v(tap, 'Level') === undefined ? pct(tap, 'Effect level') : pct(tap, 'Level') }; }
  const rev = ['Reverb', 'Reverb 1', 'Ambience', 'Gate reverb'].find(has);
  if (rev) { const sec = v(rev, 'Time') === undefined ? (v(rev, 'Gate time') === undefined ? 0.4 : ms(rev, 'Gate time') / 1000) : parseFloat(text(rev, 'Time')), pre = ms(rev); effects.reverb = { type: a.n < 7 ? a.name : 'Reverb', seconds: sec, time: clamp01(sec / 10), preDelayMs: pre, preDelay: clamp01(pre / 500), level: pct(rev, 'Level') }; }
  return { model: COMMON_MODEL, kind: 'effect', name: P.nameOf(d), effects, extra: { family: FAMILY, model: 'SE-50', type: summary(d), data: Array.from(d), algorithm: a.name, match: hashBytes([...d]) } };
}

export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== P.nameOf(d)) P.setName(d, c.name); return { data: d, report: tidy(r) }; }
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set();
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain), dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [];
  const squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? '')), dist = live(fx.distortion), delay = live(fx.delay), reverb = live(fx.reverb), pitch = live(fx.pitch);
  const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), kind = String(mod?.type ?? ''), others = [squeeze, gate, dist, delay, bands.length].some(Boolean), room = String(reverb?.type ?? '');
  const n = !others && !mod && !reverb && pitch ? A.pitch : !others && !reverb && !pitch && /rot/i.test(kind) ? A.rotary : /phas/i.test(kind) && !squeeze && !gate && !dist && !delay ? A.keys
    : reverb && !others && !mod && !pitch ? (/plate/i.test(room) ? A.plate : /ambien/i.test(room) ? A.ambience : /gate/i.test(room) ? A.gate : /room|chamber/i.test(room) ? A.room : A.hall) : A.guitar;
  const d = P.blank(n), a = P.ALGOS[n]; P.setName(d, c?.name); for (const [h] of a.switches) P.setOn(d, h, false);
  const find = (h, l) => a.settings.find((s) => s.head === h && s.label === l), put = (h, l, v, what) => { const s = find(h, l); if (!s || !num(v)) return; P.putValue(s, d, Math.max(0, Math.min(P.topOf(s), Math.round(v)))); if (what) r.approximated.push(what); }, per = (v) => (num(v) ? 100 * clamp01(v) : undefined);
  const use = (h, k, what) => { P.setOn(d, h, true); done.add(k); r.mapped.push(what); };
  if (n === A.guitar) {
    if (squeeze) use('Compressor', 'dynamics', 'Dynamics as Compressor'); if (gate) { put('Noise suppressor', 'Threshold', 30); done.add('dynamics'); r.mapped.push('Gate as Noise suppressor'); }
    if (dist) { use('Overdrive', 'distortion', 'Distortion as Overdrive'); put('Overdrive', 'Mode', /over|\bod\b|tube|warm|crunch|clean/i.test(String(dist.type ?? '')) ? 0 : 2); put('Overdrive', 'Drive', per(dist.drive), 'Drive'); }
  }
  if (bands.length && find('Equalizer', 'Low EQ')) {
    use('Equalizer', 'eq', 'EQ as Equalizer'); const E = 'Equalizer', low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), mid = mids.reduce((best, b) => (!best || Math.abs(b.gain) > Math.abs(best.gain) ? b : best), null);
    if (low) put(E, 'Low EQ', low.gain + 12, 'EQ low'); if (high) put(E, 'High EQ', high.gain + 12, 'EQ high');
    if (mid) { put(E, 'Mid EQ', mid.gain + 12, 'EQ mid'); if (mid.hz > 0) put(E, 'Mid frequency', HZ.reduce((b, f, i) => (Math.abs(Math.log(f / mid.hz)) < Math.abs(Math.log(HZ[b] / mid.hz)) ? i : b), 0)); }
    if (mids.length > 1) r.dropped.push(`${mids.length - 1} EQ band${mids.length > 2 ? 's' : ''}`);
  }
  if (mod && n !== A.pitch) {
    if (n === A.rotary) { use('Rotary', 'modulation', 'Modulation as Rotary'); for (const l of ['High rate slow', 'High rate fast', 'Low rate slow', 'Low rate fast']) put('Rotary', l, per(mod.rate), l === 'High rate slow' ? 'Modulation rate' : null); }
    else { const h = n === A.keys ? 'Phaser' : 'Chorus'; use(h, 'modulation', `Modulation as ${h}`); if (h === 'Chorus' && !/chor|^$/i.test(kind)) r.approximated.push(`${kind} as Chorus`); put(h, 'Rate', per(mod.rate), 'Modulation rate'); put(h, 'Depth', per(mod.depth), 'Modulation depth'); if (/flang/i.test(kind)) put(h, 'Feedback', per(mod.feedback ?? 0.5)); }
    done.add('chorus');
  }
  if (pitch && n === A.pitch) { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); use('Pitch 1', 'pitch', 'Pitch as Pitch 1'); put('Pitch 1', 'Pitch', semis + 24); put('Pitch 1', 'Fine', (cents - 100 * semis + 50) / 2, 'Fine pitch'); put('Pitch 1', 'Level', per(pitch.level), 'Pitch level'); }
  if (delay) { const s = find('Delay', 'Time'), want = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : 400); use('Delay', 'delay', 'Delay as Delay'); if (want > s.max) r.approximated.push(`Delay ${Math.round(want)} ms -> ${s.max} ms`); put('Delay', 'Time', want, 'Delay time'); put('Delay', 'Feedback', per(delay.feedback ?? 0), 'Feedback'); put('Delay', 'Level', per(delay.level), 'Delay level'); }
  if (reverb) {
    const h = ['Reverb', 'Ambience', 'Gate reverb'].find((y) => a.heads.includes(y)), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : undefined); use(h, 'reverb', `Reverb as ${n < 7 ? a.name : 'Reverb'}`);
    if (num(sec)) { put(h, 'Time', 10 * sec - 1, 'Reverb time'); put(h, 'Gate time', 200 * sec - 1, 'Gate time'); } if (num(reverb.preDelayMs)) put(h, 'Pre-delay', reverb.preDelayMs / (find(h, 'Pre-delay').kind === 'd2' ? 2 : 1), 'Pre-delay'); put(h, 'Level', per(reverb.level), 'Reverb level');
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
  return { data: P.fit(d), report: tidy(r) };
}
