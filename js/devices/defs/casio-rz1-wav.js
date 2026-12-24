// The four samples of the Casio RZ-1 as WAV files and back. The unit takes a byte (8 bits, signed) every 192 clocks of
// 250 ns with its own A/D converter: 20,833 Hz (OS: 7888, four conversions an interrupt). "Save as WAV" makes a ZIP file with
// a WAV file for each sample, or for each group of linked ones, and a JSON file with the last four bytes of the sample
// memory: three that no sample uses, and the links. With all of them "Import WAV" gives the same 16,384 bytes again.
//
// The JSON file: { format, version, about, end: [4 bytes], files: [{ file, first, count, words, check }] }
import { wavOf, openFiles, readSound, exactValues, askNew, checkOf, PICK } from '../../core/sample/keep.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { pickFiles, downloadBlob } from '../../core/ui/dom.js';
import { SAMPLE_SIZE, SAMPLE_BYTES, linkOf, samplesOk } from './casio-rz1-memory.js';

export const FORMAT = 'casio-rz1-samples', RATE = 20833, END = SAMPLE_SIZE - 4; // the last four bytes hold no sound
const PLACES = [[0, 1], [1, 1], [2, 1], [3, 1], [0, 2], [2, 2], [0, 4]]; // first sample, how many
const ALL = 0x20, LOW = 0x80, HIGH = 0x40;
const roomOf = ([first, count]) => Math.min(END, (first + count) * SAMPLE_BYTES) - first * SAMPLE_BYTES;
export const placeText = ([first, count]) => (count === 1 ? `Sample ${first + 1}` : count === 2 ? `Samples ${first + 1} and ${first + 2}, linked` : 'Samples 1 to 4, linked');
/** The samples as the links join them: [[first, count], ...]. */
export function groupsOf(d) {
  const l = linkOf(d);
  return l & ALL ? [[0, 4]] : [...(l & LOW ? [[0, 2]] : [[0, 1], [1, 1]]), ...(l & HIGH ? [[2, 2]] : [[2, 1], [3, 1]])];
}
const valuesAt = (d, p) => Uint16Array.from(d.subarray(p[0] * SAMPLE_BYTES, p[0] * SAMPLE_BYTES + roomOf(p)), (v) => v ^ 0x80);
const nameOf = ([first, count]) => `rz1-sample-${first + 1}${count > 1 ? `-${first + count}` : ''}.wav`;

