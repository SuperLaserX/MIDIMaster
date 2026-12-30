// Line 6 POD xt: to and from the common form of a sound. The amp is effects.distortion, the equalizer effects.eq, the modulation, delay, reverb, compressor and
// wah their own. Only models that every unit has are chosen for a sound from another unit.
import { AMPS, MODS, DELAYS, REVERBS, STOMPS, WAHS, BAND1, BAND2, BAND3, BAND4 } from './line6-podxt-data.js';
import { SET, S, EQ, STOMP, MOD, DELAY, word, putWord, hzOf, fromHz, msOf, fromMs, clampTo, nearest } from './line6-podxt-params.js';

const val = (d, n) => d[SET + n], put = (d, n, v) => { d[SET + n] = v; }, on = (d, n) => val(d, n) > 63, unity = (v) => v / 127;
const settingOf = (table, i, label) => table[i]?.find((x) => x[0] === label)?.[1], part = (d, table, i, label, or) => { const n = settingOf(table, i, label); return n === undefined ? or : unity(val(d, n)); };
const KIND = [[/chorus/i, 'CHORUS'], [/flang|purple/i, 'FLANGER'], [/phas|vibe/i, 'PHASER'], [/trem|square$/i, 'TREMOLO'], [/rotary/i, 'ROTARY'], [/pan/i, 'AUTO PAN']];
/** The divisions of the tempo notes, in quarters. */
const BEATS = [0, 4, 3, 2, 4 / 3, 1.5, 1, 2 / 3, 0.75, 0.5, 1 / 3, 0.375, 0.25, 1 / 6];
const DRIVES = new Set([0, 1, 2, 3, 4, 10, 11, 12, 13, 27, 28]), COMPS = new Set([5, 6, 7, 14]);

export function toCommon(d) {
  const e = {}, bpm = Math.max(30, word(d, S.tempo, S.tempoL) / 10), beat = (n) => 60 / bpm * BEATS[val(d, n)];
  if (!on(d, S.ampBypass) && val(d, S.amp)) e.distortion = { type: AMPS[val(d, S.amp)], drive: unity(val(d, S.drive)), level: unity(val(d, S.volume)) };
  const tone = [['bass', 100], ['mid', 600], ['treble', 3000], ['presence', 5000]].map(([k, hz]) => ({ hz, name: k, gain: Math.round((val(d, S[k]) - 64) * 12 / 64) }));
  e.eq = on(d, S.eqOn) ? { type: '4-band', bands: EQ.map(([f, g, t], i) => ({ hz: t[val(d, f)], name: `Band ${i + 1}`, gain: (val(d, g) - 64) / 5 })), level: 1 } : { type: 'Tone', bands: tone, level: 1 };
  const st = val(d, S.stomp); if (on(d, S.stompOn) && COMPS.has(st)) e.compressor = { type: STOMPS[st], level: part(d, STOMP, st, 'Level', 0.5), depth: part(d, STOMP, st, 'Sustain', 0.5) }; else if (on(d, S.comp)) e.compressor = { type: 'Compressor', threshold: (val(d, 9) >> 1) - 63, level: 1 };
  if (on(d, S.stompOn) && DRIVES.has(st)) e.insert = { type: STOMPS[st], drive: part(d, STOMP, st, 'Drive', 0.5), level: 1 };
  if (on(d, S.modOn)) {
    const i = val(d, S.mod), note = val(d, S.modNote), hz = i === 8 || i === 9 ? (val(d, S.modSpeed) > 15 ? 6.5 : 0.8) : note ? 1 / beat(S.modNote) : hzOf(word(d, S.modSpeed, S.modSpeedL));
    const m = { type: KIND.find(([r]) => r.test(MODS[i]))?.[1] || MODS[i].toUpperCase(), depth: part(d, MOD, i, 'Depth', 0.6), hz, level: unity(val(d, S.modMix)) }; const fb = part(d, MOD, i, 'Feedback'); if (fb !== undefined) m.feedback = fb;
    m.rate = clampTo(100 * Math.log(Math.max(0.1, hz) / 0.1) / Math.log(100), 0, 100) / 100; e.modulation = m; if (m.type === 'CHORUS') e.chorus = { ...m };
  }
  if (on(d, S.delayOn)) { const i = val(d, S.delay); e.delay = { type: DELAYS[i], time: val(d, S.timeNote) ? 1000 * beat(S.timeNote) : msOf(word(d, S.time, S.timeL)), feedback: part(d, DELAY, i, 'Feedback', part(d, DELAY, i, 'Feedback left', 0.3)), level: unity(val(d, S.delayMix)) }; }
  if (on(d, S.reverbOn)) e.reverb = { type: REVERBS[val(d, S.reverb)], time: unity(val(d, S.decay)), level: unity(val(d, S.reverbLevel)) }; if (on(d, S.wahOn)) e.wah = { type: WAHS[val(d, S.wah)], position: unity(val(d, 4)), level: 1 }; return e;
}

