// Ketron SD2: a MIDI sound module without a panel. Its 32 parts, effects, organ, master settings and drum map. It only receives.
// From its manual, corrected and completed by reading its OS V4.55, which was not run (fromDocs): docs/devices/ketron-sd2.md.
// Settings: ketron-sd2-params.js. Messages: ketron-sd2-codec.js. Sounds: ketron-sd2-data.js.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { BANKS } from './ketron-sd2-data.js';
import * as P from './ketron-sd2-params.js';
import * as C from './ketron-sd2-codec.js';

const UNIT = 'SD2', { PAGES, upTo } = P, KEYS = ['parts', 'master', 'drums'], TITLE = { parts: 'Parts', master: 'Effects and master', drums: 'Drum map' };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), chOf = (ctx) => (ctx?.channel ?? 0) & 15;

// ---------------------------------------------------------------- files
/** The pages in a list of messages: a page needs half of its settings at least. */
function pagesIn(msgs) {
  const u = new C.Unit(); for (const raw of msgs) u.handle(raw);
  return KEYS.filter((k) => 2 * [...u.set].filter((x) => x.startsWith(`${k}|`)).length >= PAGES[k].wires.length).map((k) => ({ key: k, data: u.pages[k] }));
}
const libraryItems = (msgs) => pagesIn(msgs).map(({ key, data }) => ({ key, label: TITLE[key], name: '', object: key, data, msgs: C.allOf(key, data) }));

// ---------------------------------------------------------------- actions
const pageOf = (g, k) => g.objectData?.[k] ?? PAGES[k].init();
const everything = (g) => KEYS.flatMap((k) => C.allOf(k, pageOf(g, k), chOf(g.ctx)));
/** The reset leaves some effect settings as they are: the page's start values follow it. */
const resetMessages = (ctx) => [C.reset(), ...C.allOf('master', PAGES.master.init(), chOf(ctx))];
const RESET = { label: 'Reset', title: 'The unit and these pages go to the same start values', sends: true, run: async (api) => {
  if (!(await api.confirm('Reset', `Every part, effect and drum of the ${UNIT} goes back to its start value. The pages here follow.`, 'Reset'))) return false;
  api.send(resetMessages(api.ctx)); for (const k of KEYS) api.g.setObjectData(k, PAGES[k].init()); return true;
} };
const ALL = { label: 'Send everything', title: `All three pages, for example after switching the ${UNIT} on`, sends: true, run: async (api) => { api.send(everything(api.g)); return true; } };
const NOTE = `The ${UNIT} cannot send its settings. Click Reset to start with the values shown here.`;

const page = (key, x) => {
  const im = PAGES[key];
  return {
    key, page: TITLE[key], label: TITLE[key], size: im.size, init: () => im.init(), params: im.params, groupInfo: im.info, cols: 3, autoLoad: false, name: () => '', actions: [RESET, ALL],
    sendParam: (p, _v, d, ctx) => C.messagesOf(key, p.wire, d, chOf(ctx)),
    sendAll: { label: 'Send to unit', memory: false, title: `Put this page on the ${UNIT} now. It keeps nothing at power off`, build: (d, ctx) => C.allOf(key, d, chOf(ctx)) },
    toSyx: (d) => C.allOf(key, d), fromSyx: (msgs) => pagesIn(msgs).find((s) => s.key === key)?.data ?? null, ...x,
  };
};

