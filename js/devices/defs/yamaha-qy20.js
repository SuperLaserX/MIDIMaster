// Yamaha QY20 (1.70 of 1992, 1.A0 of 1993): a small sequencer with a tone generator of 28 notes. It answers no message: it sends its
// songs and patterns when its Bulk Dump is started on the unit, and takes them back. The editor sends for each MIDI channel:
//   Cn pp                 voice 0-99 or drum kit 100-107, while its Pgc Mode is Normal
//   Bn 07, 0A             volume, pan (16 places)
// and songs, patterns or all of its memory (yamaha-qy20-song.js). Read out of its operating system: docs/devices/yamaha-qy20.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { VOICES, KITS, GM_VOICES, GM_KITS } from './yamaha-qy20-names.js';
import { typeOf } from './yamaha-qy20-song.js';

const FAMILY = 'yamaha-qy20', CHANNELS = 16, REC = 3, SIZE = CHANNELS * REC, DRUMS = 9, KIT = 100, CENTER = 8;
export const F = { voice: 0, volume: 1, pan: 2 };
export const at = (i, f = 0) => i * REC + f;
const num3 = (n) => String(n + 1).padStart(3, '0'), lim = (v, a, b) => Math.max(a, Math.min(b, v));
const KIT_OPTIONS = KITS.map((n, i) => [KIT + i, `Dr${i + 1} ${n}`]);
export const voiceOptions = [...VOICES.map((n, i) => [i, `${num3(i)} ${n}`]), ...KIT_OPTIONS];
export const voiceName = (v) => (v < KIT ? VOICES[v] : KITS[v - KIT]) ?? 'Off';
export const PANS = [...Array.from({ length: 7 }, (_, i) => [i, `Left ${7 - i}`]), [7, 'Center (7)'], [CENTER, 'Center'], ...Array.from({ length: 7 }, (_, i) => [CENTER + 1 + i, `Right ${i + 1}`])];
/** Its own tables: the voice or kit for a General MIDI program, null for none. */
export const gmVoice = (p, drums = false) => { if (drums) return KIT + GM_KITS.filter(([n]) => n <= p).at(-1)[1]; const v = GM_VOICES[p]; return v < KIT ? v : null; };

export const PARAMS = Array.from({ length: CHANNELS }, (_, i) => {
  const o = at(i), drum = i === DRUMS;
  return [
    { key: 'voice', label: drum ? 'Drum kit' : 'Voice', offset: o + F.voice, options: drum ? KIT_OPTIONS : voiceOptions, min: drum ? KIT : 0, max: KIT + 7, help: 'As a program change. The Pgc Mode of the QY20 has to be Normal' },
    { key: 'volume', label: 'Volume', offset: o + F.volume, max: 127, help: 'CC 7' },
    { key: 'pan', label: 'Pan', offset: o + F.pan, options: PANS, max: 15, help: 'CC 10. Its display has two places for the center' },
  ].map((p) => ({ ...p, what: p.key, key: `${p.key}${i + 1}`, ch: i, size: 1, min: p.min ?? 0, group: 'Channel', section: `ch${i + 1}` }));
}).flat();
/** As its reset sets the channels. */
export function init() { const d = new Uint8Array(SIZE); for (let i = 0; i < CHANNELS; i++) d.set([i === DRUMS ? KIT : 0, 100, CENTER], at(i)); return d; }
/** The message of one setting. */
export function paramMsgs(p, d) {
  const v = d[p.offset], i = p.ch;
  return [p.what === 'voice' ? [0xc0 | i, v] : [0xb0 | i, p.what === 'volume' ? 7 : 10, p.what === 'volume' ? v : v * 8]];
}
export const allMsgs = (d) => PARAMS.flatMap((p) => paramMsgs(p, d));