const same = (list, t) => list.findIndex((x) => x.toLowerCase() === String(t || '').toLowerCase());
export function fromCommon(fx, d, r, done) {
  const live = (e) => e && (e.level ?? 1) > 0, u = (v, or) => clampTo(127 * (Number.isFinite(v) ? v : or), 0, 127), setting = (table, i, label, v) => { const n = settingOf(table, i, label); if (n !== undefined && Number.isFinite(v)) put(d, n, u(v)); };
  if (live(fx.distortion)) {
    const e = fx.distortion, i = same(AMPS, e.type), want = Number.isFinite(e.drive) ? e.drive : 0.4; const pick = i >= 0 ? i : /clean|jazz|acoustic/i.test(e.type) ? 14 : /metal|rectif|tread|high|insane/i.test(e.type) || want > 0.8 ? 26 : /lead|solo|dist|fuzz/i.test(e.type) || want > 0.55 ? 22 : want > 0.25 ? 18 : 14;
    put(d, S.amp, pick); put(d, S.ampBypass, 0); put(d, S.drive, u(want)); if (Number.isFinite(e.level)) put(d, S.volume, Math.max(40, u(e.level))); r.approximated.push(`Amp: ${AMPS[pick]}`); done('distortion');
  }
  const src = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain));
  if (src.length) {
    const T = [BAND1, BAND2, BAND3, BAND4], free = new Set([0, 1, 2, 3]); for (const [, g] of EQ) put(d, g, 64);
    const cost = (k, hz) => Math.abs(Math.log(T[k][nearest(T[k], hz)] / hz)) * 10 + Math.abs(Math.log(Math.sqrt(T[k][0] * T[k][127]) / hz));
    for (const b of [...src].sort((a, c) => Math.abs(c.gain) - Math.abs(a.gain)).slice(0, 4)) { const k = [...free].sort((a, c) => cost(a, b.hz) - cost(c, b.hz))[0]; free.delete(k); put(d, EQ[k][0], nearest(T[k], b.hz)); put(d, EQ[k][1], clampTo(64 + 5 * b.gain, 0, 127)); }
    put(d, S.eqOn, 127); r.approximated.push('Equalizer: the four strongest bands'); done('eq');
  }
  const c = live(fx.compressor) ? fx.compressor : null; if (c) { put(d, S.comp, 127); if (Number.isFinite(c.threshold)) put(d, 9, clampTo(2 * (63 + c.threshold), 0, 126)); r.approximated.push('Compressor'); done('compressor'); }
  const m = live(fx.modulation) ? fx.modulation : live(fx.chorus) ? { type: 'CHORUS', ...fx.chorus } : null;
  if (m) {
    const t = String(m.type || ''), own = same(MODS.slice(0, 11), t), i = own >= 0 ? own : /ROTARY|LESLIE/i.test(t) ? 8 : /PAN/i.test(t) ? 10 : /TREM/i.test(t) ? 6 : /FLANG/i.test(t) ? 2 : /PHAS|VIBE/i.test(t) ? 4 : 0, hz = m.hz ?? (Number.isFinite(m.rate) ? 0.1 * 100 ** m.rate : 0.8);
    put(d, S.mod, i); put(d, S.modOn, 127); put(d, S.modNote, 0); if (i === 8) put(d, S.modSpeed, hz > 2 ? 127 : 0); else putWord(d, S.modSpeed, S.modSpeedL, fromHz(hz)); setting(MOD, i, 'Depth', m.depth); setting(MOD, i, 'Feedback', m.feedback); put(d, S.modMix, u(m.level, 0.5)); r.approximated.push(`Modulation: ${MODS[i]}`); done('modulation', 'chorus');
  }
  if (live(fx.delay)) { const e = fx.delay, own = same(DELAYS.slice(0, 9), e.type), i = own >= 0 ? own : /ANALOG/i.test(e.type || '') ? 0 : /TAPE|TUBE/i.test(e.type || '') ? 2 : /PING|PAN|CROSS/i.test(e.type || '') ? 7 : 5; put(d, S.delay, i); put(d, S.delayOn, 127); put(d, S.timeNote, 0); if (Number.isFinite(e.time)) putWord(d, S.time, S.timeL, fromMs(e.time)); setting(DELAY, i, 'Feedback', e.feedback); put(d, S.delayMix, u(e.level, 0.3)); r.approximated.push(`Delay: ${DELAYS[i]}`); done('delay'); }
  if (live(fx.reverb)) { const e = fx.reverb, own = same(REVERBS, e.type), t = String(e.type || ''), i = own >= 0 ? own : /SPRING/i.test(t) ? 1 : /ROOM|AMBI/i.test(t) ? 3 : /PLATE/i.test(t) ? 13 : /CHAMB/i.test(t) ? 10 : /LARGE|CATH/i.test(t) ? 8 : 7; put(d, S.reverb, i); put(d, S.reverbOn, 127); if (Number.isFinite(e.time)) put(d, S.decay, u(e.time > 1 ? Math.min(1, e.time / 6) : e.time)); put(d, S.reverbLevel, u(e.level, 0.3)); r.approximated.push(`Reverb: ${REVERBS[i]}`); done('reverb'); }
  if (live(fx.wah)) { const i = Math.max(0, same(WAHS, fx.wah.type)); put(d, S.wah, i); put(d, S.wahOn, 127); if (Number.isFinite(fx.wah.position)) put(d, 4, u(fx.wah.position)); r.approximated.push(`Wah: ${WAHS[i]}`); done('wah'); }
}