// ---------------------------------------------------------------- the parts and the shared model of the Head Library
const FAMILY = 'ketron-sd2', num = (v) => typeof v === 'number' && Number.isFinite(v), at = (i, k) => PAGES.parts.params.find((p) => p.key === `p${i}.${k}`).offset;
const AT = upTo(P.PARTS).map((i) => Object.fromEntries(['bank', 'sound', 'volume', 'pan', 'coarse', 'fine', 'rx', 'reverb'].map((k) => [k, at(i, k)])));
const soundName = (k, v) => BANKS[k]?.sounds.find(([x]) => x === v)?.[1].slice(4) ?? '';
const VOICES = [3, 0, 1, 2].flatMap((k) => BANKS[k].sounds.map(([v, l]) => ({ k, v, name: l.slice(4) })));
function toCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi',
    parts: AT.map((o) => ({ on: d[o.rx] !== P.NO_CHANNEL, channel: d[o.rx] & 15, drum: !!BANKS[d[o.bank]]?.drum, bank: d[o.bank], program: d[o.sound], name: soundName(d[o.bank], d[o.sound]), level: d[o.volume] / 127, pan: Math.max(-1, (d[o.pan] - 64) / 63), transpose: d[o.coarse] - 64, fine: Math.round((d[o.fine] - 64) * 100 / 64) })),
    extra: { family: FAMILY, model: FAMILY, parts: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) },
  };
}
function fromCommon(c, base) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.parts ? fromBase64(c.extra.parts) : null;
  if (own?.length === PAGES.parts.size) { r.mapped.push('every setting'); return { data: own, report: r }; }
  const d = base?.length === PAGES.parts.size ? Uint8Array.from(base) : PAGES.parts.init(), list = (c?.parts ?? []).filter((p) => p && p.on !== false), drums = list.filter((p) => p.drum), voices = list.filter((p) => !p.drum); let found = 0, asked = 0;
  const put = (p, i) => {
    const o = AT[i]; if (num(p.level)) d[o.volume] = clamp(Math.round(p.level * 127), 0, 127); if (num(p.pan)) d[o.pan] = clamp(Math.round(p.pan * 63) + 64, 0, 127);
    if (num(p.transpose)) d[o.coarse] = clamp(p.transpose + 64, 40, 88); if (num(p.fine)) d[o.fine] = clamp(Math.round(p.fine * 0.64) + 64, 0, 127);
    if (p.drum) return; asked++; const n = p.name ? nearestName(p.name, VOICES.map((v) => v.name)) : -1; if (n >= 0) { d[o.bank] = VOICES[n].k; d[o.sound] = VOICES[n].v; found++; }
  };
  const free = upTo(P.PARTS).filter((i) => !P.isDrumPart(i)); voices.slice(0, free.length).forEach((p, k) => put(p, free[k])); drums.slice(0, 2).forEach((p, k) => put(p, 9 + 16 * k));
  if (list.length) r.mapped.push('Parts: volume, pan, tuning'); else r.approximated.push('The parts stay as they are');
  if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < asked) r.dropped.push(`Sounds of ${asked - found} part(s): no name to go by`);
  if (voices.length > free.length || drums.length > 2) r.dropped.push('Parts beyond thirty, and drum parts beyond two');
  return { data: d, report: tidy(r) };
}

const partSection = (i) => `p${i}`;
const objects = [
  page('parts', {
    icon: '▥', note: `${NOTE} Parts 17 to 32 use the second MIDI port, which this editor opens for each change.`,
    sections: [{ key: 'all', label: 'Parts' }, ...upTo(P.PARTS).map((i) => ({ key: partSection(i), label: P.partTitle(i) }))],
    multi: { tab: 'all', label: 'Parts', count: P.PARTS, section: partSection, partLabel: P.partTitle, on: (i, d) => d[AT[i].rx] !== P.NO_CHANNEL,
      note: 'What you play on a channel sounds on parts 1 to 16. Parts 17 to 32 need a program that opens the second port.',
      columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Sound', params: ['Sound'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Effect', params: ['Effect'] }, { label: 'Send', params: ['Effect send'] }] },
    toCommon, fromCommon,
  }),
  page('master', { icon: '◎', note: NOTE, mainlib: false, sections: [{ key: 'fx', label: 'Effects' }, { key: 'organ', label: 'Organ' }, { key: 'master', label: 'Master' }] }),
  page('drums', {
    icon: '▦', note: `One map for all drum parts. It goes out on channel 10. ${NOTE}`, mainlib: false,
    sections: upTo(11).map((o) => ({ key: P.drumSection(o), label: P.drumGroup(o) })), layout: upTo(11).map((o) => ({ group: P.drumGroup(o), wide: true, rows: PAGES.drums.rows(o) })),
  }),
];

