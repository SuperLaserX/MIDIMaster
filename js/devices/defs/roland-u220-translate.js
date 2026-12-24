// Roland U-20 / U-220 timbres, patches and rhythm sets <-> the shared synth model (core/mainlib/common.js).
//
// A timbre plays one ROM tone; its envelope and velocity settings are offsets to the tone's own. So a sound of another instrument
// becomes the tone with the nearest name (an open choice), and what a ROM tone cannot follow (filter, wave mixes) is reported.
// Timbres and rhythm sets are the same bytes on both units; a patch keeps the bytes of the unit it came from.
import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, nearestName, featureChoice, effectKind } from './translate-helpers.js';
import * as U from './roland-u220-data.js';

export const U220_FAMILY = 'roland-u220';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const NAMES = U.TONES, cut = (s) => [...String(s)].filter((x) => U.NAME_CHARS.includes(x)).slice(0, 12).join('');
const T = Object.fromEntries(U.timbreParams.map((p) => [p.key, p]));

// words of other makers' names -> a tone
const KINDS = [
  [/drum|\bkit\b|rhythm/i, 'DRUMS'], [/vib(es|raphone)?\b/i, 'VIB 1'], [/marimba|xylo|kalimba/i, 'MARIMBA'], [/fantasia/i, 'FANTASIA'], [/bell|glock|chime|celest|music ?box/i, 'BELL 1'],
  [/e(l|lec|lectric)?\.? ?p(iano|no|f)|rhodes|\bep\b|wurl|tine/i, 'E.PIANO 1'], [/piano|\bpf\b|grand|honky/i, 'A.PIANO 1'], [/rot.*organ|rock.*organ/i, 'R.ORGAN 1'], [/organ|\borg\b/i, 'E.ORGAN 1'], [/slap|thumb/i, 'SLAP 1'], [/fretless/i, 'FRETLESS 1'],
  [/ac.*bass|upright|contrabass/i, 'AC.BASS'], [/pick.*bass/i, 'PICKED 1'], [/syn.*bass|bass.*syn/i, 'SYN.BASS 1'], [/bass(?!oon)/i, 'FINGERED 1'], [/heavy|dist|metal.*g/i, 'HEAVY.EG 1'], [/nylon|steel|ac.*g(ui)?t|acoustic|\bgut\b/i, 'A.GUITAR 1'], [/guitar|\bgtr\b|clean|mute/i, 'E.GUITAR 1'],
  [/syn.*(choir|vox|voice)/i, 'SYN CHOIR'], [/choir|voice|vox|ooh|aah/i, 'CHOIR 1'], [/pizz/i, 'PIZZ'], [/pad|jp.*str|syn.*str/i, 'STRINGPAD1'], [/string|violin|cello|viola|orch/i, 'STRINGS 1'], [/calliope/i, 'CALLIOPE'], [/shaku/i, 'SHAKU 1'], [/flute|picc|recorder|pan ?pipe/i, 'FLUTE 1'],
  [/sax/i, 'SAX 1'], [/soft.*tr?p|flugel/i, 'SOFT TP 1'], [/trumpet|trombone|\bt(p|rb)\b/i, 'TP / TRB 1'], [/syn.*br|jp.*br/i, 'JP.BRASS 1'], [/brass|horn/i, 'BRASS 1'], [/harp/i, 'SYNTH HARP'], [/saw|lead/i, 'SAW WAVE 1'], [/pulse|square/i, 'PULSEWAVE1'],
];
const PLAIN = { saw: 'SAW WAVE 1', supersaw: 'SAW WAVE 2', square: 'PULSEWAVE1', pulse: 'PULSEWAVE2' };
const nameOf = (media, n) => U.toneOf(media, n) ?? `Card ${media} tone ${n + 1}`;
/** The internal tone for a wave or sound name: {value, exact}, or null. */
function toneFor(text) {
  const want = String(text ?? '').replace(/^(rom|sample):/, '');
  if (!want.trim()) return null;
  const same = NAMES.findIndex((n) => norm(n) === norm(want));
  if (same >= 0) return { value: same, exact: true };
  const near = KINDS.find(([re]) => re.test(want)), i = near ? NAMES.indexOf(near[1]) : nearestName(want, NAMES);
  return i >= 0 ? { value: i, exact: false } : null;
}
/** The bytes of another U-20 / U-220, when `c` holds them. */
function exact(c, field, size, r, clean) {
  if (c.extra?.family !== U220_FAMILY || !c.extra[field]) return null;
  const raw = fromBase64(c.extra[field]);
  if (raw.length !== size) return null;
  r.mapped.push('Every setting, exactly');
  return { data: clean(raw), report: r };
}
const extra = (field, d, more) => ({ family: U220_FAMILY, [field]: toBase64(d), match: hashBytes(d), ...more });

