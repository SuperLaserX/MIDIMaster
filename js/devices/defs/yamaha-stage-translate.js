// Yamaha CP88 / CP73, CK and YC Live Set Sounds <-> the shared sound model (core/mainlib/common.js): the parts with their voices by name, volume,
// octave, split and sends, delay and reverb. Between two units of one kind the whole sound comes back.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp } from './translate-helpers.js';

const plain = (t) => String(t ?? '').replace(/^\w+:/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** The kind of a sound by its words: [words, kind]. */
const WORDS = [[/clav/i, 'clav'], [/harpsi/i, 'harpsi'], [/wur|\bwr\b|reeds/i, 'wurly'], [/rhod|\brd\b|tine|suitcase|\d\drd/i, 'rhodes'], [/cp-?\s?[78]0|el(ec\w*|\.)?\s*gr/i, 'cp'], [/dx|fm|e\.?\s?p(ia)?no|electric p|\bep\b/i, 'dx'], [/upright|honky/i, 'upright'], [/church|pipe org/i, 'pipe'], [/organ|drawbar|hammond/i, 'organ'],
  [/bass/i, 'bass'], [/piano|grand|pno/i, 'grand'], [/vib/i, 'vibes'], [/marimb/i, 'marimba'], [/glock|celest|music box/i, 'glock'], [/bell/i, 'bell'], [/guitar|\bgt/i, 'guitar'], [/choir|vox|voice/i, 'choir'], [/brass|trump|horn|trom/i, 'brass'], [/string|violin|cello|orch/i, 'strings'], [/pad|sweep/i, 'pad'], [/lead|saw|sync|square/i, 'lead']];
export const KINDS = { clav: 'keyboards', harpsi: 'keyboards', wurly: 'el-piano', rhodes: 'el-piano', cp: 'el-piano', dx: 'el-piano', upright: 'ac-piano', pipe: 'organ', organ: 'organ', bass: 'bass', grand: 'ac-piano', vibes: 'mallet', marimba: 'mallet', glock: 'bell', bell: 'bell', guitar: 'ac-guitar', choir: 'vox', brass: 'ac-brass', strings: 'strings', pad: 'soft-pad', lead: 'hard-lead' };
const wordOf = (t) => WORDS.find(([re]) => re.test(t))?.[1] ?? null;

/** homeOf(v): the part a voice wants, or a list of the only parts that can have it. delay may be left out.
 * U: { family, model, L, init, nameOf, setName, voices: [names], groupOf(v): the category of a voice, likes: kind -> voice name, voiceAt(d, i), putVoice(d, i, v), parts: 3, on(i), volume(i), octave: get / set, split: get(d) / set(d, wanted parts), delay: {on, type, names, level(d), ...}, reverb: {...} } */
export function stageTranslators(U) {
  const kindOfVoice = (v) => wordOf(U.voices[v] ?? '') ?? wordOf(U.groupOf(v) ?? '');
  const find = (t) => { const p = plain(t); return p ? U.voices.findIndex((v) => plain(v) === p) : -1; };
  return {
    category: (d) => { const i = [0, 1, 2].find((k) => d[U.on(k)]); const k = i === undefined ? null : kindOfVoice(U.voiceAt(d, i)); return k ? KINDS[k] : categoryFromName(U.nameOf(d))?.id ?? null; },
    toCommon(d) {
      const split = U.split(d), fx = {};
      if (U.delay && d[U.delay.on]) fx.delay = { type: `${U.delay.names[d[U.delay.type]].toLowerCase()} delay`, level: unit(U.delay.level(d)), time: unit(d[U.delay.time]) };
      if (d[U.reverb.on]) fx.reverb = { type: 'reverb', level: unit(U.reverb.level(d)) };
      return {
        model: COMMON_MODEL, kind: 'performance', name: U.nameOf(d), keyMode: split.point === null ? 'layer' : 'split', ...(split.point === null ? {} : { splitPoint: split.point }),
        parts: [0, 1, 2].map((i) => ({ on: !!d[U.on(i)], name: U.voices[U.voiceAt(d, i)], level: unit(d[U.volume(i)]), transpose: U.shift(d, i), low: split.ranges[i][0], high: split.ranges[i][1] })), fx,
        extra: { family: U.family, model: U.model, sound: toBase64(d) },
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), d = U.init(), x = c?.extra?.family === U.family && c.extra.sound ? fromBase64(c.extra.sound) : null, name = c?.name ?? (base?.length === d.length ? U.nameOf(base) : '');
      if (x?.length === d.length) { d.set(x); if (name) U.setName(d, name); r.mapped.push('the whole sound'); return { data: d, report: tidy(r) }; }
      if (name) U.setName(d, name);
      const from = (c?.parts || []).filter(Boolean), waves = (c?.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise'), list = from.length ? from : [{ name: String(waves[0]?.wave ?? '').replace(/^\w+:/, ''), level: c?.amp?.level }];
      if (from.length > 3) r.dropped.push('parts beyond three');
      if (!from.length && waves.length > 1) r.dropped.push('the other oscillators');
      for (const i of [0, 1, 2]) d[U.on(i)] = 0;
      const free = [0, 1, 2];
      list.slice(0, 3).forEach((p) => {
        const exact = find(p.name), kind = wordOf(p.name ?? '') ?? wordOf(name), v = exact >= 0 ? exact : U.voices.indexOf(U.likes[kind] ?? U.likes.grand), home = U.homeOf?.(v), i = Array.isArray(home) ? home.find((k) => free.includes(k)) : free.includes(home) ? home : free[0];
        if (i === undefined) { r.dropped.push(`the part ${p.name || U.voices[v]}`); return; }
        free.splice(free.indexOf(i), 1); U.putVoice(d, i, v); d[U.on(i)] = p.on === false ? 0 : 1; if (typeof p.level === 'number') d[U.volume(i)] = fromUnit(p.level); if (typeof p.transpose === 'number') U.setShift(d, i, p.transpose, r);
        (exact >= 0 ? r.mapped : r.approximated).push(exact >= 0 ? `the voice ${U.voices[v]}` : `${p.name || 'the sound'} as ${U.voices[v]}`);
        p.at = i;
      });
      if (c?.keyMode === 'split' && typeof c.splitPoint === 'number') { U.setSplit(d, clamp(c.splitPoint, 1, 126), list.slice(0, 3).filter((p) => p.at !== undefined).map((p) => [p.at, p.low ?? 0, p.high ?? 127])); r.mapped.push('the split point'); }
      for (const p of list) delete p.at;
      const fx = { ...c?.effects, ...c?.fx };
      for (const [k, e] of Object.entries(fx)) {
        if (!e || typeof e !== 'object' || (e.level ?? 0) <= 0) continue;
        const t = `${e.type ?? ''} ${k}`.toLowerCase(), D = /delay|echo/.test(t) ? U.delay : /reverb|hall|room|plate/.test(t) ? U.reverb : null;
        if (!D) { r.dropped.push(`the effect ${e.type || k}`); continue; }
        d[D.on] = 1; D.put(d, fromUnit(e.level)); if (typeof e.time === 'number' && D.time) d[D.time] = fromUnit(e.time); if (D === U.delay) { const n = D.names.findIndex((y) => t.includes(y.toLowerCase())); if (n >= 0) d[D.type] = n; }
        r.mapped.push(D === U.delay ? 'delay' : 'reverb');
      }
      if (c?.filter && typeof c.filter.cutoff === 'number' && c.filter.cutoff < 0.97) r.dropped.push('the filter');
      if (c?.arpeggio?.on) r.dropped.push('the arpeggio');
      return { data: d, report: tidy(r) };
    },
  };
}
