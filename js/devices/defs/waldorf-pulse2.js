// Waldorf Pulse 2, OS 1.20 (ColdFire V1), from its update, checked against the OS run in an emulator
// (tools/waldorf/p2_emu.py). See docs/devices/waldorf-pulse2.md.
//
// SysEx F0 3E 16 <device ID, 7F = all> <function> ... F7:
//   00 hh ll a sound asked for (0-498; 7F 00 = the edit buffer; 40 00 = all)   10 hh ll <128 bytes> <sum> a sound
//   04 the settings asked for   14 <32 bytes> <sum> the settings   20 nn vv one byte of the sound   24 nn vv one setting
//   0A the version asked for, 1A <text> its answer   3A serial number, 3B erase, 70-77 OS update: never sent
// An empty place does not answer: a version request sent after it ends the wait.

import { PARAMS, SETTINGS, SIZE, NAME_AT, RANGES, G, clean, initSound, initSettings } from './waldorf-pulse2-params.js';
import { toCommon, fromCommon, fromPulse, NAME as NAME_FIELD } from './waldorf-pulse2-translate.js';

export const COUNT = 499;
const PER_BANK = 100;
const NAME = 'Pulse 2';
const HDR = [0xf0, 0x3e, 0x16];
const byCc = new Map(PARAMS.filter((p) => p.cc != null).map((p) => [p.cc, p]));
const SETTING_CC = { 7: 30, 10: 31 };

// ------------------------------------------------------------------ messages
/** Everything from 3E on added up, 7 bits. */
export const sum7 = (bytes) => bytes.reduce((a, b) => a + b, 0) & 0x7f;
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x16 && raw[raw.length - 1] === 0xf7;
const LEN = { 0x00: 8, 0x04: 6, 0x0a: 6, 0x10: 137, 0x14: 39, 0x20: 8, 0x24: 8 };
/** The function of a whole message (with a good checksum where it has one), else null. */
export function kindOf(raw) {
  if (!isOurs(raw)) return null;
  const k = raw[4];
  if (k === 0x1a) return k;
  if (raw.length !== LEN[k]) return null;
  if (k !== 0x10 && k !== 0x14) return k;
  const ck = raw[raw.length - 2];
  return ck === 0x7f || ck === sum7(Array.from(raw.slice(1, -2))) ? k : null;
}
const dev = (ctx) => ctx?.deviceId ?? 0x7f;
const wrap = (id, ...data) => { const x = [0x3e, 0x16, id, ...data]; return [0xf0, ...x, sum7(x), 0xf7]; };
const EDIT = 0x7f << 7;
export const msg = {
  ask: (n, ctx) => [...HDR, dev(ctx), 0x00, n >> 7, n & 127, 0xf7],
  askEdit: (ctx) => msg.ask(EDIT, ctx),
  askSettings: (ctx) => [...HDR, dev(ctx), 0x04, 0xf7],
  askVersion: (ctx) => [...HDR, dev(ctx), 0x0a, 0xf7],
  sound: (n, d, ctx) => wrap(dev(ctx), 0x10, n >> 7, n & 127, ...clean(d)),
  toEdit: (d, ctx) => msg.sound(EDIT, d, ctx),
  settings: (d, ctx) => wrap(dev(ctx), 0x14, ...d.slice(0, 32)),
  value: (nn, v, ctx) => [...HDR, dev(ctx), 0x20, nn, v, 0xf7],
  setting: (nn, v, ctx) => [...HDR, dev(ctx), 0x24, nn, v, 0xf7],
};
const isEdit = (raw) => raw[5] === 0x7f;
const placeOf = (raw) => raw[5] << 7 | raw[6];
export const decodeSound = (raw) => clean(raw.slice(7, 7 + SIZE));
export const decodeSettings = (raw) => cleanSettings(raw.slice(5, 37));
const cleanSettings = (d) => {
  const init = initSettings();
  return Uint8Array.from(init, (def, i) => { const p = SETTINGS.find((x) => x.offset === i); const lo = p.min ?? 0; const hi = p.max ?? p.options.at(-1)[0]; return d[i] >= lo && d[i] <= hi ? d[i] : def; });
};
/** A dump message for any device ID: a unit takes only its own ID or 7F, and its ID may have changed since. */
export const sendable = (raw) => ([0x10, 0x14].includes(kindOf(raw)) ? wrap(0x7f, ...raw.slice(4, -2)) : Array.from(raw));
/** A sound dump of the first Pulse (F0 3E 0B), which the unit takes too. */
const isPulse1 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x0b && raw[4] < 2 && raw.length === 77;

