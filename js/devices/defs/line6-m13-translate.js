// Line 6 M13: to and from the common form of a sound. Four units play one effect each, so a scene gives at most four effects.
import { MODELS } from './line6-m13-data.js';
import { AT, beatsOf, clampTo, modelOf, putModel, putValue, range, real, slotAt, unitAt, valueOf } from './line6-m13-params.js';

const DYN = 0, DRIVE = 1, MOD = 2, DELAY = 6, REVERB = 7, WAH = 8;
const TYPE = [[/chorus|dimension/i, 'CHORUS'], [/flang/i, 'FLANGER'], [/phas|vibe/i, 'PHASER'], [/trem/i, 'TREMOLO'], [/rotary/i, 'ROTARY'], [/panner/i, 'AUTO PAN'], [/vibrato/i, 'VIBRATO'], [/ring/i, 'RING MODULATOR'], [/shift/i, 'FREQUENCY SHIFTER']];
const settingOf = (m, label) => m.sets.find((x) => x.label === label), wide = (hz) => clampTo(100 * Math.log(Math.max(0.1, hz) / 0.1) / Math.log(150), 0, 100) / 100;
export const playing = (d) => range(4).filter((u) => d[unitAt(u)] === 1).map((u) => [u, d[unitAt(u) + 1], modelOf(d, u, d[unitAt(u) + 1])]).filter(([, , m]) => m);

export function toCommon(d) {
  const e = {}, bpm = real(d, AT.tempo) || 120, put = (k, v) => { if (e[k]) return false; e[k] = v; return true; };
  for (const [u, s, m] of playing(d)) {
    const v = (label, or) => { const x = settingOf(m, label); return x ? valueOf(d, u, s, x) : or; }, note = d[slotAt(u, s) + 5], mix = v('Mix', 1);
    if (m.kind === DYN) put('compressor', { type: m.name, depth: v('Sustain', v('Sensitivity', v('Amount', 0.5))), level: v('Level', 0.5) });
    if (m.kind === DRIVE && m.name !== 'Volume Pedal') { const x = { type: m.name, drive: v('Drive', 0.5), level: v('Output', 0.5) }; if (!put('distortion', x)) put('insert', x); }
    if (m.kind === MOD) {
      const set = settingOf(m, 'Speed'), raw = v('Speed', 0.3), hz = set?.show === 13 ? (note ? bpm / 60 / beatsOf(note) : 0.1 + 14.9 * raw) : set?.show === 60 ? (raw > 0.396 ? 6.5 : 0.8) : 0.1 * 150 ** raw;
      const x = { type: TYPE.find(([r]) => r.test(m.name))?.[1] || m.name.toUpperCase(), depth: v('Depth', 0.6), hz, rate: wide(hz), level: mix }, fb = v('Feedback', v('Regeneration')); if (fb !== undefined) x.feedback = fb;
      if (put('modulation', x) && x.type === 'CHORUS') e.chorus = { ...x };
    }
    if (m.kind === DELAY) put('delay', { type: m.name, time: note ? 60000 / bpm * beatsOf(note) : 20 + 1980 * v('Time', v('Left time', 0.2)), feedback: v('Feedback', v('Left feedback', 0.3)), level: mix });
    if (m.kind === REVERB) put('reverb', { type: m.name, time: v('Decay', v('Dwell', 0.5)), level: mix }); if (m.kind === WAH) put('wah', { type: m.name, position: v('Position', 0.5), level: 1 });
    if (m.name === 'Graphic EQ') put('eq', { type: '5-band', level: 1, bands: [['80 Hz', 80], ['220 Hz', 220], ['440 Hz', 440], ['1.1 kHz', 1100], ['2.2 kHz', 2200]].map(([label, hz]) => ({ hz, name: label, gain: Math.round((24 * v(label, 0.5) - 12) * 10) / 10 })) });
  }
  return e;
}

