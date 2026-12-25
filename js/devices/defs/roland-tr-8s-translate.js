// Roland TR-8S / TR-6S: Head Library translators (intdocs/HEAD_LIBRARY.md). A kit as rhythm notes (the instruments at
// their MIDI notes: level, pan, reverb / delay sends, the mute group, the tone's name); between units of one model every
// byte is kept, between a TR-8S and a TR-6S the kit's effects and settings and each instrument both have (by name),
// byte for byte: the two units share the kit's layout and the preset tones. A pattern's settings and steps and the panel
// state are the unit's own memory, not sounds: they travel whole between units of one model and are dropped for any
// other device.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { KIT, structAt, getField, setField, toneLabel, USER_FIRST } from './roland-tr-8s-mem.js';
import { STRUCTS } from './roland-tr-8s-map.js';
import { instTone } from './roland-tr-8s-params.js';
import { SLOTS, TR8S, TR_MODELS, slotName } from './roland-tr-models.js';

const FAMILY = TR8S.id;

/** Copy a kit between the two models: what both have, by instrument name. Returns the instruments left out. */
function kitAcross(src, from, d, to) {
  const copy = (name, i = 0) => { const s = structAt(KIT, name, i); return s && src.subarray(s.offset, s.offset + STRUCTS[name].size); };
  for (const st of ['kitRev', 'kitDly', 'kitMfxCommon', 'kitMfxShare', 'kitExtIn', 'kitLfo']) d.set(copy(st), structAt(KIT, st).offset);
  const field = (st, name) => { const f = STRUCTS[st].fields.find(([n]) => n === name); return [structAt(KIT, st).offset + f[1], f[2]]; };
  const get = (st, name) => getField(src, ...field(st, name));
  const put = (st, name, v) => setField(d, ...field(st, name), v);
  d.set(src.subarray(0, 16), 0); // the name
  put('kitCmn', 'KIT LEVEL', get('kitCmn', 'KIT LEVEL'));
  put('kitCtrl', 'Select', get('kitCtrl', 'Select'));
  const there = (i) => to.instruments.indexOf(from.instruments[i]);
  // a list OFF, instrument 1 ...: the same instrument there, else OFF
  const listed = (v) => (v > 0 && v <= from.instruments.length ? there(v - 1) + 1 : 0);
  const bits = (v) => from.instruments.reduce((m, _, i) => (v & (1 << i) && there(i) >= 0 ? m | (1 << there(i)) : m), 0);
  put('kitCmn', 'KIT GROUP(M)', listed(get('kitCmn', 'KIT GROUP(M)')));
  put('kitCmn', 'KIT GROUP(S)', bits(get('kitCmn', 'KIT GROUP(S)')));
  const chain = structAt(KIT, 'kitExtIn').offset + STRUCTS.kitExtIn.fields.find(([n]) => n === 'SideChainSrc')[1];
  d[chain] = src[chain] < from.instruments.length ? Math.max(0, there(src[chain])) : to.trigger && from.trigger ? src[chain] : 0;
  const ref = (i) => `KIT REF${i + 1 < 10 ? ' ' : ''}${i + 1}`;
  const left = [];
  from.instruments.forEach((x, i) => {
    const k = there(i);
    if (k < 0) { left.push(x); return; }
    for (const st of ['instCommon', 'instShare', 'instFxCommon', 'instFxShare']) d.set(copy(st, i), structAt(KIT, st, k).offset);
    for (const n of ['INST GROUP', 'SLIDER COLOR']) { const v = get('kitCmn', `${n}(${slotName(i)})`); put('kitCmn', `${n}(${slotName(k)})`, n === 'INST GROUP' ? bits(v) : v); }
    put('kitCtrl', `User${100 + k}`, get('kitCtrl', `User${100 + i}`));
    put('kitRef', ref(k), listed(get('kitRef', ref(i))));
  });
  return left;
}

