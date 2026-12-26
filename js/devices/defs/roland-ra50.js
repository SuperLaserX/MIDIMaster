// Roland RA-50: a CM-32L sound board behind an arranger. The arranger passes messages for the sounds on (la() in roland-la-common.js) but no
// answer back, and has its own MIDI settings and program change maps over model 2Dh, which it does send. The meaning of the channel bytes and
// the order of the messages come from its OS (docs/devices/roland-ra50.md).
import { la } from './roland-la-common.js';
import { MT_A, MT_B, MT_R, CM_R, CM_PCM_USE } from './roland-la-fw.js';
import { dt1, rq1, parseDt1, addrToInt } from '../../core/midi/roland.js';

const NAMES = [MT_A.map((n) => (n === 'Honkytonk' ? 'HonkyTonk' : n)), MT_B, [], [...MT_R, ...CM_R]];
/** What the sound board holds after switching on: its own state, then what the arranger sends to it. */
const POWER = {
  tune: 74, system: [0, 3, 4, 4, 4, 10, 4, 4, 6, 0, 0, 0], rhythmLevel: 90, emptyKey: [127, 0, 7, 0],
  parts: [[64, 7, 78], [50, 8, 44], [3, 7, 92, 2], [78, 8, 75], [41, 4, 75], [3, 10, 75], [110, 0], [122, 14]], // tone number, pan, level, bender range
  rhythm: [[35, 0, 7], [36, 0, 7], [37, 10, 6], [38, 1, 7], [39, 11, 8], [40, 5, 6], [41, 4, 11], [42, 6, 6], [43, 4, 11], [44, 29, 6], [45, 3, 8], [46, 7, 6], [47, 3, 8], [48, 2, 3], [49, 8, 6], [50, 2, 3], [51, 9, 8], [54, 22, 9], [56, 12, 7], [60, 18, 2], [61, 19, 4], [62, 13, 8], [63, 14, 9], [64, 15, 10], [65, 16, 7], [66, 17, 5], [67, 20, 2], [68, 21, 2], [69, 27, 9], [70, 24, 4], [71, 26, 9], [72, 25, 9], [73, 28, 10], [75, 23, 12], [76, 30, 7], [77, 31, 7], [78, 32, 7], [79, 33, 7], [80, 34, 7], [81, 35, 7], [82, 36, 7], [83, 37, 7], [84, 38, 7], [85, 39, 7], [86, 40, 7], [87, 41, 7], [88, 42, 7], [89, 43, 7], [90, 44, 7], [91, 45, 7], [92, 46, 7], [93, 47, 7], [94, 48, 7], [95, 49, 7], [96, 50, 7], [97, 51, 7], [98, 52, 7], [99, 53, 7], [100, 54, 7], [101, 55, 7], [102, 56, 7], [103, 57, 7], [104, 58, 7], [105, 59, 7], [106, 60, 7], [107, 61, 7], [108, 62, 7]], // key, rhythm sound, pan
  // after a program change for Lower and Upper the arranger sets the reverb switch, for Upper also the bender range and the assign mode
  program: (ch, set) => { if (ch === 2) set(1, 6, 1); if (ch === 3) { set(2, 4, 2); set(2, 5, 0); set(2, 6, 1); } },
};

const def = la({
  deviceIds: ['roland-mt32', 'roland-cm32l', 'roland-mt100'],
  id: 'roland-ra50', model: 'RA-50', rom: 'mt', deviceId: false, lcd: 0, keyRange: true, power: POWER,
  names: NAMES,
  waves: CM_PCM_USE.map((n, i) => `${i + 1}${n ? ` (${n})` : ''}`),
  prefer: () => 0.6,
  systemNote: 'The RA-50 keeps none of these sounds and settings when it is switched off. Use Send everything after switching it on.',
  partsNote: ' The arranger also sets the parts when you select a style or a tone on the unit; this page does not see that.',
  coverage: 'Edits the tones, patches, eight parts and rhythm setup of the RA-50 (OS 1.02), its MIDI channels and its program change maps. Not covered: styles, user programs, songs. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI connection', value: 'MIDI (SEQ) IN and MIDI (SEQ) OUT', where: 'On the rear panel', need: 'reading the MIDI settings and maps.', required: true, more: 'The unit answers on the pair that the request came from. On the KBD pair it changes the order of the program numbers.' },
  ],
});

