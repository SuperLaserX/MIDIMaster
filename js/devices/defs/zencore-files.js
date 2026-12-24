// ZEN-Core tone banks from Roland's sound files as Head Library items and as the Sound files page's banks
// (zencore-banks.js). The files: zencore-svz.js; a tone's record: zencore-record.js.
//
//   const F = zencoreFiles(Z);
//   F.readFile(name, bytes)     the definition's readFile hook: items, with items.note
//   F.readBank(name, bytes)     { name, tones: [{ slot, name, data, record, area, model, needs }], note }; throws with a reason
//   F.fromData(data)            a tone of this kind from a tone's SysEx data
//   F.modelItem(tone), F.fromFile(bytes, name)   a model's tone as a Head Library item, and back
//   F.writeBank(tones)          an .svz file

import { nameOf, TONE_CATEGORIES } from './zencore-layout.js';
import { toneRecord, needsOf, modelText, RECORD_SIZE } from './zencore-record.js';
import { readSvz, writeSvz, isSvz } from './zencore-svz.js';

/** The name of a bank: its file's name without the ending. */
export const bankName = (file) => String(file).split(/[\\/]/).pop().replace(/\.(svz|bin)$/i, '').replace(/_+/g, ' ').trim();
const two = (n) => String(n).padStart(2, '0');
export const PACK = /\.(exz|sdz)$/i;
const plural = (n, s) => `${n} ${s}${n === 1 ? '' : 's'}`;

export function zencoreFiles(Z) {
  const R = toneRecord(Z);

  async function readBank(file, bytes) {
    if (PACK.test(file)) throw new Error('A sound pack: licensed to its owner\'s units and not opened here. Load its sounds on the unit itself.');
    if (!isSvz(bytes)) throw new Error('Not a ZEN-Core sound file.');
    const f = await readSvz(bytes);
    if (f.kind === 'samples') throw new Error('A bank of samples, not of tones.');
    const tones = f.tones.map((t) => {
      const { data, wrong } = R.toTone(t.record);
      const needs = needsOf(Z, data, t.model);
      if (wrong.length) needs.push({ kind: 'range', text: `${plural(wrong.length, 'value')} this editor does not know` });
      return { ...t, name: nameOf(data) || `Tone ${two(t.slot + 1)}`, data, needs };
    });
    const note = f.kits.length ? `${plural(f.kits.length, 'drum kit')} not read (${f.kits.join(', ')})` : '';
    if (!tones.length) throw new Error(note ? `No tones; ${note}.` : 'No tones: every place is empty.');
    return { name: bankName(file), file, tones, note };
  }

  async function readFile(file, bytes) {
    if (!isSvz(bytes)) return null;
    let bank;
    try { bank = await readBank(file, bytes); } catch (err) { return Object.assign([], { note: err.message }); }
    const items = bank.tones.map((t) => {
      const label = `Tone ${two(t.slot + 1)}`;
      if (!t.model) return { object: 'tone', label, name: t.name, data: t.data, notes: needNote(t), tags: t.needs.map((x) => `needs ${x.text}`) };
      return modelItem(t);
    });
    const waiting = bank.tones.filter((t) => t.needs.length).length;
    return Object.assign(items, { note: [waiting ? `${plural(waiting, 'tone')} marked "needs ..."` : '', bank.note].filter(Boolean).join('; ') });
  }

  const needNote = (t) => (t.needs.length ? `Needs ${t.needs.map((x) => x.text).join(', ')}.` : '');
  /** A tone whose sound comes from a model, whose settings no tone message carries: kept as the file holds it, never loaded as a plain tone. */
  const modelItem = (t) => ({
    label: `Tone ${two(t.slot + 1)}`, name: t.name, kind: 'model-tone', msgs: [t.record, t.area], notes: `${needNote(t)} Its settings are kept as the file holds them.`,
    settings: { Tone: { Category: TONE_CATEGORIES[t.record[16]] ?? String(t.record[16]), Engine: modelText(t.model).replace(/^(the|a) /, '') } },
  });
  /** The tone of a modelItem's bytes. */
  const fromFile = (b, name) => {
    if (b.length <= RECORD_SIZE) return null;
    const record = b.slice(0, RECORD_SIZE); const area = b.slice(RECORD_SIZE);
    const { data } = R.toTone(record); const model = area[0] + area[1] * 256;
    return { slot: 0, name, data, record, area, model, needs: needsOf(Z, data, model) };
  };

  const fromData = (data) => {
    const d = Uint8Array.from(data);
    return { slot: 0, name: nameOf(d), data: d, record: R.toRecord(d), area: null, model: 0, needs: needsOf(Z, d) };
  };
  return { readBank, readFile, fromData, fromFile, modelItem, writeBank: (tones) => writeSvz(tones.map(({ record, area }) => ({ record, area }))) };
}
