// Roland CM-32P patches and parts <-> the shared synth model (core/mainlib/common.js).
//
// A patch plays one ROM tone; its envelope and velocity settings are offsets to the tone's own. So a patch from another instrument
// becomes the tone with the nearest name (an open choice), and what a ROM tone cannot follow (filter, wave mixes) is reported.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, nearestName, featureChoice } from './translate-helpers.js';

export const CM32P_FAMILY = 'roland-cm32p';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// words of other makers' names -> a tone
const KINDS = [
  [/e(l|lec|lectric)?\.? ?p(iano|no|f)|rhodes|\bep\b|wurl|tine/i, 'E.PIANO 1'], [/piano|\bpf\b|grand|honky/i, 'A.PIANO 1'], [/organ|\borg\b/i, 'E.ORGAN 2'], [/slap|thumb/i, 'SLAP 3'], [/fretless/i, 'FRETLESS 1'],
  [/ac.*bass|upright|contrabass/i, 'AC.BASS'], [/pick.*bass/i, 'PICKED 1'], [/bass(?!oon)/i, 'FINGERED 1'], [/nylon|steel|ac.*g(ui)?t|acoustic|\bgut\b/i, 'A.GUITAR 1'], [/guitar|\bgtr\b|dist|clean|mute/i, 'E.GUITAR 1'],
  [/choir|voice|vox|ooh|aah/i, 'CHOIR 1'], [/string|violin|cello|viola|orch(?!.*hit)/i, 'STRINGS 1'], [/\bhit\b/i, 'ORCH HIT'], [/sax/i, 'SAX 1'], [/soft.*tr?p|flugel/i, 'SOFT TP 1'], [/trumpet|trombone|\bt(p|rb)\b/i, 'TP / TRB 1'], [/brass|horn/i, 'BRASS 1'],
];

