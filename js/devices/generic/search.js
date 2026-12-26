// The settings of a definition for the search (Ctrl+K, js/shell/search.js): one entry per parameter that applies now,
// with the page, the tab and the card it stands on. Nothing is read from the unit and nothing is kept.
//
// settingsIndex(def, {pages, data(obj), ctx}) -> [{label, where, words, page, key, section}]
//   data(obj): the object's bytes as the editor holds them (default values when it was not opened yet)

import { plain, plainWord } from '../../core/ui/palette.js';

const SEP = ' > ';

/**
 * Other words for what a setting does, from its name and its card: what a person types ("cutoff", "resonance",
 * "attack", "volume") and the unit calls "Fc", "Q", "EG RATE 1" or "OUTPUT LEVEL".
 */
export function otherWords(label, card = '') {
  const name = plain(label), l = ` ${name} `, near = ` ${plain(card)} `, all = `${near}${l}`;
  const out = new Set();
  for (const w of all.split(' ')) { const x = w && plainWord(w); if (x) out.add(x); }
  const filter = out.has('filter') || /filter/.test(all), eg = out.has('envelope') || /envelope|adsr| [fpa]?eg /.test(all);
  const level = / level $/.test(l);
  if (/ (fc|cut off) /.test(l) || (filter && / freq(uency)? $/.test(l) && !out.has('lfo'))) out.add('cutoff');
  if (filter && / (q|res|emphasis|peak) /.test(l)) out.add('resonance');
  if (/ ar /.test(l) || (eg && / (rate|time) 1 $| (1st|initial) (rate|time) $/.test(l) && !/velocity|touch/.test(l))) out.add('attack');
  if (/ rr1? /.test(l) || (eg && / (rate|time) 4 $/.test(l) && !/velocity|touch/.test(l))) out.add('release');
  if (/ (rev|cho|chorus|reverb) /.test(all) && / (send|return|amount|depth|balance|mix) /.test(l)) out.add('level');
  if (level && (/^(\S+ )?level$/.test(name) && (/ (patch|voice|program|tone|part|timbre|element|output|out|master|main|total) level /.test(l) || (name === 'level' && !eg && !FX.test(near)))) && !eg) out.add('volume');
  if (/ (channel|ch) /.test(l) && / (receive|transmit|rx|tx|control|global|basic|part) /.test(all)) out.add('midi');
  return [...out].filter((w) => !l.includes(` ${w} `)).join(' ');
}

/** What most people look for goes first: not a switch, a pitch envelope or a byte without a known use. */
function distance(label, card) {
  const c = plain(card), l = plain(label), all = `${l} ${c}`;
  return (/reserved|unused|unknown|\braw\b/.test(all) ? 3 : 0) + (/ (control|enable|switch|receive|on)$/.test(l) ? 0.4 : 0)
    + (/\bpitch\b/.test(c) ? 0.3 : /\b(filter|vcf|tvf|vdf\d?)\b/.test(c) ? 0.1 : 0);
}
const FX = /reverb|chorus|delay|insertion|effect|dsp|\be?fx\b|\beq/, MOVED = /after ?touch|joystick|velocity|modulation|controller|\blfo|\bmg\b/;
const asideOf = (card) => { const c = plain(card); return FX.test(c) ? 0.8 : MOVED.test(c) ? 0.4 : 0; };
/** The object that is the device's sound: the one the Head Library knows, else the first with memories. */
const mainObject = (objs) => objs.find((o) => o.toCommon) || objs.find((o) => o.generator) || objs.find((o) => o.slots) || objs[0];
/** A name without its numbers and note names: the same for each of a run ("Offset 1", "Offset 2"; "Key 35 B1"). */
const runName = (s) => String(s ?? '').toLowerCase().replace(/\b(key )?\d+ [a-g]#?-?\d\b/g, '#').replace(/\d+(st|nd|rd|th)?/g, '#').replace(/ \(.*\)$/, '');
/** "vcfCutoffFreq" -> "vcf Cutoff Freq": the key's words are found too. */
const keyWords = (key) => String(key ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.:/-]+/g, ' ');
/** The path to a setting; a step that only repeats the one before is left out. */
const path = (parts) => parts.map((x) => String(x ?? '').trim()).filter(Boolean).filter((x, i, all) => !i || x.toLowerCase() !== all[i - 1].toLowerCase()).join(SEP);

/** What the order of the results needs to know of a setting (core/ui/palette.js settingCost), from its name and card. */
export const settingFacts = (label, card = '') => ({ also: otherWords(label, card), extra: distance(label, card), aside: asideOf(card), series: `${runName(label)}\n${runName(card)}` });

const OTHER_PAGE = 1.6; // (a page beside the sound's own)

export function settingsIndex(def, { pages = [], data = (obj) => obj.init?.(), ctx = {} } = {}) {
  const out = [];
  const pageLabel = new Map(pages.map((p) => [p.key, p.label]));
  const main = mainObject((def?.objects || []).filter((o) => pageLabel.has(o.key) && o.params?.length));
  const known = new Map(); // name and card -> what goes for each of them (the same card stands on many tabs)
  const about = (label, card) => {
    const id = `${label}\n${card}`;
    if (!known.has(id)) known.set(id, { also: otherWords(label, card), far: distance(label, card), aside: asideOf(card), run: `${runName(label)}\n${runName(card)}` });
    return known.get(id);
  };
  for (const obj of def?.objects || []) {
    if (!pageLabel.has(obj.key) || !obj.params?.length) continue;
    const names = [].concat(obj.nameField || []);
    const layout = obj.layout ? new Set(obj.layout.map((l) => l.group)) : null; // (cards the page does not draw)
    const section = new Map((obj.sections || []).map((s) => [s.key, s.label]));
    let d = null;
    try { d = data(obj); } catch { /* an object without default values: its parameters as they are written */ }
    for (const p0 of obj.params) {
      if (p0.hidden || (layout && !layout.has(p0.group))) continue;
      if (names.some((f) => f.keys?.includes(p0.key) || (!!f.group && p0.group === f.group))) continue;
      let p = p0;
      if (p0.dynamic && d) { try { p = { ...p0, ...p0.dynamic(d, ctx) }; } catch { p = p0; } }
      if (p.hidden || !p.label) continue;
      const label = String(p.label), tab = section.get(p0.section), card = p.group ?? tab ?? '', x = about(label, card);
      out.push({
        label, where: path([pageLabel.get(obj.key), tab, p.group]), words: keyWords(p0.key), page: obj.key, key: p0.key, section: p0.section,
        parts: { card: p.group, tab, page: pageLabel.get(obj.key) }, also: p.also ? `${x.also} ${p.also}` : x.also, // (p.also: words of the definition's own)
        extra: x.far + (p.far ?? 0) + (obj === main ? 0 : OTHER_PAGE), // (p.far: how much later it stands)
        aside: x.aside, series: `${obj.key}\n${x.run}`, main: obj === main,
      });
    }
  }
  if (pageLabel.has('params')) {
    for (const p of def?.params || []) if (!p.hidden && p.label) out.push({ label: String(p.label), where: path([pageLabel.get('params'), p.group]), words: keyWords(p.key), page: 'params', key: p.key, parts: { card: p.group, page: pageLabel.get('params') }, also: otherWords(p.label, p.group), extra: main ? OTHER_PAGE : 0 });
  }
  return out;
}
