// Roland U-110 parts and patches <-> the shared synth model (core/mainlib/common.js).
//
// A part plays one ROM tone; its envelope and velocity settings are offsets to the tone's own. So a sound of another instrument
// becomes the tone with the nearest name (an open choice), and what a ROM tone cannot follow (filter, wave mixes) is reported.
import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, nearestName, featureChoice } from './translate-helpers.js';
import * as U from './roland-u110-data.js';

export const U110_FAMILY = 'roland-u110';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const NAMES = U.TONES.map(([n]) => n), DRUMS = NAMES.indexOf('DRUMS');
const P = Object.fromEntries(U.partParams.map((p) => [p.key, p]));

// words of other makers' names -> a tone
const KINDS = [
  [/drum|\bkit\b|rhythm/i, 'DRUMS'], [/vib(es|raphone)?\b/i, 'VIB 1'], [/marimba|xylo|kalimba/i, 'MARIMBA'], [/bell|glock|chime|celest|music ?box/i, 'BELL 1'],
  [/e(l|lec|lectric)?\.? ?p(iano|no|f)|rhodes|\bep\b|wurl|tine/i, 'E.PIANO 1'], [/piano|\bpf\b|grand|honky/i, 'A.PIANO 1'], [/organ|\borg\b/i, 'E.ORGAN 1'], [/slap|thumb/i, 'SLAP 1'], [/fretless/i, 'FRETLESS 1'],
  [/ac.*bass|upright|contrabass/i, 'AC.BASS'], [/pick.*bass/i, 'PICKED 1'], [/syn.*bass|bass.*syn/i, 'SYN.BASS 1'], [/bass(?!oon)/i, 'FINGERED 1'], [/nylon|steel|ac.*g(ui)?t|acoustic|\bgut\b/i, 'A.GUITAR 1'], [/guitar|\bgtr\b|dist|clean|mute/i, 'E.GUITAR 1'],
  [/choir|voice|vox|ooh|aah/i, 'CHOIR 1'], [/string|violin|cello|viola|orch|pad/i, 'STRINGS 1'], [/shaku/i, 'SHAKU 1'], [/flute|picc|recorder|pan ?pipe/i, 'FLUTE 1'], [/sax/i, 'SAX 1'], [/soft.*tr?p|flugel/i, 'SOFT TP 1'], [/trumpet|trombone|\bt(p|rb)\b/i, 'TP / TRB 1'], [/brass|horn/i, 'BRASS 1'],
];
const nameOf = (d) => U.toneOf(d[0] & 31, d[1])?.[0] ?? `Card ${d[0] & 31} tone ${d[1] + 1}`;
/** The internal tone for a wave or sound name: {value, exact}, or null. */
function toneFor(text) {
  const want = String(text ?? '').replace(/^(rom|sample):/, '');
  if (!want.trim()) return null;
  const same = NAMES.findIndex((n) => norm(n) === norm(want));
  if (same >= 0) return { value: same, exact: true };
  const near = KINDS.find(([re]) => re.test(want)), i = near ? NAMES.indexOf(near[1]) : nearestName(want, NAMES);
  return i >= 0 ? { value: i, exact: false } : null;
}

// ------------------------------------------------------------------ one part
// +-7 steps around the tone's own envelope, higher is faster
const attackOf = (v) => (v >= 0 ? 0 : -v / 7), releaseOf = (v) => (v <= 0 ? 0.3 - 0.1 * v : 0.3 * (1 - v / 7));
export function partToCommon(d) {
  const g = (k) => readParam(d, P[k]), media = d[0] & 31, tone = U.toneOf(media, d[1]), name = tone ? nameOf(d) : '';
  const osc = { on: true, wave: `rom:${nameOf(d)}`, coarse: g('coarse'), fine: g('fine'), level: 1 };
  return {
    model: COMMON_MODEL, kind: 'patch', name,
    voice: { mode: 'poly', bendUp: g('bend'), bendDown: g('bend') },
    osc: tone?.[1] === 2 ? [osc, { ...osc, fine: osc.fine + g('detune') }] : [osc], mix: { balance: 0 },
    pitch: { lfo1: g('autoDepth') / 15, target: 'osc1+2' },
    amp: { level: g('level') / 127, pan: 'off', env: { attack: attackOf(g('attack')), decay: 0, sustain: 1, release: releaseOf(g('release')) } },
    lfo: [{ wave: 'triangle', rate: g('rate') / 127, fade: g('autoDelay') / 15 }],
    extra: { family: U110_FAMILY, part: toBase64(d.subarray(0, U.PART)), match: hashBytes(d.subarray(0, U.PART)) },
  };
}

