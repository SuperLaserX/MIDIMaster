// Korg KRONOS: a set list. 128 slots, each a program, combination or song with its own name, volume, transposition and comments; an equalizer.
// Places and change messages from SetList.txt of Korg's MIDI implementation. docs/devices/korg-kronos.md.
import { h } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { list, pad, text, putText, nameBox, BANKS } from './korg-kronos-params.js';

export const SET_LISTS = 128, SLOTS = 128;
const SLOT = 542, SIZE = 69416, at = (n) => 24 + SLOT * n, TYP = 37, PAGE = 16;
const TYPES = [[0, 'Program'], [1, 'Combination'], [2, 'Song']], FONTS = ['S', 'XS', 'M', 'L', 'XL'].map((x, i) => [i, x]), bandDb = (v) => `${v > 0 ? '+' : ''}${(v / 2).toFixed(1)} dB`;
const BANK_NAMES = BANKS.program.map((b) => [b.id, b.label]);
const s6 = (v) => (v > 31 ? v - 64 : v);

function slotParams(n) {
  const a = at(n), base = { section: `s${Math.floor(n / PAGE)}`, group: `Slot ${pad(n)}` }, key = `s${n}`, type = (d) => d[a + 24] & 3;
  const perform = { ids: [TYP, 0, 0, 18, n], packed: (d) => (type(d) << 16) | ((d[a + 25] & 31) << 8) | d[a + 26], near: true };
  return [
    { ...base, ...perform, key: `${key}t`, label: 'Type', offset: a + 24, shift: 0, bits: 2, min: 0, max: 2, options: TYPES, relayout: true },
    { ...base, ...perform, key: `${key}b`, label: 'Bank', offset: a + 25, shift: 0, bits: 5, min: 0, max: 30, options: BANK_NAMES, dynamic: (d) => (type(d) === 2 ? { hidden: true } : type(d) === 1 ? { options: BANK_NAMES.map(([v, l]) => [v, v < 6 ? l : `Bank ${v}`]), help: 'Korg\'s document gives the bank numbers of programs only.' } : {}) },
    { ...base, ...perform, key: `${key}n`, label: 'Number', offset: a + 26, min: 0, max: 199, input: 'number', dynamic: (d, ctx) => { const kind = type(d) ? null : 'program', b = d[a + 25] & 31; return kind ? { max: 127, options: list(128, (i) => [i, `${pad(i)} ${ctx?.names?.[kind]?.get?.(`${b}:${i}`) ?? ''}`.trim()]) } : {}; } },
    { ...base, key: `${key}v`, label: 'Volume', offset: a + 28, min: 0, max: 127, ids: [TYP, 0, 0, 3, n], packed: (d) => d[a + 28] },
    { ...base, key: `${key}x`, label: 'Transpose', offset: a + 25, size: 5, min: -24, max: 24, ids: [TYP, 0, 0, 20, n], get: (d) => s6((((d[a + 25] >> 5) & 7) << 3) | ((d[a + 29] >> 5) & 7)), set: (d, v) => { const u = v & 63; d[a + 25] = (d[a + 25] & 31) | ((u >> 3) << 5); d[a + 29] = (d[a + 29] & 31) | ((u & 7) << 5); }, packed: (d) => s6((((d[a + 25] >> 5) & 7) << 3) | ((d[a + 29] >> 5) & 7)) },
    { ...base, key: `${key}k`, label: 'Keyboard Track', offset: a + 29, shift: 0, bits: 4, min: 0, max: 15, options: list(16, (i) => [i, `Track ${i + 1}`]), ids: [TYP, 0, 0, 5, n], packed: (d) => d[a + 29] & 15, dynamic: (d) => (type(d) === 2 ? {} : { hidden: true }) },
    { ...base, key: `${key}h`, label: 'Hold Time', offset: a + 27, min: 0, max: 22, ids: [TYP, 0, 0, 4, n], packed: (d) => d[a + 27], help: 'How long the sound before it goes on: a step of the unit\'s own table, 0 to 60 seconds.' },
    { ...base, key: `${key}c`, label: 'Color', offset: a + 24, shift: 2, bits: 4, min: 0, max: 15, options: list(16, (i) => [i, `Color ${i + 1}`]) },
    { ...base, key: `${key}f`, label: 'Font', offset: a + 24, size: 6, min: 0, max: 4, options: FONTS, get: (d) => ((d[a + 24] >> 6) & 3) | ((d[a + 29] >> 2) & 4), set: (d, v) => { d[a + 24] = (d[a + 24] & 63) | ((v & 3) << 6); d[a + 29] = (d[a + 29] & 0xef) | ((v & 4) << 2); } },
  ];
}
const EQ = 69400, band = (i) => ({ key: `eq${i}`, label: `Band ${i + 1}`, section: 'Set list', group: 'Equalizer', offset: EQ + 1 + i, signed: true, min: -36, max: 36, format: bandDb, ids: [TYP, 0, 0, 7 + i, 0], packed: (d) => (d[EQ + 1 + i] << 24) >> 24 });
export const setListParams = () => [
  { key: 'eqb', label: 'Bypass', section: 'Set list', group: 'Equalizer', offset: EQ, shift: 0, bits: 1, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], ids: [TYP, 0, 0, 6, 0], packed: (d) => d[EQ] & 1 },
  { key: 'eqt', label: 'Trim', section: 'Set list', group: 'Equalizer', offset: EQ, shift: 1, bits: 7, min: 0, max: 99, ids: [TYP, 0, 0, 19, 0], packed: (d) => d[EQ] >> 1 }, ...list(9, band),
  { key: 'csm', label: 'Control Surface Mode', section: 'Set list', group: 'Control surface', offset: EQ + 10, min: 0, max: 8, options: list(9, (i) => [i, i === 0 ? 'Timbre 1-8' : i === 8 ? 'Set list EQ' : `Mode ${i}`]), help: 'Korg\'s documents give only the numbers of modes 1 to 7.' },
  { key: 'csf', label: 'Control Assign From', section: 'Set list', group: 'Control surface', offset: EQ + 11, shift: 0, bits: 1, min: 0, max: 1, options: [[0, 'Set List'], [1, 'Slot']], ids: [TYP, 0, 0, 16, 0], packed: (d) => d[EQ + 11] & 1 },
  { key: 'sty', label: 'Slots on the screen', section: 'Set list', group: 'Display', offset: EQ + 12, shift: 0, bits: 2, min: 0, max: 2, options: [[0, '16'], [1, '8'], [2, '4']] },
  ...list(SLOTS, slotParams).flat(),
];
export function setListInit() { const d = new Uint8Array(SIZE); putText(d, 0, 'Init Set List'); for (let n = 0; n < SLOTS; n++) { putText(d, at(n), `Slot ${n}`); d[at(n) + 28] = 127; } d[EQ] = 99 << 1; return d; }
export const COMMENT = 512;
/** What the unit can show of a typed text, and that text in slot n. */
export const commentText = (s) => String(s).replace(/\r\n?/g, '\n').replace(/[^\x20-\x7e\n]/g, '').trimEnd().slice(0, COMMENT);
export function putComment(data, n, s) { const d = Uint8Array.from(data), a = at(n) + 30; for (let i = 0; i < COMMENT; i++) d[a + i] = i < s.length ? s.charCodeAt(i) : 0; return d; }
export function setListObject({ slots, whole, send, fetch, fromSyx, toSyx }) {
  const params = setListParams();
  const commentOf = (d, n) => String.fromCharCode(...d.subarray(at(n) + 30, at(n) + 30 + COMMENT)).split('\0')[0].replace(/[^\x20-\x7e\n]/g, ' ').trimEnd();
  /** The comments of a slot: a text of several lines in its card. */
  const comments = (n) => ({ draw: ({ data, g, prev }) => {
    const box = prev?.box ?? h('textarea', {
      rows: 2, maxlength: COMMENT, 'aria-label': `Comments of slot ${pad(n)}`, title: `Up to ${COMMENT} letters, digits, spaces and signs`, style: { width: '100%', boxSizing: 'border-box' },
      onchange: () => {
        const now = g.objectData.setlist, s = commentText(box.value); if (s === commentOf(now, n)) return;
        const d = putComment(now, n, s);
        g.setObjectData('setlist', d, { edit: true, key: `comment${n}`, sent: !!g.connected });
        if (g.connected) sendOut(g, whole(d, g.ctx), `setlist:comment${n}`);
      },
    });
    if (!prev || globalThis.document?.activeElement !== box) box.value = commentOf(data, n);
    return prev ?? Object.assign(h('label', h('span.muted', 'Comments'), box), { box });
  } });
  return {
    key: 'setlist', page: 'Set list', icon: '☰', label: 'Set list', size: SIZE, cols: 4, params, init: setListInit, name: (d) => text(d), setName: (d, s) => putText(d, 0, s), maxTabs: 9, namesFrom: ['program', 'setlist'],
    sections: [{ key: 'Set list', label: 'Set list' }, ...list(SLOTS / PAGE, (i) => ({ key: `s${i}`, label: `Slots ${PAGE * i}-${PAGE * i + PAGE - 1}` }))], sendParam: (p, _v, d, ctx) => send(p, d, ctx), fetch, fromSyx, toSyx, slots, mainlib: false,
    nameField: [nameBox(0, 'Name', whole), ...list(SLOTS, (n) => [nameBox(at(n), 'Name', whole, { section: `s${Math.floor(n / PAGE)}`, card: `Slot ${pad(n)}` })]).flat()], note: 'Changes play at once. Store keeps them.',
    groupInfo: Object.fromEntries(list(SLOTS, (n) => [`Slot ${pad(n)}`, comments(n)])),
    sendAll: { memory: false, label: 'Send', title: 'The whole set list into the edit buffer. Nothing is stored', build: whole },
  };
}
