// Waldorf STVC sound <-> the shared synth model (core/mainlib/common.js), over the Streichfett's translator: the strings,
// the Solo section and the ensemble are the same instrument. What differs is put in here: the balance counts the other
// way round, the tone knob has two monophonic tones more, every effect has two knobs, and there are the vocoder and the
// five tweaks (kept exactly in `extra`; velocity to volume is carried over).

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { unit, fromUnit, emptyReport } from '../../core/mainlib/common.js';
import { toCommon as sfToCommon, fromCommon as sfFromCommon } from './waldorf-streichfett-translate.js';
import { tidy, hashBytes, byteApply } from './translate-helpers.js';

const FAMILY = 'waldorf-stvc';
const SF_SIZE = 24;
const USED = 48; // the name is not part of the sound
const PLUTO = 92; // the Streichfett's whole tone knob (0-127) ends here: the OS's own LEGACY sounds
const MONO = 104, FULL = 127, MONO_FROM = 97;
const toneFrom = (v) => Math.min(127, Math.round((v * 127) / PLUTO));
const toneTo = (v) => Math.round((v * PLUTO) / 127);
const VELOCITY_UP = 12, VOLUME = 8, SLOT = 27;

/** An STVC sound as the Streichfett's bytes, and those bytes put into an STVC sound. */
function asSF(d) {
  const o = new Uint8Array(SF_SIZE);
  o.set(d.slice(0, 13));
  o[6] = toneFrom(d[6]); o[13] = 127 - d[13]; o[14] = d[14]; o[15] = d[16]; o[16] = d[18]; o[17] = d[20];
  return o;
}
function putSF(d, s) {
  d.set(s.slice(0, 13));
  d[6] = toneTo(s[6]); d[13] = 127 - s[13]; d[14] = s[14]; d[16] = s[15]; d[18] = s[16]; d[20] = s[17];
}

export function toCommon(d) {
  const c = sfToCommon(asSF(d));
  const solo = c.osc.find((o) => /Bass|E-Piano|Clavi|Synth|Pluto/.test(o.wave));
  if (solo && d[6] >= MONO_FROM) { solo.wave = d[6] >= 120 ? 'rom:Synth Full' : 'rom:Synth Mono'; if (d[13] === 0) c.voice.mode = 'mono'; }
  if (solo) solo.coarse = d[6] < 16 ? -12 : 0;
  for (let k = 0; k < 5; k++) {
    const [source, amount, to] = d.slice(SLOT + 3 * k);
    if (source === VELOCITY_UP && to === VOLUME && amount) c.velocity = { on: true, depths: { level: unit(amount) } };
  }
  const name = String.fromCharCode(...d.slice(USED, USED + 16)).trimEnd();
  if (name) c.name = name;
  const own = d.slice(0, USED);
  c.extra = { family: FAMILY, program: toBase64(own), match: hashBytes(own) };
  return c;
}

export function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  if (c.name) for (let i = 0; i < 16; i++) { const v = c.name.charCodeAt(i); d[USED + i] = v >= 32 && v <= 0x7a ? v : 32; }
  if (c.extra?.family === FAMILY && c.extra.program) {
    const r = emptyReport();
    d.set(fromBase64(c.extra.program).subarray(0, USED));
    r.mapped.push('the whole sound (the same instrument)');
    return { data: d, report: r };
  }
  const mono = !!c.voice?.mode && c.voice.mode !== 'poly';
  const waves = (c.osc || []).filter((o) => o && o.on !== false).map((o) => String(o.wave).replace(/^rom:/, ''));
  // the Streichfett has no tone of these names: a synth tone there, set right below
  const own = waves.find((w) => w === 'Synth Mono' || w === 'Synth Full');
  const plain = own ? { ...c, osc: c.osc.map((o) => (/^rom:Synth (Mono|Full)$/.test(o?.wave) ? { ...o, wave: 'rom:Synth' } : o)) } : c;
  const { data: s, report: r, choices = [] } = sfFromCommon(plain, asSF(base));
  putSF(d, s);
  if (c.extra?.family === 'waldorf-streichfett') {
    // its own bytes: one knob drove depth and speed of an effect
    d[15] = s[14]; d[17] = s[15]; d[19] = s[16];
    return { data: d, report: r, choices };
  }
  const solo = d[13] < 127;
  if (own) d[6] = own === 'Synth Full' ? FULL : MONO;
  else if (mono && d[13] === 0) { d[6] = MONO; r.mapped = r.mapped.filter((x) => x !== 'Tone'); r.approximated.push('Tone → Mono (the monophonic one)'); }
  if (mono && solo && d[6] >= MONO_FROM) { r.approximated = r.approximated.filter((x) => !/→ polyphonic$/.test(x)); r.mapped.push('Mono'); }
  // the Streichfett's only effect values are amounts: a middle speed and size
  if (d[16]) d[17] = 32;
  if (d[18]) d[19] = 64;
  r.dropped = r.dropped.map((x) => (x === 'Filter (there is none)' ? 'Filter (only as a tweak: destination CUTOFF)' : x));
  const vel = c.velocity?.on !== false && (c.velocity?.depths?.level ?? c.velocity?.depths?.amp);
  if (vel > 0) {
    d.set([VELOCITY_UP, fromUnit(vel), VOLUME], SLOT);
    r.approximated.push('Velocity → volume as tweak 1');
  }
  r.dropped = r.dropped.filter((x) => !(vel > 0 && /^Velocity/.test(x))).map((x) => x.replace('Velocity (not on the Streichfett)', 'Velocity depths (use a tweak)'));
  // the tone's open choice on this knob's scale
  const open = choices.filter((x) => !(x.what === 'Tone' && d[6] >= MONO_FROM)).map((x) => (x.what !== 'Tone' ? x : {
    ...x, options: [...x.options.map(([v, l]) => [toneTo(v), l]), [MONO, 'Mono'], [FULL, 'Full']], suggested: d[6], apply: byteApply(6),
  }));
  return { data: d, report: tidy(r), choices: open };
}