// ------------------------------------------------------------------ the arranger: model 2Dh, always device ID 1Fh
export const RA_MODEL = [0x2d];
const DEV = 0x1f, SETUP_AT = 0x10 << 14, MAP_AT = 0x60 << 14;
const isRa = (raw) => raw[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x2d;
const isRq = (raw) => isRa(raw) && raw[4] === 0x11;
const addr = (a) => [a >> 14, (a >> 7) & 127, a & 127];
const write = (a, data) => dt1(RA_MODEL, DEV, addr(a), data);
const parse = (raw) => { const p = isRa(raw) ? parseDt1(raw, RA_MODEL, 3) : null; return p && { at: addrToInt(p.addr), data: p.data }; };

export const GROUPS = ['Arranger Upper', 'Arranger Lower', 'Control', 'Upper', 'Lower', 'Drums', 'Bass', 'Accomp 1', 'Accomp 2', 'Accomp 3', 'Rx 1', 'Rx 2'];
const WAYS = [['Receive', 'What the part takes from MIDI IN.'], ['Transmit', 'What the part sends to MIDI (SEQ) OUT and to the sounds of the unit. Off: the part is silent.'], ['Expansion', 'What the part sends to MIDI (KBD) OUT, for a second sound module.']];
export const SETUP_SIZE = 36, MAP_SIZE = 768, READABLE = 33; // the unit does not send the last group complete
/** The bytes of the factory setup: bits 0-3 channel, 10h control changes, 20h program changes, 40h on. */
const PARTS_ON = [0x73, 0x72, 0x59, 0x71, 0x74, 0x75, 0x76, 0x77, 0x78];
const START = [[0x50, 0x50, 0x7f, 0x73, 0x72, 0x79, ...PARTS_ON.slice(3)], [0x70, 0x70, 0x7f, ...PARTS_ON], [0x70, 0x70, 0x0f, 0x03, 0x02, 0x09, 0x01, 0x04, 0x05, 0x06, 0x07, 0x08]];
export const initSetup = () => Uint8Array.from({ length: SETUP_SIZE }, (_, i) => START[i % 3][Math.floor(i / 3)]);
const onOff = [[0, 'Off'], [1, 'On']], CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const setupParams = GROUPS.flatMap((g, i) => WAYS.flatMap(([way, help], w) => {
  const offset = i * 3 + w, base = { section: `g${i}`, group: way, offset, send: (_v, _ctx, d) => write(SETUP_AT + i * 4 + w, [d[offset]]) };
  const bits = (label, shift, mask, options, more = help) => ({ ...base, key: `${i}.${w}.${label}`, label: `${way} ${label}`, options, help: more, get: (d) => (d[offset] >> shift) & mask, set: (d, v) => { d[offset] = (d[offset] & ~(mask << shift) & 127) | ((v & mask) << shift); } });
  return [bits('Channel', 0, 15, CHANNELS), bits('Switch', 6, 1, onOff), bits('Program Change', 5, 1, onOff, `${help} Program changes pass only when this is on.`), bits('Control Change', 4, 1, onOff, `${help} Controllers pass only when this is on.`)];
}));
const setupMessages = (d) => GROUPS.map((_, i) => write(SETUP_AT + i * 4, Array.from(d.slice(i * 3, i * 3 + 3))));
/** Pieces of the MIDI setup in a message, as [place in our data, value]; the unit's fourth byte of a group has no function. */
const setupBytes = (raw) => { const p = parse(raw); if (!p || p.at < SETUP_AT || p.at >= SETUP_AT + 48) return []; return Array.from(p.data).map((v, k) => [p.at - SETUP_AT + k, v]).filter(([a]) => (a & 3) < 3 && a < 48).map(([a, v]) => [(a >> 2) * 3 + (a & 3), v]); };

export const MAPS = ['Upper', 'Lower', 'Bass', 'Accomp 1', 'Accomp 2', 'Accomp 3'];
const TONES = [...NAMES[0], ...NAMES[1]];
export const initMap = () => Uint8Array.from({ length: MAP_SIZE }, (_, i) => i & 127);
const PROGRAMS = Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]);
// The OS writes several bytes of one message all to the first address and leaves the last one out: one program per message, and a 0 behind it.
const mapWrite = (i, v) => write(MAP_AT + i, [v, 0]);
const mapParams = MAPS.flatMap((m, p) => TONES.map((t, i) => ({
  key: `m${p}.${i}`, section: `m${p}`, group: `Tones ${(i & 0x70) + 1}-${(i | 15) + 1}`, label: `${i + 1} ${t}`, offset: p * 128 + i, options: PROGRAMS, control: 'list',
  help: 'The program change that the expansion output sends for this tone.', send: (v) => mapWrite(p * 128 + i, v),
})));
const mapBytes = (raw) => { const p = parse(raw); if (!p || p.at < MAP_AT || p.at >= MAP_AT + MAP_SIZE) return []; const at = p.at - MAP_AT; return p.data.length === 2 && !p.data[1] ? [[at, p.data[0]]] : Array.from(p.data).map((v, k) => [at + k, v]).filter(([a]) => a < MAP_SIZE); };