export function makeTranslators(model = TR8S) {
  const INSTRUMENTS = model.instruments;
  const N = model.name;

  /** Translators of the kit object over its parameters (roland-tr-8s-params.js kitParams). notes(): the instruments' notes. */
  function kitTranslators(params, notes = () => model.notes) {
    const by = new Map(params.map((p) => [p.key, p]));
    const P = (i, name) => by.get(`inst[${i}].${name}`);
    const muteP = (i) => by.get(`kitRef.KIT REF${i + 1 < 10 ? ' ' : ''}${i + 1}`);

    function toCommon(d) {
      const nn = notes();
      const out = INSTRUMENTS.map((x, i) => {
        const g = (name) => readParam(d, P(i, name));
        const t = instTone(d, i);
        return {
          note: nn[i], label: x, sound: toneLabel(t, model.tones.user),
          level: g('INST LEVEL') / 255, pan: (g('INST PAN') - 128) / 127,
          fine: g('INST TUNE'), // -128..+127: the unit's own tune steps (not cents)
          sends: { reverb: g('INST REVERB SEND') / 255, delay: g('INST DELAY SEND') / 255 },
          muteGroup: readParam(d, muteP(i)),
        };
      });
      return { model: COMMON_MODEL, kind: 'rhythm', notes: out, extra: { family: model.id, model: model.id, kit: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
    }

    function fromCommon(c, base) {
      const d = Uint8Array.from(base);
      const r = emptyReport();
      const from = TR_MODELS.find((m) => m.id === c?.extra?.family);
      if (from && c.extra.kit) {
        const src = fromBase64(c.extra.kit);
        if (src.length === d.length) {
          if (from === model) { r.mapped.push(`the whole kit (${N})`); return { data: src, report: r }; }
          const left = kitAcross(src, from, d, model);
          r.mapped.push(`the kit's effects and settings, and ${INSTRUMENTS.filter((x) => from.instruments.includes(x)).join(', ')} byte for byte (${from.name})`);
          if (left.length) r.dropped.push(`${left.join(', ')} (the ${N} does not have them)`);
          const kept = INSTRUMENTS.filter((x) => !from.instruments.includes(x));
          if (kept.length) r.approximated.push(`${kept.join(', ')} left as they were (the ${from.name} does not have them)`);
          if (from.instruments.some((x, i) => INSTRUMENTS.includes(x) && instTone(src, i) >= USER_FIRST)) r.approximated.push('User samples: the same slot numbers, which can hold other samples on this unit');
          return { data: d, report: tidy(r) };
        }
      }
      const nn = notes();
      let count = 0;
      for (const x of (c?.notes || []).filter((n) => n && typeof n.note === 'number')) {
        const i = nn.indexOf(x.note);
        if (i < 0 || i >= INSTRUMENTS.length) { r.dropped.push(`note ${x.note} (the ${N} has instruments on ${nn.slice(0, INSTRUMENTS.length).join(', ')})`); continue; }
        const set = (name, v) => { if (typeof v === 'number' && !Number.isNaN(v)) writeParam(d, P(i, name), Math.round(v)); };
        if (typeof x.level === 'number') set('INST LEVEL', clamp(x.level * 255, 0, 255));
        if (typeof x.pan === 'number') set('INST PAN', clamp(128 + x.pan * 127, 0, 255));
        if (typeof x.sends?.reverb === 'number') set('INST REVERB SEND', clamp(x.sends.reverb * 255, 0, 255));
        if (typeof x.sends?.delay === 'number') set('INST DELAY SEND', clamp(x.sends.delay * 255, 0, 255));
        else if (typeof x.sends?.chorus === 'number') r.dropped.push(`${INSTRUMENTS[i]} chorus send (the ${N} has reverb and delay)`);
        count++;
      }
      if (count) r.mapped.push(`${count} instruments: level, pan, reverb and delay sends`);
      r.approximated.push(`Tones left as they were (another model's drum sounds do not map to the ${N}'s tones)`);
      return { data: d, report: tidy(r) };
    }
    return { toCommon, fromCommon };
  }

  /** Whole-memory translators for the unit's own tables (a pattern, the panel state): the same model only. */
  function sameFamily(key, label, init) {
    return {
      toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: label, extra: { family: `${model.id}-${key}`, model: model.id, memory: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } }),
      fromCommon: (c, base) => {
        const r = emptyReport();
        const size = init().length;
        if (c?.extra?.family === `${model.id}-${key}` && c.extra.memory) {
          const d = fromBase64(c.extra.memory);
          if (d.length === size) { r.mapped.push(`the whole ${label.toLowerCase()} (${N})`); return { data: d, report: r }; }
        }
        r.dropped.push(`${label.toLowerCase()} of another device (it does not translate)`);
        return { data: Uint8Array.from(base?.length === size ? base : init()), report: tidy(r) };
      },
    };
  }
  return { kitTranslators, sameFamily };
}

export const { kitTranslators, sameFamily } = makeTranslators(TR8S);
export { FAMILY, SLOTS };