const byName = (kind, t) => [...MODELS.values()].find((m) => m.kind === kind && m.name.toLowerCase() === String(t || '').toLowerCase())?.id;
const unity = (v, or) => { const x = Number.isFinite(v) ? v : or; return Math.fround(Math.max(0, Math.min(1, x))); };
/** One effect per unit, in the order of the signal. What finds no unit is told, not hidden in a place that does not play. */
export function fromCommon(fx, d, r, done) {
  const on = (e) => e && (e.level ?? 1) > 0, jobs = [], add = (key, unit, id, sets) => jobs.push({ key, unit, id, sets });
  if (on(fx.distortion)) { const e = fx.distortion, w = Number.isFinite(e.drive) ? e.drive : 0.4, t = String(e.type || ''); add('distortion', 0, byName(DRIVE, t) ?? (/fuzz/i.test(t) ? 0x5000f : /metal|high|insane|rect/i.test(t) || w > 0.8 ? 0x50016 : /dist|lead/i.test(t) || w > 0.55 ? 0x5000b : /screamer/i.test(t) ? 0x5000e : 0x5000d), { Drive: w, Output: e.level }); }
  if (on(fx.compressor)) add('compressor', 0, byName(DYN, fx.compressor.type) ?? 0x0000e, { Sustain: fx.compressor.depth, Sensitivity: fx.compressor.depth, Level: Number.isFinite(fx.compressor.threshold) ? undefined : fx.compressor.level });
  if (on(fx.wah)) add('wah', 0, byName(WAH, fx.wah.type) ?? 0x6000b, { Position: fx.wah.position });
  const m = on(fx.modulation) ? fx.modulation : on(fx.chorus) ? { type: 'CHORUS', ...fx.chorus } : null;
  if (m) {
    const t = String(m.type || ''), id = byName(MOD, t) ?? (/ROTARY|LESLIE/i.test(t) ? 0x30026 : /PAN/i.test(t) ? 0x3002f : /TREM/i.test(t) ? 0x30020 : /FLANG/i.test(t) ? 0x30028 : /PHAS|VIBE/i.test(t) ? 0x30022 : /RING/i.test(t) ? 0x3002e : /VIBR/i.test(t) ? 0x3002d : 0x3002a), hz = Number.isFinite(m.hz) ? m.hz : Number.isFinite(m.rate) ? 0.1 * 150 ** m.rate : 0.8;
    add(on(fx.modulation) ? 'modulation' : 'chorus', 1, id, { Speed: id === 0x30026 ? (hz > 2 ? 1 : 0) : settingOf(MODELS.get(id), 'Speed')?.show === 13 ? (hz - 0.1) / 14.9 : wide(hz), Depth: m.depth, Feedback: m.feedback, Mix: m.level });
  }
  if (on(fx.delay)) { const e = fx.delay, t = String(e.type || ''); add('delay', 2, byName(DELAY, t) ?? (/ANALOG|BBD/i.test(t) ? 0x20014 : /TAPE|ECHO/i.test(t) ? 0x20018 : /PING|PAN|CROSS/i.test(t) ? 0x20020 : /REVERSE/i.test(t) ? 0x20021 : 0x20011), { Time: ((Number.isFinite(e.time) ? e.time : 400) - 20) / 1980, 'Left time': (e.time - 20) / 1980, 'Right time': (e.time - 20) / 1980, Feedback: e.feedback, 'Left feedback': e.feedback, 'Right feedback': e.feedback, Mix: e.level }); }
  if (on(fx.reverb)) { const e = fx.reverb, t = String(e.type || ''); add('reverb', 3, byName(REVERB, t) ?? (/SPRING/i.test(t) ? 0x4001d : /PLATE/i.test(t) ? 0x4001e : /ROOM|AMBI/i.test(t) ? 0x4001f : /CHAMB/i.test(t) ? 0x40020 : /CATH|CAVE|LARGE/i.test(t) ? 0x40024 : 0x40021), { Decay: e.time, Dwell: e.time, Mix: e.level }); }
  if (!jobs.length) return; for (const u of range(4)) d[unitAt(u)] = 0;
  const free = new Set(range(4)); for (const j of jobs) if (free.has(j.unit)) { j.at = j.unit; free.delete(j.unit); } for (const j of jobs) if (j.at === undefined) { const u = [...free][0]; if (u !== undefined) { j.at = u; free.delete(u); } }
  for (const j of jobs) {
    if (j.at === undefined) continue; const u = j.at, x = MODELS.get(j.id); d[unitAt(u)] = 1; d[unitAt(u) + 1] = 0; d[unitAt(u) + 2] = 0; d[slotAt(u, 0) + 5] = 0; d[slotAt(u, 0) + 6] = 0; putModel(d, u, 0, j.id);
    for (const [label, v] of Object.entries(j.sets)) { const set = settingOf(x, label); if (set && Number.isFinite(v)) putValue(d, u, 0, set, unity(v, 0.5)); } r.approximated.push(`${j.key[0].toUpperCase()}${j.key.slice(1)}: ${x.name}, in unit ${u + 1}`); done(j.key); if (j.key === 'modulation' && String(fx.modulation.type).toUpperCase() === 'CHORUS') done('chorus');
  }
}
