// The page Multisample of the Roland units that let each of the 128 keys play a sample: Fantom-G and JUNO-DS (roland-fantom-g.js,
// roland-fantom.js with cfg.multisamples). A key has 15 bytes: group ID, sample L, sample R (four nibbles each), gain, level, fine tune.
// The units have no buffer for the one being edited: the page edits a memory's contents and stores them.

import { rq1, parseDt1 } from '../../core/midi/roland.js';
import { noteName, num3 } from './roland-xv-map.js';

const KEYS = Array.from({ length: 128 }, (_, i) => i);
const keyLabel = (k) => `Key ${k} ${noteName(k)}`;
const num4 = (n) => String(n).padStart(4, '0');
/** A number in four nibbles. */
export const put4 = (d, at, v) => { for (let i = 0; i < 4; i++) d[at + i] = (v >> (12 - 4 * i)) & 15; };

/** The rows of a multisample in the order of the unit's bytes (the names are the Fantom-G's), as roland-xv-map.js takes them. */
export const MULTI_ROWS = {
  multi: Array.from({ length: 12 }, (_, i) => [`Name ${i + 1}`, 1, 32, 127, 32, 'n']),
  multiKey: [['Wave group ID', 4, 0, 16384, 1, 'n'], ['Sample L (mono)', 4, 0, 16384, 0, 'n'], ['Sample R', 4, 0, 16384, 0, 'n'], ['Gain', 1, 0, 3, 0, 'n'], ['Level', 1, 0, 127, 127, 'n'], ['Fine tune', 1, 14, 114, 64, '+']],
};

/** A list with the number `now` in it. */
const withNow = (list, now) => { list.sort((a, b) => a[0] - b[0]); return list.some(([v]) => v === now) ? list : [...list, [now, num4(now)]]; };
/** The user samples whose names the editor has read (ctx.names.sample: 'bank:place' -> name), or null. */
export function sampleOptions(ctx, now) {
  const m = ctx?.names?.sample, list = [[0, 'OFF']];
  if (!m?.size) return null;
  for (const [k, s] of m) { const [b, i] = k.split(':').map(Number); if (s) list.push([b * 128 + i + 1, `${num4(b * 128 + i + 1)} ${s}`]); }
  return withNow(list, now);
}
export const sampleLook = (ctx, now) => { const options = sampleOptions(ctx, now); return options ? { options } : { input: 'number', format: (v) => (v ? String(v) : 'OFF') }; };
/** The numbers of `most` multisamples with the names the editor has read. */
export const multiLook = (most) => (ctx) => ({ options: Array.from({ length: most + 1 }, (_, v) => [v, v ? `${num3(v)} ${ctx?.names?.multi?.get(`0:${v - 1}`) ?? ''}`.trim() : 'OFF']) });
/** Makes a parameter a sample number: a list with the names when they are known. */
export const sampleList = (p) => Object.assign(p, { input: undefined, format: undefined, options: undefined, dynamic: (d, ctx) => sampleLook(ctx, p.read(d)), wave: undefined });