export function sampleFiles(d) {
  const list = groupsOf(d).map((p) => ({ p, name: nameOf(p), values: valuesAt(d, p) }));
  const side = { format: FORMAT, version: 1, about: 'The samples of a Casio RZ-1. Keep this file with the WAV files: with it they make the same sample memory again.', end: [...d.subarray(END)], files: list.map(({ p, name, values }) => ({ file: name, first: p[0], count: p[1], words: values.length, check: checkOf(values) })) };
  return [...list.map((x) => ({ name: x.name, bytes: wavOf(x.values, RATE, null, 8) })), { name: 'rz1-samples.json', bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) }];
}
export function readSide(bytes) {
  let s;
  try { s = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (s?.format !== FORMAT) return null;
  const ok = s.version <= 1 && Array.isArray(s.end) && s.end.length === 4 && s.end.every((v) => v >= 0 && v < 256) && !(s.end[3] & 0x1f) && Array.isArray(s.files)
    && s.files.every((f) => PLACES.some((p) => p[0] === f.first && p[1] === f.count && roomOf(p) === f.words));
  if (!ok) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return s;
}
/** A sound put into a place of a copy of the memory: silence behind it, the links as the place needs them. */
export function put(d, p, values) {
  const out = Uint8Array.from(d), [first, count] = p, at = first * SAMPLE_BYTES, room = roomOf(p);
  if (values.length > room) throw new Error('The sound is longer than its place. Nothing was changed.');
  out.fill(0, at, at + room); values.forEach((v, i) => { out[at + i] = v ^ 0x80; });
  if (first + count === 4) out.fill(0, END, SAMPLE_SIZE - 1); // as the unit does when it samples
  const l = linkOf(out) & ALL && count < 4 ? 0 : linkOf(out), bit = first < 2 ? LOW : HIGH;
  out[SAMPLE_SIZE - 1] = count === 4 ? ALL : count === 2 ? l | bit : l & ~bit;
  return out;
}
/** The other samples whose links end when a sound goes to a place: [[first, count]] of the groups broken up. */
const broken = (d, p) => groupsOf(d).filter(([f, n]) => n > p[1] && f <= p[0] && p[0] < f + n);

/**
 * The memory with the picked files in it. d: the memory now. -> null (stopped) or { d, text }
 * ask(sound's openOne-like result) -> { place, values, text } for a sound that is not one of the files of "Save as WAV".
 */
export async function importFiles(picked, d, ask) {
  const { audio, sides, ignored } = await openFiles(picked, readSide), side = sides[0], not = ignored.length ? ` Not used: ${ignored.join(', ')}.` : '';
  if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  const own = audio.map((f) => {
    const values = exactValues(f.bytes, RATE, 8);
    const x = values && side?.files.find((s) => s.words === values.length && (s.file.toLowerCase() === f.name.toLowerCase() || s.check === checkOf(values)));
    return x && { x, values, changed: x.check !== checkOf(values) };
  });
  if (side && own.every(Boolean) && new Set(own.map((o) => o.x)).size === own.length) {
    const whole = own.length === side.files.length; let out = d;
    for (const o of own) out = put(out, [o.x.first, o.x.count], o.values);
    if (whole) out.set(side.end, END);
    const n = own.filter((o) => o.changed).length;
    return { d: out, text: `${whole && !n ? 'The same samples as those that were saved.' : `${own.map((o) => placeText([o.x.first, o.x.count])).join('; ')}: ${n ? `${n} changed since saving` : 'as saved'}.`}${not}` };
  }
  if (audio.length > 1) throw new Error(`Select one sound, or the ZIP file of Save as WAV. ${audio.length} sounds were selected.`);
  const r = await ask({ name: audio[0].name.replace(/\.[^.]*$/, ''), sound: await readSound(audio[0].bytes), apart: Boolean(side) });
  if (!r) return null;
  const cut = broken(d, r.place).map(([f, n]) => `Samples ${f + 1} ${n > 2 ? 'to' : 'and'} ${f + n} are no longer linked.`);
  return { d: put(d, r.place, r.values), text: [`"${audio[0].name}" is in ${placeText(r.place)}.`, r.text, ...cut].join(' ') + not };
}
const silent = (d, [f, n]) => d.subarray(f * SAMPLE_BYTES, Math.min(END, (f + n) * SAMPLE_BYTES)).every((v) => v < 2 || v > 254);
/** Asks for the channel and the place of a new sound. */
export async function askPlace(api, r, d) {
  let place = null;
  const words = Math.max(1, Math.round((r.sound.frames * RATE) / r.sound.rate)), fit = PLACES.filter((p) => roomOf(p) >= words);
  const first = fit.filter((p) => p[1] === fit[0]?.[1]).find((p) => silent(d, p)) ?? fit[0];
  const form = async (title, fields, ok, note) => {
    const f = await api.form(title, [...fields, { key: 'place', label: 'Place', type: 'select', value: String(fit.indexOf(first)), options: fit.map((p, i) => ({ value: String(i), label: `${placeText(p)} (${(roomOf(p) / RATE).toFixed(1)} s)${silent(d, p) ? ', silent now' : ''}` })) }], ok, note);
    if (f) place = fit[Number(f.place) || 0];
    return f;
  };
  const n = await askNew({ ...api, g: api.g, form }, r, { model: 'RZ-1', words: END, bits: 8, rates: [{ hz: RATE }] });
  return n && { place, values: n.values, text: `${n.text}${n.loop ? ' The RZ-1 has no loops: the loop of the file is left out.' : ''}` };
}

/** The two actions of the Samples page. read(api): the samples of the unit. (api.save and api.pick stand in for the browser in tests.) */
export const sampleWav = (read) => [
  { label: 'Save as WAV…', title: 'Save the samples on this page as WAV files in one ZIP file', run: async (api) => {
    const d = Uint8Array.from(api.data);
    if (silent(d, [0, 4])) { api.toast('There is no sound on this page. Read the samples first.', 'info', 5000); return; }
    (api.save ?? downloadBlob)(zipBytes(sampleFiles(d)), 'rz1-samples.zip', 'application/zip');
    api.toast('Saved the samples as WAV files in a ZIP file. Import WAV takes this ZIP file back.', 'good', 8000);
  } },
  { label: 'Import WAV…', title: 'Put a WAV or AIFF file, or the ZIP file of Save as WAV, on this page. Send samples then sends it', run: async (api) => {
    const picked = [];
    for (const f of await (api.pick ?? pickFiles)(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    if (!picked.length) return;
    let d = Uint8Array.from(api.data), tell = '';
    if (!api.ctx.loaded.has('samples')) { // a sound beside samples nobody read: Send samples would put silence over them
      if (api.g.connected) {
        try { api.g.setBusy?.(1, 'Reading the samples on the RZ-1'); d = await read(api); } finally { api.g.setBusy?.(0); }
      } else tell = ' The other samples on this page were not read from an RZ-1. Send samples replaces all four.';
    }
    if (!samplesOk(d)) throw new Error('This is no RZ-1 sample memory.');
    const r = await importFiles(picked, d, (x) => askPlace(api, x, d));
    if (!r) return;
    api.setData(r.d); api.refresh?.();
    api.toast(`${r.text} Send samples puts them into the RZ-1.${tell}`, 'good', 12000);
  } },
];