/** The channel the unit listens on: its own once read (Omni: the module's), else the module's. */
export function rxChannel(ctx) {
  const g = ctx?.data?.global;
  return g && ctx.loaded?.has?.('global') && g[3] ? g[3] - 1 : ctx?.channel ?? 0;
}
const legacy = (ctx) => !!(ctx?.loaded?.has?.('global') && ctx.data?.global?.[14]);

const nameField = {
  ...NAME_FIELD, send: (d, ctx, before) => Array.from({ length: 14 }, (_, i) => NAME_AT + i).filter((i) => !before || before[i] !== d[i]).map((i) => msg.value(i, d[i], ctx)),
};
const soundName = (d) => nameField.get(d);

// ------------------------------------------------------------------ reading places: an empty one does not answer
/** Ask for several places, then for the version, whose answer ends the wait: {place: data}, empty places left out. */
export function readPlaces(api, places, stop) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive from the Pulse 2.'));
  return new Promise((resolve, reject) => {
    const got = new Map();
    let off = null, timer = null;
    const end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => end(reject, new Error('No reply from the Pulse 2.')), 3000); };
    off = tr.on('sysex', (raw) => {
      const k = kindOf(raw);
      if (k === 0x10 && places.includes(placeOf(raw))) { got.set(placeOf(raw), decodeSound(raw)); arm(); }
      if (k === 0x1a || stop?.()) end(resolve, got);
    });
    arm();
    try { for (const n of places) api.send(msg.ask(n, api.ctx)); api.send(msg.askVersion(api.ctx)); } catch (e) { end(reject, e); }
  });
}
const countOf = (bank) => Math.min(PER_BANK, COUNT - bank * PER_BANK);
const BLOCK = 10;
const slotName = (bank, i) => String(bank * PER_BANK + i + 1);