// ---------------------------------------------------------------- monitor, what must not go out
const isUpdate = (raw) => raw[0] === 0xf0 && raw[1] === 0x26 && raw[2] === 0x7b && raw[3] === 0x7e;
const known = (raw) => { const u = new C.Unit(), p = C.parseSx(raw); if (p?.code === 0x12 && p.data[0] >= 16) u.port = 1; return u.handle(raw); };
const wireName = new Map(PAGES.master.wires.map((w) => { const l = PAGES.master.params.filter((p) => p.wire === w); return [w.key, `${l[0].group}: ${l.map((p) => p.label).join(', ')}`]; }));
const partName = new Map(PAGES.parts.wires.filter((w) => w.key.startsWith('0:')).map((w) => { const l = PAGES.parts.params.filter((p) => p.wire === w); return [w.key.slice(2), l.length > 2 ? l[0].group : `${l[0].group}: ${l[0].label}`]; }));
function describe(raw) {
  if (isUpdate(raw)) return `${UNIT} command: STARTS ITS UPDATE PROGRAM`;
  const g = C.parseGs(raw); if (g && wireName.has(`gs${g.lo.toString(16)}`)) return `${UNIT} ${wireName.get(`gs${g.lo.toString(16)}`)} = ${g.v}`;
  const p = C.parseSx(raw); if (!p) return null; const { code, data } = p;
  if (code === 0x0e) return `${UNIT} reset`; if (code === 0x30) return `${UNIT} MIDI port ${(data[0] & 1) + 1}`; if (code === 0x0a) return `${UNIT} scale tuning, ${data[0] === 0x7f ? 'all parts' : P.partTitle(data[0])}`;
  if (code === 0x12) return `${UNIT} ${P.partTitle(data[0])}: channel ${data[1] > 15 ? 'Off' : data[1] + 1}`; if (code === 0x0f) return `${UNIT} ${P.partTitle(data[0])}: ${data[1] ? 'drums' : 'voice'}`;
  const part = partName.get(code === 0x0b ? 'fx' : `x${code}`); if (part) return `${UNIT} ${P.partTitle(data[0])}, ${part} = ${data[1]}`;
  return wireName.has(`x${code}`) ? `${UNIT} ${wireName.get(`x${code}`)} = ${data.join(', ')}` : `${UNIT} message ${code}, unknown`;
}
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x26 && raw[2] === 0x7b;
const neverSend = (raw) => (isUpdate(raw) ? `it stops the ${UNIT} and starts its update program` : null);

function simulate() { const u = new C.Unit(); return { state: u, handle(b) { u.handle(b); return null; } }; }

const def = {
  fromDocs: true, sendOnly: true, identity: false, deviceId: false, sysex: { manufacturer: [0x26] }, minGap: 2,
  coverage: 'Edits all 32 parts with their sounds, the effects, the drawbars, the master settings and the drum map. The SD2 cannot send its settings, so the pages show what was sent. Built from Ketron\'s manual and from reading its OS V4.55, which gave settings that are not in the manual. The OS was not run, and nothing was checked with a unit.',
  gapAfter: (b) => { const p = C.parseSx(b); return p?.code === 0x0e ? 300 : 0; },
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: `The ${UNIT} only receives: nothing comes back.` }),
  linkNeeds: { reply: `a MIDI OUT, which the ${UNIT} does not have` },
  describe, isOwn, isRequest: () => false, recognise: (raw) => isOwn(raw) && known(raw), neverSend, skipOnSend: (raw) => neverSend(raw) ?? (isOwn(raw) && !known(raw) ? 'a setting that the editor does not know' : null),
  libraryItems, simulate, objects,
  midiNotes: [
    'Bank select is controller 0 alone: 0, 1 and 10 are the banks A, B and C, 2 the presets, 4 the live drums, 67 the drawbars.',
    'Controller 30 is the rotor (0 off, 64 slow, 127 fast), 20 to 29 the drawbars. Controllers 84 and 85 are a wah: they move Resonance and "Filter" of Controller 16.',
    'Not in the manual: controllers 80 and 81 choose the reverb and chorus program, and the unit takes many Roland GS messages.',
    'Controller 119 sets every NRPN back: filter, envelope, LFO, FM and drum settings. Pitch, LFO, filter and envelope changes work from 14 to 114.',
    'The manual counts the parts of the controller settings from 1, but the OS counts them from 0, like all others.',
  ],
};
def._test = { ...C, ...P, pagesIn, everything, resetMessages, same };
export default def;