// ------------------------------------------------------------------ values
// +-7 steps around the tone's own envelope, higher is faster
const attackOf = (v) => (v >= 0 ? 0 : -v / 7), releaseOf = (v) => (v <= 0 ? 0.3 - 0.1 * v : 0.3 * (1 - v / 7));
const attackTo = (a) => clamp(-7 * (a ?? 0), -7, 7), releaseTo = (x) => clamp((x ?? 0.3) >= 0.3 ? -10 * ((x ?? 0.3) - 0.3) : 7 * (1 - x / 0.3), -7, 7);
const semis = (p, i) => Number(p.options.find(([v]) => v === i)?.[1] ?? 0);
/** The list entry nearest to `v` semitones. */
const nearest = (p, v) => p.options.reduce((b, o) => (Math.abs(Number(o[1]) - v) < Math.abs(Number(b[1]) - v) ? o : b))[0];
const WAVES = ['triangle', 'sine', 'square', 'saw', 'saw down', 'trill 1', 'trill 2', 'random', 'random 2', 'random 3', 'random 4'];
const waveTo = (w) => { const i = WAVES.indexOf(w); return i >= 0 ? i : /down|ramp/.test(w) ? 4 : /saw/.test(w) ? 3 : /square|pulse/.test(w) ? 2 : /rand|s.?h|noise|chaos/.test(w) ? 7 : /sine/.test(w) ? 1 : 0; };
// pan 0-14 = 7> .. <7, 15 random; the pointer shows the side the sound is on: 7> left (see docs)
const panOf = (v) => (v > 14 ? 'random' : (v - 7) / 7), panTo = (v) => (num(v) ? clamp(7 + 7 * v, 0, 14) : v === 'random' ? 15 : 7);

// ------------------------------------------------------------------ timbres
export function timbreToCommon(d) {
  const g = (k) => readParam(d, T[k]), media = g('media');
  return {
    model: COMMON_MODEL, kind: 'patch', name: U.getName(d),
    voice: { mode: 'poly', bendUp: g('bendUp'), bendDown: -semis(T.bendDown, g('bendDown')) },
    osc: [{ on: true, wave: `rom:${nameOf(media, g('tone'))}`, coarse: g('coarse'), fine: g('fine'), level: 1 }], mix: { balance: 0 },
    pitch: { lfo1: g('depth') / 15, target: 'osc1+2' },
    amp: { level: g('level') / 127, pan: 'off', env: { attack: attackOf(g('envA')), decay: 0, sustain: 1, release: releaseOf(g('envR')) } },
    lfo: [{ wave: WAVES[g('wave')] ?? 'triangle', rate: g('rate') / 63, fade: g('delay') / 15 }],
    extra: extra('timbre', d.slice(0, U.TIMBRE)),
  };
}