// ------------------------------------------------------------------ reading
const setupRequest = () => rq1(RA_MODEL, DEV, addr(SETUP_AT), 44);
const mapRequest = (p) => rq1(RA_MODEL, DEV, addr(MAP_AT + p * 128), 128);
const answers = (bytes, n, from = 0) => (raw) => { const l = bytes(raw); return l.length >= n && l[0][0] === from; };
async function ask(api, bytes, accept) {
  let got = null;
  await api.g.client.request(Uint8Array.from(bytes), { collect: (m, raw) => { const x = raw ?? m.raw; if (!accept(x)) return false; got = x; return true; }, complete: () => !!got, timeout: 2500, quiet: 1500 });
  return got ?? [];
}
const fill = (d, list) => { for (const [a, v] of list) d[a] = v; return d; };

const midi = {
  key: 'midi', page: 'MIDI setup', icon: '⇄', label: 'MIDI setup', mainlib: false, size: SETUP_SIZE, init: initSetup, params: setupParams, cols: 3, sectionLabel: 'Part',
  sections: GROUPS.map((g, i) => ({ key: `g${i}`, label: g })),
  note: 'Channels and switches of each part. The program change and control change switches are not in the MIDI part of the manual. The unit keeps them, but at power off the Transmit settings of the sound parts go back. It cannot send its Rx 2 settings: the page shows what you sent.',
  fetch: async (api) => fill(Uint8Array.from(api.ctx.data.midi ?? initSetup()), setupBytes(await ask(api, setupRequest(), answers(setupBytes, READABLE)))),
  receive: (raw, d) => { const l = setupBytes(raw); return l.length && !isRq(raw) ? fill(Uint8Array.from(d), l) : null; },
  sendAll: { label: 'Send to the RA-50', title: 'Send the settings of all twelve parts', memory: true, build: setupMessages },
  toSyx: (d) => setupMessages(d).flatMap((m) => Array.from(m)),
  fromSyx: (msgs) => { const l = msgs.flatMap(setupBytes); return l.length ? fill(initSetup(), l) : null; },
};
const map = {
  key: 'map', page: 'Expansion programs', icon: '▤', label: 'Program change maps', mainlib: false, size: MAP_SIZE, init: initMap, params: mapParams, cols: 4, sectionLabel: 'Part', fetchOnOpen: true,
  sections: MAPS.map((m, i) => ({ key: `m${i}`, label: m })),
  note: 'For each tone of the RA-50, the program that MIDI (KBD) OUT sends to a second sound module. On MIDI setup, set Expansion Switch and Expansion Program Change to On for the part. The unit keeps the maps.',
  fetch: async (api) => { const d = initMap(); for (let p = 0; p < 6; p++) fill(d, mapBytes(await ask(api, mapRequest(p), answers(mapBytes, 128, p * 128)))); return d; },
  receive: (raw, d) => { const l = mapBytes(raw); return l.length && !isRq(raw) ? fill(Uint8Array.from(d), l) : null; },
  sendAll: { label: 'Send all maps', title: 'One message for each program: about 40 s', memory: true, build: (d) => Array.from(d, (v, i) => mapWrite(i, v)) },
  toSyx: (d) => MAPS.flatMap((_, p) => Array.from(write(MAP_AT + p * 128, Array.from(d.slice(p * 128, p * 128 + 128))))),
  fromSyx: (msgs) => { const l = msgs.flatMap(mapBytes); return l.length ? fill(initMap(), l) : null; },
};

