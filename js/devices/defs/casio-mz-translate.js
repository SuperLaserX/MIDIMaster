// Casio MZ-2000 pages <-> the shared model of the Head Library (core/mainlib/common.js). A part here is a set of changes of a built-in tone,
// so another instrument's sound gives few of them.

import { wrap } from './casio-ctk-translate.js';
import { effectKind } from './translate-helpers.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v), u = (v, max = 127) => Math.max(0, Math.min(1, v / max)), bip = (v, span = 64) => Math.max(-1, Math.min(1, v / span));
const FAMILY = 'casio-mz', T = 'Changes of the tone', L = 'Level and sends', K = 'Keys and pitch';

export const partTranslator = (im) => wrap('part', im, FAMILY, (_d, { get }) => ({
  kind: 'patch', voice: { mode: get(K, 'Mode') ? 'poly' : 'mono', transpose: get(K, 'Key shift') }, filter: { type: 'lpf', cutoff: u(get(T, 'Cutoff') + 64), resonance: u(get(T, 'Resonance') + 64) }, amp: { level: u(get(L, 'Level')) },
  lfo: [{ wave: 'sine', rate: u(get(T, 'Vibrato rate') + 64), fade: u(get(T, 'Vibrato delay') + 64) }], pitch: { lfo1: bip(get(T, 'Vibrato depth')), bend: Math.abs(get('Pitch bend', 'Pitch')) }, effects: { reverb: { type: 'hall', level: u(get(L, 'Reverb send')) }, chorus: { type: 'chorus', level: u(get(L, 'Chorus send')) } },
}), (_d, c, r, { set }) => {
  const did = (t) => r.mapped.push(t), near = (t) => r.approximated.push(t);
  if (c.osc?.length) r.dropped.push('Oscillators (choose a tone on the unit)');
  if (c.voice?.mode) { set(K, 'Mode', /mono|legato/.test(c.voice.mode) ? 0 : 1); did('Mono or poly'); }
  if (num(c.voice?.transpose)) { set(K, 'Key shift', c.voice.transpose); did('Transpose'); }
  if (num(c.filter?.cutoff)) { set(T, 'Cutoff', c.filter.cutoff * 127 - 64); near('Cutoff as a change of the tone\'s own'); }
  if (num(c.filter?.resonance)) { set(T, 'Resonance', c.filter.resonance * 127 - 64); near('Resonance as a change of the tone\'s own'); }
  if (c.filter?.env) r.dropped.push('Filter envelope');
  const e = c.amp?.env; if (e) { for (const [k, label] of [['attack', 'Attack time'], ['decay', 'Decay time'], ['release', 'Release time']]) if (num(e[k])) set(T, label, e[k] * 127 - 64); near('Attack, decay and release as changes of the tone\'s own'); r.dropped.push('Sustain'); }
  if (num(c.amp?.level)) { set(L, 'Level', c.amp.level * 127); did('Level'); }
  if (num(c.lfo?.[0]?.rate)) { set(T, 'Vibrato rate', c.lfo[0].rate * 127 - 64); near('LFO 1 as the vibrato'); }
  if (num(c.pitch?.lfo1)) { set(T, 'Vibrato depth', c.pitch.lfo1 * 63); did('Vibrato depth'); }
  if (num(c.effects?.reverb?.level)) { set(L, 'Reverb send', c.effects.reverb.level * 127); did('Reverb send'); }
  const ch = c.effects?.chorus ?? (effectKind(c.effects?.modulation?.type) === 'chorus' ? c.effects.modulation : null); if (num(ch?.level)) { set(L, 'Chorus send', ch.level * 127); did('Chorus send'); }
  if (!r.mapped.length && !r.approximated.length) near('A part without changes');
});

/** Parts 17 to 32 play what comes over MIDI: they take the parts of another instrument. */
export const mixerTranslator = (im, partTitle) => wrap('mixer', im, FAMILY, (_d, { get }) => ({
  kind: 'performance', keyMode: 'multi',
  parts: Array.from({ length: 32 }, (_, i) => { const s = `p${i}`, ch = get('Sound', 'Channel', s); return { on: ch < 16, channel: ch & 15, bank: get('Sound', 'Bank', s), program: get('Sound', 'Tone', s), name: partTitle(i), level: u(get('Mixer', 'Level', s)), pan: bip(get('Mixer', 'Pan', s), 63) }; }),
}), (_d, c, r, { set }) => {
  const parts = (c.parts ?? []).filter((p) => p && p.on !== false);
  parts.slice(0, 16).forEach((p, i) => { const s = `p${16 + i}`; set('Sound', 'Channel', num(p.channel) ? p.channel & 15 : i, s); if (num(p.level)) set('Mixer', 'Level', p.level * 127, s); if (num(p.pan)) set('Mixer', 'Pan', p.pan * 63, s); });
  if (parts.length) { r.mapped.push('Parts: channel, level, pan'); r.approximated.push('Tones left to choose (another instrument\'s numbers do not apply)'); } else r.approximated.push('The mixer stays as it is');
  if (parts.length > 16) r.dropped.push(`${parts.length - 16} more parts`);
});