/** A text why a message is never sent, or null. */
export function neverSend(raw) {
  if (raw[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x18) return raw[5] === 1 ? 'a message that makes the QY20 send its display' : 'a message that starts the QY20\'s test program, which can clear its memory';
  return null;
}

// ------------------------------------------------------------------ Head Library
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const BY_NAME = new Map(VOICES.map((n, i) => [norm(n), i]));
export function toCommon(d) {
  const parts = Array.from({ length: CHANNELS }, (_, i) => {
    const o = at(i), v = d[o + F.voice], rhythm = v >= KIT, gm = rhythm ? GM_KITS.find(([, k]) => k === v - KIT)?.[0] : GM_VOICES.indexOf(v);
    return { label: `Channel ${i + 1}`, on: true, channel: i, rhythm, name: voiceName(v), ...(gm >= 0 ? { program: { number: gm } } : {}), level: d[o + F.volume] / 127, pan: lim((d[o + F.pan] - CENTER) / 7, -1, 1) };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, data: toBase64(d), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === SIZE ? base : init()), r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.data) { r.mapped.push('all settings (same model)'); return { data: fromBase64(c.extra.data), report: r }; }
  (c?.parts || []).forEach((p, k) => {
    if (!p) return;
    const i = Number.isInteger(p.channel) ? p.channel : k, o = at(i), prog = !p.program?.bank && Number.isInteger(p.program?.number) ? p.program.number & 127 : null;
    if (i < 0 || i >= CHANNELS) { r.dropped.push(`Part ${k + 1}: the QY20 has 16 channels`); return; }
    if (i === DRUMS && !p.rhythm) { r.dropped.push('Channel 10: channel 10 plays drums only'); return; }
    const kit = p.rhythm ? KITS.findIndex((n) => norm(p.name).startsWith(norm(n))) : -1, voice = kit >= 0 ? KIT + kit : p.rhythm ? gmVoice(prog ?? 0, true) : BY_NAME.get(norm(p.name)) ?? (prog === null ? null : gmVoice(prog));
    if (voice === null) r.dropped.push(`channel ${i + 1}: the sound ${p.name || ''}`.trimEnd()); else d[o] = voice;
    if (p.on === false) { d[o + F.volume] = 0; r.approximated.push(`channel ${i + 1} off: volume 0`); } else if (Number.isFinite(p.level)) d[o + F.volume] = Math.round(lim(p.level, 0, 1) * 127);
    if (Number.isFinite(p.pan)) d[o + F.pan] = Math.round(lim(p.pan, -1, 1) * 7) + CENTER;
    r.mapped.push(`channel ${i + 1}: volume, pan${voice === null ? '' : ', sound'}`);
  });
  return { data: d, report: tidy(r) };
}

const mix = {
  key: 'channels', page: 'Channels', icon: '⇶', label: 'Channels', size: SIZE, cols: 3, init, params: PARAMS, name: () => '', generator: false,
  sections: [{ key: 'all', label: 'All channels' }, ...Array.from({ length: CHANNELS }, (_, i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}${i === DRUMS ? ' (drums)' : ''}` }))],
  multi: {
    tab: 'all', label: 'Channels', count: CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, drumPart: (i) => i === DRUMS,
    columns: [{ label: 'Voice', params: ['Voice', 'Drum kit'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }],
  },
  note: 'The QY20 does not send these settings: the page starts from the values after a reset and shows what was last sent from here.',
  sendParam: (p, _v, d) => paramMsgs(p, d),
  sendAll: { memory: true, label: 'Send to QY20', title: 'All 16 channels. Tracks 1-4 play on channels 1-4: their voice, volume and pan belong to the song the QY20 shows', build: allMsgs },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ demo mode
export function simulate() {
  const st = { data: init(), dumps: [] };
  return {
    state: st,
    handle(b) {
      const i = b[0] & 15, s = b[0] & 0xf0, o = at(i);
      if (typeOf(b)) st.dumps.push(Uint8Array.from(b));
      else if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 9) st.data.set(init());
      else if (s === 0xc0 && b[1] < KIT + KITS.length) st.data[o] = b[1];
      else if (s === 0xb0 && b[1] === 7) st.data[o + F.volume] = b[2]; else if (s === 0xb0 && b[1] === 10) st.data[o + F.pan] = b[2] >> 3;
      return [];
    },
  };
}

/** Songs and patterns, loaded when the page opens. */
const MEMORY_PAGE = {
  key: 'memory', label: 'Songs and patterns', icon: '♫',
  view(root, g) {
    let page = null, gone = false;
    import('./yamaha-qy20-ui.js').then((m) => { if (!gone) page = m.memoryPage(root, g); }).catch((err) => g.error(err, 'Opening Songs and patterns'));
    return { destroy() { gone = true; page?.destroy?.(); } };
  },
};
const def = {
  coverage: 'Takes the songs, patterns and settings that the QY20 sends with its Bulk Dump, shows, names and saves them, and sends them back one by one or all together. Song tracks go out as a MIDI file, and a MIDI file comes in as a song with its time signatures and chords. Sets voice, volume and pan of the 16 channels. Checked with its own OS in an emulator, not with a real QY20.',
  deviceId: false, identity: false,
  link: ({ input = '', output = '' } = {}) => ({ key: 'din', label: `MIDI IN and OUT ("${input}", "${output}")`, short: 'MIDI', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: 'The QY20 answers no message. It sends songs and patterns when you start Bulk Dump on the unit.' }),
  linkNeeds: { reply: 'answers, which the QY20 does not give' },
  unitSetup: [
    { name: 'Device No.', value: 'All', where: 'Utility, System page', need: 'taking songs and patterns.', more: 'It also takes them as device 1, the number the editor sends. With Off or another number it shows "Device# off" or "Device# Mismatch".' },
    { name: 'Pgc Mode', value: 'Normal', where: 'Utility, System page', need: 'the voices of the Channels page.', more: 'With GM the QY20 takes the program numbers of General MIDI, and other voices play.' },
  ],
  describe: (raw) => { const t = typeOf(raw); return t && `QY20 ${{ SQ: 'song: name, voices, tempo', QY: 'song: tracks', AS: 'all songs', PT: 'pattern', AP: 'all patterns', SS: 'all songs, patterns and settings' }[t]}`; },
  simulate, neverSend,
  gapAfter: (raw) => (raw[0] !== 0xf0 ? 0 : typeOf(raw) ? 1000 : 40),
  objects: [mix], pages: [MEMORY_PAGE],
  midiNotes: [
    'Notes with velocity, pitch bend, CC 1 modulation, 7 volume, 10 pan, 11 expression, 64 sustain, 98-101 with 6 and 38 for RPN and NRPN, 120 and 121. Pressure has no effect.',
    'Programs 1-100 are its voices, 101-108 its drum kits, higher numbers do nothing. With Pgc Mode GM it takes General MIDI numbers.',
    'F0 7E 7F 09 01 F7 (GM on) sets Pgc Mode to GM, F0 7E 7F 09 02 F7 (GM off) to Normal. Both reset the channels.',
  ],
};
def._test = { simulate, allMsgs, toCommon, fromCommon };
export default def;