// ------------------------------------------------------------------ demo unit: the arranger as its OS does it, quirks included
function simulator(base) {
  const st = { setup: initSetup(), map: initMap() };
  return Object.assign(Object.create(base), base, {
    arranger: st,
    handle(b) {
      if (!isRa(b)) return base.handle(b);
      if (b[2] !== DEV) return [];
      const a = addrToInt(Array.from(b.slice(5, 8)));
      if (b[4] === 0x12) {
        const p = parse(b); if (!p) return [];
        fill(st.setup, setupBytes(b));
        if (a >= MAP_AT && a < MAP_AT + MAP_SIZE) for (const v of p.data.slice(0, -1)) st.map[a - MAP_AT] = v;
        return [];
      }
      const n = addrToInt(Array.from(b.slice(8, 11)));
      if (a === SETUP_AT) return [write(a, Array.from({ length: Math.min(n, 44) }, (_, i) => ((i & 3) === 3 ? 0 : st.setup[(i >> 2) * 3 + (i & 3)])))];
      if (a >= MAP_AT && a < MAP_AT + MAP_SIZE) return [write(a, Array.from(st.map.slice(a - MAP_AT, a - MAP_AT + Math.min(n, 128))))];
      return [];
    },
  });
}

const libraryItems = (msgs) => {
  const own = (bytes) => msgs.filter((m) => !isRq(m) && bytes(m).length), s = own(setupBytes), m = own(mapBytes);
  return [...def.laItems(msgs.filter((x) => !isRa(x))),
    ...(s.length ? [{ key: 'midi', label: 'MIDI setup', name: 'MIDI setup', object: 'midi', data: midi.fromSyx(s), msgs: s }] : []),
    ...(m.length ? [{ key: 'map', label: 'Program change maps', name: 'Program change maps', object: 'map', data: map.fromSyx(m), msgs: m }] : [])];
};
const step = (label, bytes, accept, extra) => ({ label, bytes: () => bytes, accept, expect: 1, timeout: 2500, quiet: 300, ...extra });
const mapSteps = MAPS.map((m, p) => step(`Program change map ${m}`, mapRequest(p), answers(mapBytes, 128, p * 128), { entry: 'Program change maps' }));
const base = { recognise: def.recognise, isOwn: def.isOwn, isRequest: def.isRequest, describe: def.describe, simulate: def.simulate };
def.laItems = def.libraryItems;
Object.assign(def, {
  libraryItems,
  recognise: (raw) => base.recognise(raw) || (isRa(raw) && !isRq(raw) && setupBytes(raw).length + mapBytes(raw).length > 0),
  isOwn: (raw) => base.isOwn(raw) || isRa(raw), isRequest: (raw) => base.isRequest(raw) || isRq(raw),
  describe: (raw) => { if (!isRa(raw)) return base.describe(raw); const s = setupBytes(raw), m = mapBytes(raw); return isRq(raw) ? 'RA-50 request' : s.length ? `RA-50 MIDI setup, ${GROUPS[Math.floor(s[0][0] / 3)]}` : m.length ? `RA-50 program change map ${MAPS[m[0][0] >> 7]}` : raw[5] === 0x20 ? 'RA-50 text' : null; },
  prefer: (msgs) => (msgs.some(isRa) ? 2 : 0.6),
  requests: [step('MIDI setup', setupRequest(), answers(setupBytes, READABLE)), ...mapSteps],
  fullDump: [step('MIDI setup', setupRequest(), answers(setupBytes, READABLE), { entry: 'MIDI setup' }), ...mapSteps],
  simulate: () => simulator(base.simulate()),
});
for (const o of def.objects) if (o.toCommon && o.sendAll) o.sendAll = { ...o.sendAll, memory: false }; // the sound board keeps nothing at power off
def.objects.push(midi, map);
// "Reset" sends a reset of the whole sound board, after which the arranger's own settings for it are missing
const system = def.objects.find((o) => o.key === 'system');
system.actions = system.actions.filter((a) => !a.label.startsWith('Reset'));
export default def;