// ------------------------------------------------------------------ demo mode: a Pulse 2 in memory
const DEMO = [
  ['SAW BASS', 3, { 0: 1, 6: 1, 9: 70, 11: 90, 42: 40, 43: 30, 44: 100, 25: 45, 26: 20 }], ['SOFT PAD', 9, { 0: 8, 30: 70, 33: 80, 42: 62, 18: 40 }], ['SYNC LEAD', 7, { 0: 0, 6: 1, 8: 71, 11: 110, 16: 1, 54: 6, 55: 96, 56: 2 }],
  ['SQUARE KEYS', 6, { 1: 64, 32: 60, 42: 80 }], ['ARP STEPS', 1, { 0: 1, 36: 1, 37: 2, 39: 12, 91: 0x30, 93: 0x33, 95: 0x06, 98: 0x72, 101: 0x11 }], ['UNISON WIDE', 7, { 0: 4, 78: 40, 5: 100 }], ['NOISE SWEEP', 5, { 5: 0, 51: 110, 43: 90, 60: 1, 61: 100, 62: 10 }], ['PLUCK', 16, { 0: 2, 31: 30, 32: 0, 42: 30, 44: 110 }],
];
export function simulate() {
  const make = (n) => { const [name, cls, set] = DEMO[n % DEMO.length]; const d = initSound(); for (const [i, v] of Object.entries(set)) d[i] = v; d[127] = cls; d[42] = Math.min(127, d[42] + (n >> 3) * 3); nameField.set(d, n < 8 ? name : `${name} ${(n >> 3) + 1}`); return d; };
  const st = { mem: Array.from({ length: COUNT }, (_, i) => (i < 72 ? make(i) : null)), edit: make(0), global: initSettings(), current: 0, bank: 0 };
  const at = (n, ctx) => msg.sound(n, st.mem[n], ctx);
  return {
    state: st,
    handle(m) {
      const s = m[0] & 0xf0;
      if (m[0] < 0xf0) {
        if (st.global[3] && st.global[3] - 1 !== (m[0] & 15)) return [];
        if (s === 0xc0 && m[1] < 100) { st.current = st.bank * 100 + m[1]; st.edit = Uint8Array.from(st.mem[st.current] || initSound()); }
        if (s === 0xb0) {
          const cc = st.global[14] ? { 32: 70, 33: 71, 10: 59 }[m[1]] ?? m[1] : m[1];
          const p = byCc.get(cc);
          if (p) st.edit[p.offset] = Math.max(RANGES[p.offset][0], Math.min(RANGES[p.offset][1], m[2]));
          else if (cc === 32) st.bank = m[2] % 5;
          else if (SETTING_CC[cc]) st.global[SETTING_CC[cc]] = m[2];
        }
        return [];
      }
      if (m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, st.global[4], 6, 2, 0x3e, 0x16, 0, 0, 0, 0x31, 0x30, 1, 0x1a, 0xf7]];
      if (isPulse1(m)) { const d = fromPulse(m.slice(6, 75)).data; nameField.set(d, `PULSE${String(m[5] + 1).padStart(2, '0')}`); if (m[4]) st.mem[m[5]] = d; else st.edit = d; return []; }
      if (!isOurs(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
      if (m[3] !== 0x7f && m[3] !== st.global[4]) return [];
      const ctx = { deviceId: st.global[4] };
      switch (kindOf(m)) {
        case 0x00:
          if (isEdit(m)) return [msg.toEdit(st.edit, ctx)];
          if (m[5] === 0x40) return st.mem.flatMap((d, n) => (d ? [at(n, ctx)] : []));
          return st.mem[placeOf(m)] ? [at(placeOf(m), ctx)] : [];
        case 0x04: return [msg.settings(st.global, ctx)];
        case 0x0a: return [[...HDR, st.global[4], 0x1a, ...Array.from('DEMO  1.20', (c) => c.charCodeAt(0)), 0, 0xf7]];
        case 0x10: if (isEdit(m)) st.edit = decodeSound(m); else if (placeOf(m) < COUNT) st.mem[placeOf(m)] = decodeSound(m); return [];
        case 0x14: st.global = decodeSettings(m); return [];
        case 0x20: { const [lo, hi] = RANGES[m[5]]; st.edit[m[5]] = Math.max(lo, Math.min(hi, m[6])); return []; }
        case 0x24: { const p = SETTINGS.find((x) => x.offset === m[5]); if (p) st.global[m[5]] = Math.max(p.min ?? 0, Math.min(p.max ?? p.options.at(-1)[0], m[6])); return []; }
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ the definition
const DANGER = { 0x3a: 'the serial number', 0x3b: 'a message that erases the memory' };
const neverSend = (raw) => {
  if (!isOurs(raw)) return null;
  if (raw[4] >= 0x70) return 'an OS update message for the Pulse 2';
  return DANGER[raw[4]] ? `${DANGER[raw[4]]} of the Pulse 2` : null;
};
const labelOf = (raw) => {
  const k = kindOf(raw);
  if (k === 0x10) return isEdit(raw) ? 'Edit buffer' : `Sound ${placeOf(raw) + 1}`;
  return { 0x14: 'Settings', 0x1a: 'version', 0x20: 'sound value', 0x24: 'setting', 0x00: isEdit(raw) ? 'request: edit buffer' : raw[5] === 0x40 ? 'request: all sounds' : `request: sound ${placeOf(raw) + 1}`, 0x04: 'request: settings', 0x0a: 'request: version' }[k] || null;
};
const par = (offset) => PARAMS.find((p) => p.offset === offset);
const col = (i) => (kind) => PARAMS.find((p) => p.key === `${kind}${i + 1}`);
const each = (kind) => Array.from({ length: 16 }, (_, i) => col(i)(kind));
const modRows = Array.from({ length: 8 }, (_, n) => ({ label: `Mod ${n + 1}`, keys: [0, 1, 2].map((k) => par(54 + 3 * n + k).key) }));
const one = (steps) => (raw) => steps.includes(placeOf(raw));

export default {
  coverage: 'Edits every value of a Pulse 2 sound (three oscillators, mixer, filter, drive, envelopes, LFOs, eight modulations, arpeggiator with its 16 steps, name and category) and the settings, reads and stores the 499 sounds, for OS 1.20. Sounds of the first Pulse are converted.',
  sysex: { manufacturer: [0x3e], model: 0x16, deviceIdDefault: 0x7f },
  identity: (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x3e && raw[6] === 0x16,
  minGap: 20,
  // a sound into memory: the processor stands still while it erases and writes a flash page (up to 42 ms), and MIDI
  // coming in on DIN then is lost
  gapAfter: (m) => ((isOurs(m) && m[4] === 0x10 && !isEdit(m)) || (isPulse1(m) && m[4] === 1) ? 120 : 0),
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'OMNI, or the channel chosen here', where: 'Global page', need: 'program changes and Play.' },
    { name: 'TX PARAMETER', value: 'CC+SYS', where: 'Global page', need: 'the editor to follow the unit\'s knobs.' },
  ],
  recognise: (raw) => [0x10, 0x14].includes(kindOf(raw)),
  isOwn: isOurs,
  isRequest: (raw) => [0x00, 0x04, 0x0a].includes(kindOf(raw)),
  neverSend, skipOnSend: neverSend,
  describe: (raw) => (!isOurs(raw) ? null : raw[4] >= 0x70 ? `${NAME} OS update` : `${NAME} ${labelOf(raw) || 'message (damaged)'}`),
  simulate,
  libraryItems: (msgs) => msgs.filter(isOurs).map((m, i) => {
    const k = kindOf(m);
    const item = { key: String(i), label: labelOf(m) || `Message ${i + 1} (${m[4] >= 0x70 ? 'OS update' : 'damaged'})`, name: '', msgs: [Uint8Array.from(sendable(m))] };
    if (k === 0x10) { const data = decodeSound(m); return { ...item, name: soundName(data), object: 'sound', data }; }
    return k === 0x14 ? { ...item, object: 'global' } : item;
  }),
  sendQuestion: (msgs) => {
    const n = new Set(msgs.filter((m) => kindOf(m) === 0x10 && !isEdit(m)).map(placeOf));
    return n.size ? { title: 'Store', ok: 'Send', text: `This replaces ${n.size === 1 ? `sound ${[...n][0] + 1}` : `${n.size} sounds`} in the unit's memory.`, more: 'Save the unit\'s own sounds first: Complete dump.' } : null;
  },
  objects: [
    {
      key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, autoLoad: true,
      init: initSound, params: PARAMS, sections: [{ key: 'sound', label: 'Sound' }, { key: 'mod', label: 'Modulation' }, { key: 'arp', label: 'Arpeggiator' }], cols: 3, name: soundName, nameField,
      request: (ctx) => msg.askEdit(ctx), match: (raw) => kindOf(raw) === 0x10 && isEdit(raw), decode: decodeSound,
      layout: [
        { group: 'Sound' }, { group: G.O1 }, { group: G.O2 }, { group: G.O3 }, { group: G.UNI }, { group: G.MIX }, { group: G.VCF }, { group: G.AMP },
        { group: G.ENVF }, { group: G.ENVA }, { group: 'LFO 1' }, { group: 'LFO 2' }, { group: G.GLIDE },
        { group: G.MOD, rows: modRows, wide: true }, { group: G.ARP, wide: true }, { group: G.STEPS, wide: true },
      ],
      groupInfo: {
        [G.STEPS]: {
          wide: true, note: 'Even plays in the first, third... pass, Odd in the others. 1st plays the first note, Reset starts the arpeggio again. Oct+: an octave higher.',
          pattern: ({ data }) => ({
            length: 16, end: data[106] + 1, stepLabel: (i) => String(i + 1),
            lanes: [
              { label: 'Step', kind: 'bar', min: 0, max: 8, zero: 0, names: ['Off', 'Soft', 'Norm', 'Hard', 'Even', 'Odd', 'Oct+', '1st', 'Rst'], steps: each('event') },
              { label: 'Length', kind: 'bar', min: 0, max: 3, zero: 0, names: ['25%', '50%', '75%', '100%'], steps: each('length'), height: 48 },
              { label: 'Glide', kind: 'bar', min: 0, max: 1, zero: 0, names: ['', 'On'], steps: each('glide'), height: 24 },
            ],
          }),
        },
      },
      note: 'Changes are heard at once; use Store to keep them.',
      sendParam: (p, _v, d, ctx) => msg.value(p.offset, d[p.offset], ctx),
      sendAll: { label: 'Send to the Pulse 2', title: 'Send the whole sound to the edit buffer (heard at once, not stored)', build: msg.toEdit },
      toSyx: msg.toEdit,
      fromSyx: (msgs) => {
        const m = msgs.find((r) => kindOf(r) === 0x10);
        if (m) return decodeSound(m);
        const old = msgs.find(isPulse1);
        return old ? fromPulse(old.slice(6, 75)).data : null;
      },
      // the unit's knobs send controllers or SysEx (TX PARAMETER), its Dump sound the whole sound
      receive: (raw, d, ctx) => {
        const k = kindOf(raw);
        if (k === 0x10 && isEdit(raw)) return decodeSound(raw);
        const o = Uint8Array.from(d);
        if (k === 0x20) { o[raw[5]] = raw[6]; return clean(o); }
        if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== rxChannel(ctx)) return null;
        const p = byCc.get(raw[1]);
        if (!p) return null;
        const [lo, hi] = RANGES[p.offset];
        o[p.offset] = Math.max(lo, Math.min(hi, raw[2]));
        return o;
      },
      actions: [{ label: 'Init', title: 'Start from the unit\'s own basic sound (not sent until you change something or press Send)', run: (api) => api.setData(initSound()) }],
      slots: {
        label: 'Sounds', banks: Array.from({ length: 5 }, (_, b) => [b, `${b * 100 + 1}-${b * 100 + countOf(b)}`]), count: countOf, slotLabel: slotName, name: soundName, writable: () => true,
        note: () => 'Store replaces the sound at that place. The unit numbers its places 1 to 499; 500 makes a random sound.',
        // with P1 Legacy on, CC 32 would change the sound instead of the bank
        recall: (bank, i, ctx) => { const c = rxChannel(ctx); return [...(legacy(ctx) ? [] : [[0xb0 | c, 0, 0], [0xb0 | c, 32, bank]]), [0xc0 | c, i]]; },
        fetch: async (api, bank, i) => {
          const n = bank * PER_BANK + i;
          const d = (await readPlaces(api, [n])).get(n) || initSound(); // what the unit itself plays at an empty place
          api.send(msg.toEdit(d, api.ctx)); // so that the unit plays what the editor shows
          return d;
        },
        scanBank: async (api, bank, onName, stop) => {
          for (let i = 0; i < countOf(bank) && !stop?.(); i += BLOCK) {
            const list = Array.from({ length: Math.min(BLOCK, countOf(bank) - i) }, (_, k) => bank * PER_BANK + i + k);
            const got = await readPlaces(api, list, stop);
            for (const n of list) onName(n % PER_BANK, got.has(n) ? soundName(got.get(n)) : '(empty)');
          }
        },
        store: (bank, i, ctx, d) => msg.sound(bank * PER_BANK + i, d, ctx),
      },
      generator: { exclude: ['p52', 'p36'] },
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Settings', size: 32, autoLoad: true, cols: 2,
      init: initSettings, params: SETTINGS,
      request: (ctx) => msg.askSettings(ctx), match: (raw) => kindOf(raw) === 0x14, decode: decodeSettings,
      layout: [{ group: 'MIDI' }, { group: 'Sending' }, { group: 'Sound' }, { group: 'CV and Gate' }, { group: 'Stack' }],
      note: 'Changes work at once, but the unit forgets them at power-off. To keep them, change any setting on its own Global page afterwards: it should then store them all.',
      sendParam: (p, _v, d, ctx) => msg.setting(p.offset, d[p.offset], ctx),
      sendAll: { label: 'Send to the Pulse 2', title: 'Send all settings', build: msg.settings },
      toSyx: msg.settings,
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 0x14); return m ? decodeSettings(m) : null; },
      receive: (raw, d, ctx) => {
        const k = kindOf(raw);
        if (k === 0x14) return decodeSettings(raw);
        const at = k === 0x24 ? raw[5] : (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === rxChannel(ctx) ? SETTING_CC[raw[1]] : undefined;
        if (at === undefined || at > 31) return null;
        const o = Uint8Array.from(d); o[at] = k === 0x24 ? raw[6] : raw[2];
        return cleanSettings(o);
      },
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => msg.askEdit(ctx) },
    { label: 'Settings', bytes: (ctx) => msg.askSettings(ctx) },
  ],
  fullDump: [
    ...Array.from({ length: Math.ceil(COUNT / BLOCK) }, (_, b) => {
      const list = Array.from({ length: Math.min(BLOCK, COUNT - b * BLOCK) }, (_, k) => b * BLOCK + k);
      const bank = Math.floor(list[0] / PER_BANK);
      const entry = `Sounds ${bank * PER_BANK + 1}-${bank * PER_BANK + countOf(bank)}`;
      return { label: `Sounds ${list[0] + 1}-${list.at(-1) + 1}`, entry, group: entry, expect: BLOCK + 1, timeout: 3000, seconds: 0.6, silentOk: true,
        bytes: (ctx) => [...list.map((n) => msg.ask(n, ctx)), msg.askVersion(ctx)], accept: (raw) => kindOf(raw) === 0x10 && !isEdit(raw) && one(list)(raw), end: (raw) => kindOf(raw) === 0x1a };
    }),
    { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === 0x14 },
  ],
  afterFullDump: async ({ results }) => { for (const r of results) r.messages = (r.messages || []).map((m) => Uint8Array.from(sendable(m))); },
};

export const _test = { byCc, isPulse1 };