export function cm32pTranslator({ TONES, CARDS, PART, PARTS, SYS, REVERB, patchParams, cleanPatch, cleanSetup, toneLabel }) {
  const names = TONES.map(([n]) => n);
  const P = Object.fromEntries(patchParams.map((p) => [p.key, p]));
  const toneParam = P.t0;
  const nameOf = (media, n) => (media ? `Card tone ${n + 1}` : names[n] ?? `Tone ${n + 1}`);
  /** The tone for a wave or sound name: {value, exact}, or null. */
  function toneFor(text) {
    const want = String(text ?? '').replace(/^(rom|sample):/, '');
    if (!want.trim()) return null;
    const card = /^card tone (\d+)$/i.exec(want);
    if (card) return { value: 128 + clamp(Number(card[1]) - 1, 0, 127), exact: true };
    const same = names.findIndex((n) => norm(n) === norm(want));
    if (same >= 0) return { value: same, exact: true };
    const near = KINDS.find(([re]) => re.test(want));
    if (near) return { value: names.indexOf(near[1]), exact: false };
    const i = nearestName(want, names);
    return i >= 0 ? { value: i, exact: false } : null;
  }

  // ------------------------------------------------------------ patch
  function patchToCommon(d) {
    const g = (k) => readParam(d, P[k]);
    const detune = !d[0] && TONES[d[1]]?.[1] === 2;
    const osc = { on: true, wave: `rom:${nameOf(d[0], d[1])}`, coarse: g('t2') - 12, fine: g('t3') - 50, level: 1 };
    return {
      model: COMMON_MODEL, kind: 'patch', name: d[0] ? '' : names[d[1]] ?? '',
      voice: { mode: 'poly', bendUp: g('t4'), bendDown: g('t4') },
      osc: detune ? [osc, { ...osc, fine: osc.fine + g('t18') }] : [osc], mix: { balance: 0 },
      pitch: { lfo1: g('t15') / 15, target: 'osc1+2' },
      amp: { level: 1, pan: 'off', env: { attack: Math.max(0, (64 - g('t10')) / 64), decay: 0, sustain: 1, release: g('t11') <= 64 ? 0.3 + 0.7 * ((64 - g('t11')) / 64) : 0.3 * ((127 - g('t11')) / 63) } },
      lfo: [{ wave: 'triangle', rate: g('t12') / 127, fade: g('t13') / 15 }],
      extra: { family: CM32P_FAMILY, patch: toBase64(d.subarray(0, 19)), match: hashBytes(d.subarray(0, 19)) },
    };
  }

  function patchFromCommon(c, base) {
    const r = emptyReport(), choices = [];
    if (c.extra?.family === CM32P_FAMILY && c.extra.patch) {
      const raw = fromBase64(c.extra.patch);
      if (raw.length === 19) { r.mapped.push('Every setting, exactly'); return { data: cleanPatch(raw), report: r }; }
    }
    const d = cleanPatch(Uint8Array.from(base));
    const set = (k, v, what) => { if (!num(v)) return; writeParam(d, P[k], clamp(v, P[k].min, P[k].max)); if (what) r.mapped.push(what); };
    const osc = (c.osc || []).filter((o) => o && o.on !== false);
    const lead = osc.find((o) => /^(rom|sample):/.test(o.wave || '')) || osc[0];
    // a ROM wave's own name says most, then the patch's name, then the plain waves
    const byWave = lead && /^(rom|sample):/.test(lead.wave || '') ? toneFor(lead.wave) : null;
    const pick = byWave?.exact ? byWave : byWave || toneFor(c.name) || { value: names.indexOf(lead?.wave === 'square' ? 'E.ORGAN 2' : 'STRINGS 1'), exact: false };
    writeParam(d, toneParam, pick.value);
    const wanted = byWave ? lead.wave.replace(/^(rom|sample):/, '') : c.name || lead?.wave || 'sound';
    if (pick.exact) r.mapped.push(`Tone ${wanted}`);
    else {
      r.approximated.push(`${wanted} → ${toneLabel(0, pick.value)} (the CM-32P plays ROM tones only)`);
      choices.push(featureChoice('Tone', 'osc-wave', lead?.wave ?? `rom:${wanted}`, toneParam.options.slice(0, TONES.length), pick.value, { param: toneParam.key }));
    }
    if (lead) {
      const coarse = (num(lead.coarse) ? lead.coarse : 0) + 12 * (c.voice?.octave || 0);
      set('t2', 12 + coarse, 'Tuning');
      if (Math.abs(coarse) > 12) r.approximated.push(`Coarse ${coarse} → ±12`);
      set('t3', 50 + (lead.fine || 0));
    }
    if (osc.length > 1) r.dropped.push('Further oscillators (a tone is one sound)');
    if (num(c.voice?.bendUp)) { set('t4', c.voice.bendUp, 'Bender range'); if (num(c.voice.bendDown) && c.voice.bendDown !== c.voice.bendUp) r.approximated.push('Bend down → as far as up'); }
    if (c.pitch?.lfo1) set('t15', Math.abs(c.pitch.lfo1) * 15, 'Vibrato depth'); else set('t15', 0);
    if (c.lfo?.[0]) { set('t12', (c.lfo[0].rate ?? 0.4) * 127, 'LFO rate'); set('t13', (c.lfo[0].fade ?? 0) * 15); if (c.lfo[0].wave && c.lfo[0].wave !== 'triangle') r.approximated.push(`LFO ${c.lfo[0].wave} → the one LFO wave`); }
    const e = c.amp?.env;
    if (e) {
      set('t10', 64 - 64 * (e.attack ?? 0)); const rel = e.release ?? 0.3;
      set('t11', rel >= 0.3 ? 64 - (64 * (rel - 0.3)) / 0.7 : 127 - (63 * rel) / 0.3);
      r.approximated.push('Amplifier envelope → faster or slower than the tone\'s own');
    }
    if (c.filter) r.dropped.push('Filter (the CM-32P has none)');
    if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
    if (c.pitch?.lfo2 || c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('Further LFO depths');
    if (c.mix?.ring || c.mix?.crossMod || c.mix?.sync) r.dropped.push('Ring modulation, cross modulation, sync');
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} (patches are always polyphonic)`);
    if (c.voice?.portamento?.on) r.dropped.push('Portamento');
    if (c.tone?.bass || c.tone?.treble) r.dropped.push('Bass and treble');
    if (c.velocity || c.controller) r.dropped.push('Velocity and controller depths');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    if (Object.values(c.effects || {}).some((x) => x && (x.level ?? 1) > 0)) r.dropped.push('Effects (reverb belongs to the unit, not to the patch)');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------ the six parts
  function setupToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
      parts: PARTS.map((p) => {
        const at = p * PART, ch = d[SYS + 10 + p];
        return { label: `Part ${p + 1}`, on: ch < 16, channel: ch < 16 ? ch : null, name: nameOf(d[at], d[at + 1]), program: { bank: d[at], number: d[at + 1] }, level: d[at + 20] / 100, pan: Math.max(-1, Math.min(1, (64 - d[at + 19]) / 63)), transpose: d[at + 2] - 12, fine: d[at + 3] - 50, low: d[at + 5], high: d[at + 6] };
      }),
      effects: { [d[SYS + 1] === 3 ? 'delay' : 'reverb']: { type: REVERB[d[SYS + 1]], level: d[SYS + 3] / 7, time: d[SYS + 2] / 7 } },
      extra: { family: CM32P_FAMILY, setup: toBase64(d), match: hashBytes(d) },
    };
  }

  function setupFromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === CM32P_FAMILY && c.extra.setup) {
      const raw = fromBase64(c.extra.setup);
      if (raw.length === base.length) { r.mapped.push('Every setting, exactly'); return { data: cleanSetup(raw), report: r }; }
    }
    const d = cleanSetup(Uint8Array.from(base));
    const parts = (c.parts || []).filter(Boolean);
    let k = 0, open = 0;
    parts.forEach((p, i) => {
      if (p.rhythm) { r.dropped.push(`Part ${i + 1} (rhythm: the CM-32P has no drum part)`); return; }
      if (k > 5) { r.dropped.push(`Part ${i + 1} (six parts at most)`); return; }
      const at = k * PART, tone = toneFor(p.name);
      if (tone) { d[at] = tone.value >> 7; d[at + 1] = tone.value & 127; (tone.exact ? r.mapped : r.approximated).push(`Part ${k + 1} ${p.name}${tone.exact ? '' : ` → ${toneLabel(d[at], d[at + 1])}`}`); } else open++;
      d[SYS + 10 + k] = p.on === false || !num(p.channel) ? 16 : p.channel & 15;
      if (num(p.level)) d[at + 20] = clamp(p.level * 100, 0, 100);
      if (num(p.pan)) d[at + 19] = clamp(64 - p.pan * 63, 0, 127);
      if (num(p.transpose)) { d[at + 2] = clamp(12 + p.transpose, 0, 24); if (Math.abs(p.transpose) > 12) r.approximated.push(`Part ${k + 1} transpose ${p.transpose} → ±12`); }
      if (num(p.fine)) d[at + 3] = clamp(50 + p.fine, 0, 100);
      d[at + 5] = clamp(p.low ?? 0, 0, 127); d[at + 6] = clamp(p.high ?? 127, 0, 127);
      r.mapped.push(`Part ${k + 1}: channel, level, pan, tuning`);
      k++;
    });
    if (parts.length) for (; k < 6; k++) d[SYS + 10 + k] = 16;
    if (open) r.approximated.push(`${open} part ${open === 1 ? 'tone' : 'tones'} left as they were (no such tone)`);
    const fx = c.effects ?? {}, rev = fx.reverb ?? fx.delay;
    if (rev) {
      const n = String(rev.type ?? '');
      d[SYS + 1] = !fx.reverb ? 3 : /hall/i.test(n) ? 1 : /plate/i.test(n) ? 2 : 0;
      if (num(rev.level)) d[SYS + 3] = clamp(rev.level * 7, 0, 7);
      if (num(rev.time)) d[SYS + 2] = clamp(rev.time * 7, 0, 7);
      const said = n || (fx.reverb ? 'Reverb' : 'Delay'), now = REVERB[d[SYS + 1]];
      if (said === now) r.mapped.push(`Reverb ${now}`); else r.approximated.push(`${said} → ${now}`);
      if (fx.reverb && fx.delay) r.dropped.push('Delay');
    }
    for (const x of Object.keys(fx)) if (fx[x] && !['reverb', 'delay'].includes(x)) r.dropped.push(`Effect: ${x}`);
    if (num(c.tempo)) r.dropped.push('Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    return { data: d, report: tidy(r) };
  }
  return { patchToCommon, patchFromCommon, setupToCommon, setupFromCommon };
}