export function timbreFromCommon(c, base, clean = (d) => d) {
  const r = emptyReport(), choices = [], own = exact(c, 'timbre', U.TIMBRE, r, clean);
  if (own) return own;
  let d = Uint8Array.from(base);
  if (c.name) { d = U.withName(d, cut(c.name)); r.mapped.push('Name'); }
  const set = (k, v, what) => { if (!num(v)) return; writeParam(d, T[k], v); if (what) r.mapped.push(what); };
  const osc = (c.osc || []).filter((o) => o && o.on !== false), isRom = (o) => /^(rom|sample):/.test(o?.wave || ''), lead = osc.find(isRom) || osc[0];
  // a ROM wave's own name says most, then the sound's name, then the plain waves
  const byWave = isRom(lead) ? toneFor(lead.wave) : null;
  const pick = byWave || toneFor(c.name) || { value: NAMES.indexOf(PLAIN[lead?.wave] ?? 'STRINGS 1'), exact: false };
  const wanted = byWave ? lead.wave.replace(/^(rom|sample):/, '') : c.name || lead?.wave || 'sound';
  set('media', 0); set('tone', pick.value);
  if (pick.exact) r.mapped.push(`Tone ${wanted}`);
  else {
    r.approximated.push(`${wanted} \u2192 ${NAMES[pick.value]} (it plays ROM tones only)`);
    choices.push(featureChoice('Tone', 'osc-wave', lead?.wave ?? `rom:${wanted}`, U.toneOptions(0, 0), pick.value, { param: 'tone' }));
  }
  if (lead) {
    const coarse = (num(lead.coarse) ? lead.coarse : 0) + 12 * (c.voice?.octave || 0);
    set('coarse', coarse, 'Tuning'); set('fine', lead.fine || 0);
    if (Math.abs(coarse) > 24) r.approximated.push(`Coarse ${coarse} \u2192 \u00b124`);
  }
  if (osc.length > 1) r.dropped.push('Further oscillators (a timbre plays one tone)');
  if (num(c.voice?.bendUp)) { set('bendUp', Math.min(12, c.voice.bendUp), 'Bend range'); set('bendDown', nearest(T.bendDown, -(c.voice.bendDown ?? c.voice.bendUp))); if (c.voice.bendUp > 12) r.approximated.push(`Bend up ${c.voice.bendUp} \u2192 12`); }
  set('depth', Math.min(15, Math.abs(c.pitch?.lfo1 ?? 0) * 15), c.pitch?.lfo1 ? 'Vibrato depth' : null);
  const lfo = c.lfo?.[0];
  if (lfo) { set('rate', clamp((lfo.rate ?? 0.4) * 63, 0, 63), 'LFO rate'); set('delay', clamp((lfo.fade ?? 0) * 15, 0, 15)); if (lfo.wave) { set('wave', waveTo(lfo.wave)); (WAVES.includes(lfo.wave) ? r.mapped : r.approximated).push(WAVES.includes(lfo.wave) ? 'LFO wave' : `LFO ${lfo.wave} \u2192 ${WAVES[waveTo(lfo.wave)]}`); } }
  if (num(c.amp?.level)) set('level', c.amp.level * 127, 'Level');
  const e = c.amp?.env;
  if (e) { set('envA', attackTo(e.attack)); set('envR', releaseTo(e.release)); r.approximated.push('Amplifier envelope \u2192 faster or slower than the tone\'s own'); }
  if (c.filter) r.dropped.push('Filter (it has none)');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  if (c.pitch?.lfo2 || c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('Further LFO depths');
  if (c.mix?.ring || c.mix?.crossMod || c.mix?.sync) r.dropped.push('Ring modulation, cross modulation, sync');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} (timbres are always polyphonic)`);
  if (c.voice?.portamento?.on) r.dropped.push('Portamento');
  if (c.tone?.bass || c.tone?.treble) r.dropped.push('Bass and treble');
  if (c.velocity || c.controller) r.dropped.push('Velocity and controller depths');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio');
  if (Object.values(c.effects || {}).some((x) => x && (x.level ?? 1) > 0)) r.dropped.push('Effects (chorus and reverb belong to the whole patch)');
  return { data: clean(d), report: tidy(r), choices };
}

// ------------------------------------------------------------------ rhythm sets
export function makeTranslator(L) {
  const { performance, rhythm } = L.objects, R = Object.fromEntries(rhythm.params.map((p) => [p.key, p])), P = Object.fromEntries(performance.params.map((p) => [p.key, p]));
  function rhythmToCommon(d) {
    const notes = U.RHYTHM_KEYS.filter((k) => readParam(d, R[`k${k}_level`]) > 0).map((k) => {
      const g = (f) => readParam(d, R[`k${k}_${f}`]), media = g('media'), n = g('tone'), drums = !media && n === U.DRUMS, mute = g('mute');
      return {
        note: k, wave: `rom:${nameOf(media, n)}`, source: g('source'), coarse: semis(R.k35_coarse, g('coarse')) + (drums ? 0 : g('source') - 60), fine: g('fine'), level: g('level') / 31, pan: panOf(g('pan')) === 'random' ? 0 : panOf(g('pan')),
        muteGroup: mute === 34 ? 0 : mute, sustain: !g('mode'), env: { attack: attackOf(g('envA')), decay: 0, sustain: 1, release: releaseOf(g('envR')) },
      };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: U.getName(d), notes, extra: extra('rhythm', d.slice(0, U.RHYTHM)) };
  }
  function rhythmFromCommon(c, base) {
    const r = emptyReport(), own = exact(c, 'rhythm', U.RHYTHM, r, rhythm.clean);
    if (own) return own;
    let d = Uint8Array.from(base);
    if (c.name) { d = U.withName(d, cut(c.name)); r.mapped.push('Name'); }
    for (const k of U.RHYTHM_KEYS) writeParam(d, R[`k${k}_level`], 0);
    let n = 0;
    for (const x of (c.notes || []).filter((y) => num(y?.note))) {
      if (!U.RHYTHM_KEYS.includes(x.note)) { r.dropped.push(`Key ${x.note} (a rhythm set has keys 35-98)`); continue; }
      const set = (f, v) => { if (num(v)) writeParam(d, R[`k${x.note}_${f}`], v); }, want = String(x.wave ?? '').replace(/^(rom|sample):/, ''), hit = NAMES.findIndex((y) => norm(y) === norm(want));
      const tone = hit >= 0 ? hit : U.DRUMS, drums = tone === U.DRUMS;
      set('media', 0); set('tone', tone); set('source', drums ? (num(x.source) ? x.source : x.note) : 60);
      if (hit < 0) r.approximated.push(want ? `${want} \u2192 DRUMS, the drum of the same key` : 'Drums \u2192 DRUMS, by key');
      if (num(x.coarse)) set('coarse', nearest(R.k35_coarse, x.coarse)); if (num(x.fine)) set('fine', clamp(x.fine, -50, 50));
      set('level', num(x.level) ? Math.max(1, Math.round(x.level * 31)) : 31); if (num(x.pan)) set('pan', panTo(x.pan));
      if (x.sustain !== undefined) set('mode', x.sustain ? 0 : 1);
      if (x.env) { set('envA', attackTo(x.env.attack)); set('envR', releaseTo(x.env.release)); }
      if (x.muteGroup) { const other = c.notes.find((y) => y !== x && y.muteGroup === x.muteGroup && U.RHYTHM_KEYS.includes(y.note)); if (U.RHYTHM_KEYS.includes(x.muteGroup) && !other) set('mute', x.muteGroup); else if (other) { set('mute', other.note); r.approximated.push('Mute groups \u2192 each key cuts one other'); } }
      if (x.filter) r.dropped.push('Filters of the drums');
      n++;
    }
    r.mapped.push(`${n} drum key(s): tuning, level, pan`);
    return { data: rhythm.clean(d), report: tidy(r) };
  }

  // ---------------------------------------------------------------- patches: six timbres by number, one rhythm set
  const TYPES = ['Chorus', 'Chorus 2', 'Feedback chorus', 'Flanger', 'Short delay'], REV = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Gate', 'Delay', 'Cross delay'];
  function patchToCommon(d) {
    const g = (k) => readParam(d, P[k]), rev = g('rvType');
    const part = (p) => ({ label: `Part ${p + 1}`, on: g(`p${p}_ch`) < 16 && g(`p${p}_level`) > 0, channel: g(`p${p}_ch`) & 15, name: `Timbre ${L.placeLabel.patch(0, g(`p${p}_timbre`))}`, program: { bank: 0, number: g(`p${p}_timbre`) }, level: g(`p${p}_level`) / 127, pan: panOf(g(`p${p}_pan`)) === 'random' ? 0 : panOf(g(`p${p}_pan`)), transpose: 0, fine: 0, low: g(`p${p}_lo`), high: g(`p${p}_hi`) });
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: U.getName(d),
      parts: [...U.PARTS.map(part), { label: 'Rhythm', rhythm: true, on: g('r_ch') < 16 && g('r_level') > 0, channel: g('r_ch') & 15, name: `Rhythm set ${g('r_set') + 1}`, program: { bank: 0, number: g('r_set') }, level: g('r_level') / 127, pan: 0, transpose: 0, fine: 0, low: 0, high: 127 }],
      effects: {
        ...(g('chLevel') ? { chorus: { type: TYPES[g('chType')], level: g('chLevel') / 31, rate: g('chRate') / 31, depth: g('chDepth') / 31, feedback: g('chFeedback') / 31 } } : {}),
        ...(g('rvLevel') ? { [rev > 5 ? 'delay' : 'reverb']: { type: REV[rev], level: g('rvLevel') / 31, time: g('rvTime') / 31, ...(rev > 5 ? { feedback: g('rvFeedback') / 31 } : {}) } } : {}),
      },
      extra: extra('patch', d.slice(0, U.PATCH), { unit: L.kind }),
    };
  }
  /** The other unit's patch: all alike but the outputs and the velocity range or threshold (performance.clean moves them). */
  function across(raw, r) {
    for (const p of U.PARTS) {
      const at = U.partAt(p), lo = raw[at + 6] & 127, hi = raw[at + 7] & 127;
      if (L.kind === 'u220' && lo > 1 && hi < 127) r.approximated.push(`Part ${p + 1} velocity ${lo}-${hi} \u2192 above ${lo}`);
      if (L.kind === 'u20' && raw[at + 1] >> 5 === 4) r.approximated.push(`Part ${p + 1} output Dir2 \u2192 Dir`);
    }
    r.mapped.push('Every other setting, exactly');
    return { data: performance.clean(raw), report: tidy(r) };
  }
  function patchFromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === U220_FAMILY && c.extra.patch) {
      const raw = fromBase64(c.extra.patch);
      if (raw.length === U.PATCH && (c.extra.unit ?? 'u220') !== L.kind) return across(raw, r);
      const own = exact(c, 'patch', U.PATCH, r, performance.clean);
      if (own) return own;
    }
    let d = Uint8Array.from(base);
    const set = (k, v) => { if (num(v)) writeParam(d, P[k], P[k].options ? v : clamp(v, P[k].min, P[k].max)); };
    if (c.name) { d = U.withName(d, cut(c.name)); r.mapped.push('Name'); }
    const parts = (c.parts || []).filter(Boolean), drum = parts.find((p) => p.rhythm), rest = parts.filter((p) => p !== drum);
    rest.forEach((p, k) => {
      if (k > 5) { r.dropped.push(`Part ${k + 1} (six parts and a rhythm part at most)`); return; }
      set(`p${k}_ch`, p.on === false ? 16 : num(p.channel) ? p.channel & 15 : undefined); if (num(p.level)) set(`p${k}_level`, p.level * 127); set(`p${k}_pan`, panTo(p.pan)); set(`p${k}_lo`, p.low ?? 0); set(`p${k}_hi`, p.high ?? 127);
      if (p.transpose || p.fine) r.dropped.push(`Part ${k + 1} transpose (it belongs to the timbre)`);
      r.mapped.push(`Part ${k + 1}: channel, level, pan, key range`);
      r.approximated.push(`Part ${k + 1} ${p.name ?? ''}: choose its timbre`.replace(' :', ':'));
    });
    if (parts.length) { for (let k = rest.length; k < 6; k++) set(`p${k}_ch`, 16); if (drum) { set('r_ch', drum.on === false ? 16 : num(drum.channel) ? drum.channel & 15 : 9); if (num(drum.level)) set('r_level', drum.level * 127); r.mapped.push('Rhythm part: channel, level'); } else set('r_ch', 16); }
    const fx = c.effects ?? {}, chorus = fx.chorus ?? (['chorus', 'flanger', 'phaser'].includes(effectKind(fx.modulation?.type)) ? fx.modulation : null), rev = fx.reverb?.level > 0 ? fx.reverb : fx.delay?.level > 0 ? fx.delay : null;
    if (c.effects) { set('chLevel', chorus ? (chorus.level ?? 0.5) * 31 : 0); set('rvLevel', rev ? (rev.level ?? 0.5) * 31 : 0); }
    if (chorus) {
      const t = TYPES.findIndex((x) => norm(x) === norm(chorus.type)), kind = effectKind(chorus.type); set('chType', t >= 0 ? t : kind === 'flanger' ? 3 : 0);
      if (num(chorus.rate)) set('chRate', chorus.rate * 31); if (num(chorus.depth)) set('chDepth', chorus.depth * 31); if (num(chorus.feedback)) set('chFeedback', chorus.feedback * 31);
      (t >= 0 ? r.mapped : r.approximated).push(t >= 0 ? 'Chorus' : `${chorus.type ?? 'Chorus'} \u2192 ${TYPES[kind === 'flanger' ? 3 : 0]}`);
    }
    if (rev) {
      const t = REV.findIndex((x) => norm(x) === norm(rev.type)), text = String(rev.type ?? ''), to = t >= 0 ? t : rev === fx.delay ? (/pan|cross|ping/i.test(text) ? 7 : 6) : /room|plate|booth/i.test(text) ? 1 : /gate/i.test(text) ? 5 : 3;
      set('rvType', to); if (num(rev.time)) set('rvTime', rev.time * 31); if (num(rev.feedback)) set('rvFeedback', rev.feedback * 31);
      (t >= 0 ? r.mapped : r.approximated).push(t >= 0 ? 'Reverb' : `${text || 'Reverb'} \u2192 ${REV[to]}`);
      if (rev === fx.reverb && fx.delay?.level > 0) r.dropped.push('Delay (one block is reverb or delay)');
    }
    for (const x of Object.keys(fx)) if (fx[x] && fx[x] !== chorus && fx[x] !== rev && x !== 'delay') r.dropped.push(`Effect: ${x}`);
    if (num(c.tempo)) r.dropped.push('Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    return { data: performance.clean(d), report: tidy(r) };
  }
  return { timbreToCommon, timbreFromCommon: (c, base) => timbreFromCommon(c, base, L.objects.patch.clean), rhythmToCommon, rhythmFromCommon, patchToCommon, patchFromCommon };
}