export function partFromCommon(c, base) {
  const r = emptyReport(), choices = [];
  if (c.extra?.family === U110_FAMILY && c.extra.part) {
    const raw = fromBase64(c.extra.part);
    if (raw.length === U.PART) { r.mapped.push('Every setting, exactly'); return { data: U.cleanPart(raw), report: r }; }
  }
  const d = U.cleanPart(Uint8Array.from(base));
  const set = (k, v, what) => { if (!num(v)) return; writeParam(d, P[k], v); if (what) r.mapped.push(what); };
  const osc = (c.osc || []).filter((o) => o && o.on !== false), isRom = (o) => /^(rom|sample):/.test(o?.wave || '');
  const lead = osc.find(isRom) || osc[0];
  // a ROM wave's own name says most, then the sound's name, then the plain waves
  const byWave = isRom(lead) ? toneFor(lead.wave) : null;
  const pick = byWave || toneFor(c.name) || { value: NAMES.indexOf(lead?.wave === 'square' ? 'E.ORGAN 1' : 'STRINGS 1'), exact: false };
  const wanted = byWave ? lead.wave.replace(/^(rom|sample):/, '') : c.name || lead?.wave || 'sound';
  set('media', 0); set('tone', pick.value);
  if (pick.exact) r.mapped.push(`Tone ${wanted}`);
  else {
    r.approximated.push(`${wanted} \u2192 ${NAMES[pick.value]} (the U-110 plays ROM tones only)`);
    choices.push(featureChoice('Tone', 'osc-wave', lead?.wave ?? `rom:${wanted}`, U.toneOptions(0, 0), pick.value, { param: 'tone' }));
  }
  if (lead) {
    const coarse = (num(lead.coarse) ? lead.coarse : 0) + 12 * (c.voice?.octave || 0);
    set('coarse', coarse, 'Tuning'); set('fine', lead.fine || 0);
    if (Math.abs(coarse) > 12) r.approximated.push(`Coarse ${coarse} \u2192 \u00b112`);
  }
  if (osc.length > 1) r.dropped.push('Further oscillators (a part plays one tone)');
  if (num(c.voice?.bendUp)) { set('bend', c.voice.bendUp, 'Bend range'); if (num(c.voice.bendDown) && c.voice.bendDown !== c.voice.bendUp) r.approximated.push('Bend down \u2192 as far as up'); }
  set('autoDepth', Math.abs(c.pitch?.lfo1 ?? 0) * 15, c.pitch?.lfo1 ? 'Vibrato depth' : null);
  const lfo = c.lfo?.[0];
  if (lfo) { set('rate', (lfo.rate ?? 0.4) * 127, 'LFO rate'); set('autoDelay', (lfo.fade ?? 0) * 15); if (lfo.wave && lfo.wave !== 'triangle') r.approximated.push(`LFO ${lfo.wave} \u2192 the one LFO wave`); }
  if (num(c.amp?.level)) set('level', c.amp.level * 127, 'Level');
  const e = c.amp?.env;
  if (e) {
    const rel = e.release ?? 0.3;
    set('attack', -7 * (e.attack ?? 0)); set('release', rel >= 0.3 ? -10 * (rel - 0.3) : 7 * (1 - rel / 0.3));
    r.approximated.push('Amplifier envelope \u2192 faster or slower than the tone\'s own');
  }
  if (c.filter) r.dropped.push('Filter (the U-110 has none)');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  if (c.pitch?.lfo2 || c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('Further LFO depths');
  if (c.mix?.ring || c.mix?.crossMod || c.mix?.sync) r.dropped.push('Ring modulation, cross modulation, sync');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} (parts are always polyphonic)`);
  if (c.voice?.portamento?.on) r.dropped.push('Portamento');
  if (c.tone?.bass || c.tone?.treble) r.dropped.push('Bass and treble');
  if (c.velocity || c.controller) r.dropped.push('Velocity and controller depths');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio');
  if (Object.values(c.effects || {}).some((x) => x && (x.level ?? 1) > 0)) r.dropped.push('Effects (chorus and tremolo belong to the whole patch)');
  return { data: d, report: tidy(r), choices };
}

// ------------------------------------------------------------------ the whole patch, six parts
const partOf = (d, p) => d.subarray(U.partAt(p), U.partAt(p) + U.PART);
export function patchToCommon(d) {
  const stereo = U.isStereo(d[14]);
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: U.getName(d),
    parts: U.PARTS.map((p) => {
      const x = partOf(d, p), g = (k) => readParam(x, P[k]), drums = !(x[0] & 31) && x[1] === DRUMS;
      return { label: `Part ${p + 1}`, on: g('out') < 6, channel: g('ch'), name: nameOf(x), ...(drums ? { rhythm: true } : {}), program: { bank: x[0] & 31, number: x[1] }, level: g('level') / 127, pan: 0, transpose: g('coarse'), fine: g('fine'), low: g('lo'), high: g('hi') };
    }),
    effects: stereo ? { ...(d[16] ? { chorus: { type: 'Chorus', level: d[16] / 15, rate: d[15] / 15 } } : {}), ...(d[18] ? { tremolo: { type: 'Tremolo', level: d[18] / 15, rate: d[17] / 15 } } : {}) } : {},
    extra: { family: U110_FAMILY, patch: toBase64(d.subarray(0, U.PATCH)), match: hashBytes(d.subarray(0, U.PATCH)) },
  };
}

export function patchFromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === U110_FAMILY && c.extra.patch) {
    const raw = fromBase64(c.extra.patch);
    if (raw.length === U.PATCH) { r.mapped.push('Every setting, exactly'); return { data: U.cleanPatch(raw), report: r }; }
  }
  let d = U.cleanPatch(Uint8Array.from(base));
  if (c.name) { d = U.withName(d, [...String(c.name)].filter((x) => U.NAME_CHARS.includes(x)).slice(0, 10).join('')); r.mapped.push('Name'); }
  const parts = (c.parts || []).filter(Boolean), fx = c.effects ?? {}, chorus = fx.chorus ?? fx.modulation, stereo = !!(chorus || fx.tremolo);
  if (parts.length) d[14] = stereo ? 20 : 0; // 31 voices for all: L31 R31, or 31 on output 1
  let k = 0, open = 0;
  parts.forEach((p, i) => {
    if (k > 5) { r.dropped.push(`Part ${i + 1} (six parts at most)`); return; }
    const x = partOf(d, k), set = (key, v) => { if (num(v)) writeParam(x, P[key], clamp(v, P[key].min ?? 0, P[key].max ?? 127)); };
    const tone = p.rhythm ? { value: DRUMS, exact: norm(p.name) === 'drums' } : toneFor(p.name);
    if (tone) { set('media', 0); x[1] = tone.value; (tone.exact ? r.mapped : r.approximated).push(`Part ${k + 1} ${p.name ?? 'drums'}${tone.exact ? '' : ` \u2192 ${NAMES[tone.value]}`}`); } else open++;
    writeParam(x, P.out, p.on === false ? 6 : 0);
    if (num(p.channel)) writeParam(x, P.ch, p.channel & 15);
    set('level', num(p.level) ? p.level * 127 : undefined); set('coarse', p.transpose); set('fine', p.fine);
    if (Math.abs(p.transpose ?? 0) > 12) r.approximated.push(`Part ${k + 1} transpose ${p.transpose} \u2192 \u00b112`);
    writeParam(x, P.lo, p.low ?? 0); writeParam(x, P.hi, p.high ?? 127);
    if (num(p.pan) && Math.abs(p.pan) > 0.05) r.dropped.push('Pan (the U-110 has outputs instead)');
    r.mapped.push(`Part ${k + 1}: channel, level, tuning, key range`);
    k++;
  });
  if (parts.length) for (; k < 6; k++) writeParam(partOf(d, k), P.out, 6);
  if (open) r.approximated.push(`${open} part ${open === 1 ? 'tone' : 'tones'} left as they were (no such tone)`);
  if (parts.length) { d[16] = chorus ? clamp((chorus.level ?? 0.5) * 15, 0, 15) : 0; d[18] = fx.tremolo ? clamp((fx.tremolo.level ?? 0.5) * 15, 0, 15) : 0; }
  if (num(chorus?.rate)) d[15] = clamp(chorus.rate * 15, 0, 15);
  if (num(fx.tremolo?.rate)) d[17] = clamp(fx.tremolo.rate * 15, 0, 15);
  if (chorus) (/chorus/i.test(chorus.type ?? 'chorus') ? r.mapped : r.approximated).push(/chorus/i.test(chorus.type ?? 'chorus') ? 'Chorus' : `${chorus.type} \u2192 Chorus`);
  if (fx.tremolo) r.mapped.push('Tremolo');
  for (const x of Object.keys(fx)) if (fx[x] && !['chorus', 'tremolo', 'modulation'].includes(x)) r.dropped.push(`Effect: ${x}`);
  if (num(c.tempo)) r.dropped.push('Tempo');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio');
  return { data: U.cleanPatch(d), report: tidy(r) };
}
