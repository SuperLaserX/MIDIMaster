// Roland TR-8S: Head Library translators (intdocs/HEAD_LIBRARY.md). A kit as rhythm notes (the 11 instruments at their
// MIDI notes: level, pan, reverb / delay sends, the mute group, the tone's name); between TR-8S kits every byte is
// kept. A pattern's settings and steps and the panel state are the TR-8S's own memory, not sounds: they travel whole
// between TR-8S units and are dropped for any other device.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { INSTRUMENTS, toneLabel, tones } from './roland-tr-8s-mem.js';
import { instTone } from './roland-tr-8s-params.js';
import { DEFAULT_NOTES } from './roland-tr-8s-pattern.js';

const FAMILY = 'roland-tr-8s';
const MODEL_ID = 'roland-tr-8s';

/** Translators of the kit object over its parameters (roland-tr-8s-params.js kitParams). notes(): the instruments' notes. */
export function kitTranslators(params, notes = () => DEFAULT_NOTES) {
  const by = new Map(params.map((p) => [p.key, p]));
  const P = (i, name) => by.get(`inst[${i}].${name}`);
  const muteP = (i) => by.get(`kitRef.KIT REF${i + 1 < 10 ? ' ' : ''}${i + 1}`);

  function toCommon(d) {
    const nn = notes();
    const out = INSTRUMENTS.map((x, i) => {
      const g = (name) => readParam(d, P(i, name));
      const t = instTone(d, i);
      return {
        note: nn[i], label: x, sound: toneLabel(t, tones.user),
        level: g('INST LEVEL') / 255, pan: (g('INST PAN') - 128) / 127,
        fine: g('INST TUNE'), // -128..+127: the TR-8S's own tune steps (not cents)
        sends: { reverb: g('INST REVERB SEND') / 255, delay: g('INST DELAY SEND') / 255 },
        muteGroup: readParam(d, muteP(i)),
      };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', notes: out, extra: { family: FAMILY, model: MODEL_ID, kit: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.kit) {
      const src = fromBase64(c.extra.kit);
      if (src.length === d.length) { r.mapped.push('the whole kit (TR-8S)'); return { data: src, report: r }; }
    }
    const nn = notes();
    let count = 0;
    for (const x of (c?.notes || []).filter((n) => n && typeof n.note === 'number')) {
      const i = nn.indexOf(x.note);
      if (i < 0 || i > 10) { r.dropped.push(`note ${x.note} (the TR-8S has instruments on ${nn.slice(0, 11).join(', ')})`); continue; }
      const set = (name, v) => { if (typeof v === 'number' && !Number.isNaN(v)) writeParam(d, P(i, name), Math.round(v)); };
      if (typeof x.level === 'number') set('INST LEVEL', clamp(x.level * 255, 0, 255));
      if (typeof x.pan === 'number') set('INST PAN', clamp(128 + x.pan * 127, 0, 255));
      if (typeof x.sends?.reverb === 'number') set('INST REVERB SEND', clamp(x.sends.reverb * 255, 0, 255));
      if (typeof x.sends?.delay === 'number') set('INST DELAY SEND', clamp(x.sends.delay * 255, 0, 255));
      else if (typeof x.sends?.chorus === 'number') r.dropped.push(`${INSTRUMENTS[i]} chorus send (the TR-8S has reverb and delay)`);
      count++;
    }
    if (count) r.mapped.push(`${count} instruments: level, pan, reverb and delay sends`);
    r.approximated.push('Tones left as they were (another model\'s drum sounds do not map to the TR-8S\'s tones)');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

/** Whole-memory translators for the TR-8S's own tables (a pattern, the panel state): same family only. */
export function sameFamily(key, label, init) {
  return {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: label, extra: { family: `${FAMILY}-${key}`, model: MODEL_ID, memory: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } }),
    fromCommon: (c, base) => {
      const r = emptyReport();
      const size = init().length;
      if (c?.extra?.family === `${FAMILY}-${key}` && c.extra.memory) {
        const d = fromBase64(c.extra.memory);
        if (d.length === size) { r.mapped.push(`the whole ${label.toLowerCase()} (TR-8S)`); return { data: d, report: r }; }
      }
      r.dropped.push(`${label.toLowerCase()} of another device (it does not translate)`);
      return { data: Uint8Array.from(base?.length === size ? base : init()), report: tidy(r) };
    },
  };
}

export { FAMILY };