// The JUNO-DS's list of its samples, in no manual: RQ1 0F 00 07 02, size 0 0 first count (7 bits each) -> one DT1 for each sample: 0, number from 0
// (2 x 7 bits), 12 letters, 7 bytes more. 22 zeros end it. The two last of its 256 samples are out of reach of the 7 bits.
const LIST = [0x0f, 0, 7, 2], LISTED = [[0, 127], [127, 127]];
const listAt = (MODEL, raw) => { const p = raw && parseDt1(Uint8Array.from(raw), MODEL); return p?.ok && p.data.length >= 15 && p.addr.every((b, i) => b === LIST[i]) ? p.data : null; };
/** A button that reads the names of the samples into ctx.names.sample. */
export const sampleNamesAction = ({ N, MODEL }) => ({
  label: 'Read sample names', title: 'The sample lists then show the names. This request is not in the manual; it changes nothing on the unit.',
  run: async (api) => {
    const got = new Map();
    api.g.setBusy?.(1, 'Reading the names of the samples');
    try {
      for (const size of LISTED) {
        await api.g.client.request(Uint8Array.from(rq1(MODEL, api.ctx.deviceId, LIST, (size[0] << 7) + size[1])), {
          collect: (_m, raw) => { const d = listAt(MODEL, raw); if (!d?.some((b) => b)) return false; got.set(d[1] * 128 + d[2], String.fromCharCode(...d.slice(3, 15)).trimEnd()); return true; },
          match: (_m, raw) => { const d = listAt(MODEL, raw); return !!d && !d.some((b) => b); }, timeout: 3000, quiet: 1500, resolveOnQuiet: true,
        });
      }
    } catch (err) { api.g.error(err, 'Read sample names'); return false; } finally { api.g.setBusy?.(0); }
    for (const [n, name] of got) api.g.setSlotName('sample', n >> 7, n & 127, name);
    const there = [...got.values()].filter(Boolean).length;
    api.refresh?.();
    api.toast(there ? `${there} sample names read.` : `The ${N} has no samples.`, there ? 'good' : 'info');
    return true;
  },
});
/** The simulated unit's answer to that request. */
export function simulatedNames(addr, size, reply) {
  if (addr.join() !== LIST.join()) return [];
  const there = [[0, 'Demo Loop'], [1, 'Demo Voice'], [199, 'Demo Last']].filter(([n]) => n >= size[2] && n < size[2] + size[3]);
  return [...there.map(([n, s]) => reply(LIST, [0, n >> 7, n & 127, ...Array.from(s.padEnd(12), (c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0])), reply(LIST, Array(22).fill(0))];
}

/**
 * built: the blocks as xvBlocks().build() gives them, one section k0-k127 for each key, labels Wave group ID, Sample L (mono), Sample R, Gain, Level, Fine tune.
 * id: the group ID under which the unit finds the samples; most: the highest sample number; sameNumber: a stereo sample has one number for both sides;
 * played: false when the unit's OS does not use gain, level and fine tune: they are kept as read and not shown.
 * Returns { page, onKeys }.
 */
export function multisamplePage({ built, id, most, sameNumber, played = true, note, actions = [], ...object }) {
  const sides = KEYS.map((k) => { const l = built.params.filter((p) => p.section === `k${k}`); return { group: l.find((p) => p.label === 'Wave group ID'), left: l.find((p) => /^Sample L/.test(p.label)), right: l.find((p) => p.label === 'Sample R') }; });
  for (const { group, left, right } of sides) {
    group.hidden = true;
    for (const p of [left, right]) { sampleList(p); p.after = (d) => { put4(d, group.offset, id); return null; }; }
    left.help = 'A sample without a right side plays in mono.';
    right.help = sameNumber ? 'For a stereo sample choose the same sample on both sides.' : 'The right side of a stereo pair, or OFF.';
  }
  if (!played) for (const p of built.params) if (/^(Gain|Level|Fine tune)$/.test(p.label)) p.hidden = true;
  /** The samples left and right (0: none) on the keys from-to. */
  function onKeys(data, l, r, from, to) {
    const d = Uint8Array.from(data);
    for (const { left, right } of sides.slice(from, to + 1)) { put4(d, left.offset, l); put4(d, right.offset, r); left.after(d); }
    return d;
  }
  async function range(api) {
    const known = sampleOptions(api.ctx, 0)?.map(([v, l]) => ({ value: String(v), label: l })), keys = KEYS.map((k) => ({ value: String(k), label: keyLabel(k) }));
    const sample = (key, label, first) => (known ? { key, label, type: 'select', value: first ? known[1]?.value ?? '0' : '0', options: known } : { key, label: `${label} number, 1 to ${most} (0: none)`, type: 'number', value: first ? '1' : '0', min: 0, max: most });
    const f = await api.form('Sample on a range of keys', [
      ...(sameNumber ? [sample('l', 'Sample', true), { key: 'side', label: 'Sides', type: 'select', value: 'mono', options: [{ value: 'mono', label: 'Mono' }, { value: 'stereo', label: 'Stereo sample: both sides' }] }] : [sample('l', 'Sample L (mono)', true), sample('r', 'Sample R')]),
      { key: 'from', label: 'From', type: 'select', value: '0', options: keys }, { key: 'to', label: 'To', type: 'select', value: '127', options: keys },
    ], 'Set');
    if (!f) return false;
    const l = Number(f.l), r = sameNumber ? (f.side === 'stereo' ? l : 0) : Number(f.r), [from, to] = [Number(f.from), Number(f.to)].sort((a, b) => a - b);
    if (![l, r].every((n) => Number.isInteger(n) && n >= 0 && n <= most)) { api.toast(`Sample numbers go from 1 to ${most}.`, 'warn'); return false; }
    api.g.setObjectData('multi', onKeys(api.data, l, r, from, to), { edit: true, key: 'range', sent: false });
    api.refresh();
    return true;
  }
  const column = (l) => ({ label: l, params: [l] });
  const page = {
    key: 'multi', page: 'Multisample', icon: '◫', label: 'Multisample', mainlib: false, notLive: true, namesFrom: ['sample'], ...object,
    sections: [{ key: 'keys', label: 'Keys' }, ...KEYS.map((k) => ({ key: `k${k}`, label: keyLabel(k) }))], sectionLabel: 'Key', cols: 3, layout: [{ group: 'Sample' }],
    multi: {
      tab: 'keys', page: 'Keys', label: 'Keys', count: 128, section: (k) => `k${k}`, partLabel: keyLabel, on: () => true,
      columns: ['Sample L (mono)', 'Sample R', ...(played ? ['Gain', 'Level', 'Fine tune'] : [])].map(column),
    },
    actions: [{ label: 'Set range...', title: 'One sample on a range of keys', run: range }, ...actions],
    note: `The sample each key plays. Changes stay in the editor until you store them: the unit has no edit buffer for multisamples.${note ? ` ${note}` : ''}`,
  };
  return { page, onKeys };
}
