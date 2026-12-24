// Yamaha QY300 (ROM 1.10, 1994): a sequencer with a General MIDI tone generator. It never answers a message, so the editor only sends:
//   Cn pp                      voice (bank 0 only); on channel 10 a drum kit
//   Bn 07, 0B, 0A, 5B          volume, expression, pan (16 places), reverb depth (0-8)
//   Bn 65 0, 64 n, 06, 26      RPN 0 bend range 0-24, 1 fine tune -100..99 cents, 2 coarse tune -24..24; not on channel 10
//   F0 7F 7F 04 01 ll mm F7    master volume       F0 43 1n 27 30 00 00 mm ll 00 F7   master tune (kept)
// and a song in the form of the QY20 (yamaha-qy300-song.js). Read out of its operating system: docs/devices/yamaha-qy300.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { isSong } from './yamaha-qy300-song.js';

const FAMILY = 'yamaha-qy300', CHANNELS = 16, REC = 8, MASTER = CHANNELS * REC, TUNE = MASTER + 1, SIZE = TUNE + 1, DRUMS = 9;
export const F = { voice: 0, volume: 1, expression: 2, pan: 3, reverb: 4, bend: 5, coarse: 6, fine: 7 };
export const at = (i, f = 0) => i * REC + f;
/** The names on its Voice screen. */
export const VOICES = 'GrandPno|BritePno|E.Grand|HnkyTonk|E.Piano1|E.Piano2|Harpsi.|Clavi.|Celesta|Glocken|MusicBox|Vibes|Marimba|Xylophon|TubulBel|Dulcimer|DrawOrgn|PercOrgn|RockOrgn|ChrchOrg|ReedOrgn|Acordion|Harmnica|TangoAcd|NylonGtr|SteelGtr|Jazz Gtr|CleanGtr|Mute.Gtr|Ovrdrive|Dist.Gtr|GtrHarmo|Aco.Bass|FngrBass|PickBass|Fretless|SlapBas1|SlapBas2|SynBass1|SynBass2|Violin|Viola|Cello|ContraBs|Trem.Str|Pizz.Str|Harp|Timpani|Strings1|Strings2|Syn.Str1|Syn.Str2|ChoirAah|VoiceOoh|SynVoice|Orch.Hit|Trumpet|Trombone|Tuba|Mute.Trp|Fr.Horn|BrasSect|SynBras1|SynBras2|SprnoSax|Alto Sax|TenorSax|Bari.Sax|Oboe|Eng.Horn|Bassoon|Clarinet|Piccolo|Flute|Recorder|PanFlute|Bottle|Shakhchi|Whistle|Ocarina|SquareLd|Saw.Lead|CaliopLd|Chiff Ld|CharanLd|Voice Ld|Fifth Ld|Bass &Ld|NewAgePd|Warm Pad|PolySyPd|ChoirPad|BowedPad|MetalPad|Halo Pad|SweepPad|Rain|SoundTrk|Crystal|Atmosphr|Bright|Goblins|Echoes|SF|Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai|TnklBell|Agogo|SteelDrm|WoodBlok|TaikoDrm|MelodTom|Syn.Drum|RevCymbl|FretNoiz|BrthNoiz|Seashore|Tweet|Telphone|Helicptr|Applause|Gunshot'.split('|');
export const KITS = [[0, 'Standard'], [8, 'Room'], [16, 'Rock'], [24, 'Electronic'], [25, 'Analog'], [32, 'Jazz'], [40, 'Brush'], [48, 'Classic']];
const num3 = (n) => String(n + 1).padStart(3, '0'), lim = (v, a, b) => Math.max(a, Math.min(b, v)), signed = (v) => (v > 0 ? `+${v}` : String(v));
export const voiceOptions = VOICES.map((n, i) => [i, `${num3(i)} ${n}`]);
const KIT_OPTIONS = KITS.map(([n, s]) => [n, `${num3(n)} ${s}`]);
const CENTER = 8, PANS = [...Array.from({ length: 7 }, (_, i) => [i, `Left ${7 - i}`]), [CENTER, 'Center'], ...Array.from({ length: 7 }, (_, i) => [CENTER + 1 + i, `Right ${i + 1}`])];
/** The lowest controller value of each of the nine reverb depths. */
const DEPTHS = [0, 15, 29, 43, 57, 72, 86, 100, 114];

const part = (i) => {
  const o = at(i), drum = i === DRUMS, shift = (f, zero) => ({ get: (d) => d[o + f] - zero, set: (d, v) => { d[o + f] = v + zero; }, format: signed });
  return [
    { key: 'voice', label: drum ? 'Drum kit' : 'Voice', offset: o + F.voice, options: drum ? KIT_OPTIONS : voiceOptions },
    { key: 'volume', label: 'Volume', offset: o + F.volume, help: 'CC 7' },
    { key: 'expression', label: 'Expression', offset: o + F.expression, help: 'CC 11: multiplied with the volume. Not kept in the song' },
    { key: 'pan', label: 'Pan', offset: o + F.pan, options: PANS, help: 'CC 10' },
    { key: 'reverb', label: 'Reverb depth', offset: o + F.reverb, max: 8, help: 'CC 91, in nine steps. The reverb type is set on the QY300 (Effect)' },
    ...(drum ? [] : [ // channel 10 takes no RPN
      { key: 'bend', label: 'Bend range', offset: o + F.bend, max: 24, help: 'In semitones' },
      { key: 'coarse', label: 'Transpose', offset: o + F.coarse, min: -24, max: 24, ...shift(F.coarse, 64), help: 'In semitones' },
      { key: 'fine', label: 'Fine tune', offset: o + F.fine, min: -100, max: 99, ...shift(F.fine, 100), help: 'In cents' },
    ]),
  ].map((p) => ({ ...p, what: p.key, key: `${p.key}${i + 1}`, ch: i, size: 1, min: p.min ?? 0, max: p.max ?? (p.options ? Math.max(...p.options.map((x) => x[0])) : 127), group: 'Channel', section: `ch${i + 1}` }));
};
export const PARAMS = [
  { key: 'master', what: 'master', label: 'Master volume', group: 'QY300', section: 'main', offset: MASTER, size: 1, min: 0, max: 127, help: 'Goes back to 127 when the QY300 shows another song or page of styles' },
  { key: 'tune', what: 'tune', label: 'Master tune', group: 'QY300', section: 'main', offset: TUNE, size: 1, min: -99, max: 99, get: (d) => d[TUNE] - 99, set: (d, v) => { d[TUNE] = v + 99; }, format: signed, help: 'As on its System page. The QY300 keeps it' },
  ...Array.from({ length: CHANNELS }, (_, i) => part(i)).flat(),
];
/** As an empty song and "GM on" set it. */
export function init() {
  const d = new Uint8Array(SIZE); d[MASTER] = 127; d[TUNE] = 99;
  for (let i = 0; i < CHANNELS; i++) d.set([0, 100, 127, CENTER, 4, 2, 64, 100], at(i));
  return d;
}

// ------------------------------------------------------------------ messages
const cc = (i, n, v) => [0xb0 | i, n, v];
const rpn = (i, n, ...data) => [cc(i, 101, 0), cc(i, 100, n), ...data.map((v, k) => cc(i, k ? 38 : 6, v)), cc(i, 101, 127), cc(i, 100, 127)];
export const masterVolume = (v) => [0xf0, 0x7f, 0x7f, 4, 1, 0, v, 0xf7];
/** The unit keeps (nn * 200 >> 8) - 1 of the two nibbles, at least 0. */
export function masterTune(stored) { const n = Math.min(255, Math.ceil(((stored + 1) * 256) / 200)); return [0xf0, 0x43, 0x10, 0x27, 0x30, 0, 0, n >> 4, n & 15, 0, 0xf7]; }
/** The messages of one setting. */
export function paramMsgs(p, d) {
  const i = p.ch, v = d[p.offset];
  switch (p.what) {
    case 'master': return [masterVolume(v)];
    case 'tune': return [masterTune(v)];
    case 'voice': return i === DRUMS ? [[0xc0 | i, v]] : [cc(i, 0, 0), [0xc0 | i, v]];
    case 'volume': return [cc(i, 7, v)];
    case 'expression': return [cc(i, 11, v)];
    case 'pan': return [cc(i, 10, v * 8)];
    case 'reverb': return [cc(i, 91, DEPTHS[Math.min(v, 8)])];
    case 'bend': return rpn(i, 0, v, 0);
    case 'coarse': return rpn(i, 2, v, 0);
    case 'fine': { const c = v - 100, n = 8192 + Math.sign(c) * Math.ceil((Math.abs(c) * 8192) / 100); return rpn(i, 1, n >> 7, n & 127); }
    default: return [];
  }
}
export const allMsgs = (d) => [...PARAMS.slice(2), ...PARAMS.slice(0, 2)].flatMap((p) => paramMsgs(p, d));
/** "GM on": every channel and the master volume back to the start values; the master tune stays. */
export const GM_ON = [0xf0, 0x7e, 0x7f, 9, 1, 0xf7];

/** A text why a message is never sent, or null. */
export function neverSend(raw) {
  if (raw[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x18) return raw[5] === 1 ? 'a message that makes the QY300 send its display' : 'a message that starts the QY300\'s test program, which can clear its memory';
  return null;
}

// ------------------------------------------------------------------ Head Library
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const BY_NAME = new Map(VOICES.map((n, i) => [norm(n), i]));
const kitOf = (n) => KITS.filter(([k]) => k <= n).at(-1);
export function toCommon(d) {
  const parts = Array.from({ length: CHANNELS }, (_, i) => {
    const o = at(i), rhythm = i === DRUMS, v = d[o + F.voice];
    return { label: `Channel ${i + 1}`, on: true, channel: i, rhythm, name: rhythm ? kitOf(v)[1] : VOICES[v & 127], program: { number: v }, level: (d[o + F.volume] * d[o + F.expression]) / (127 * 127), pan: (d[o + F.pan] - CENTER) / 7, transpose: rhythm ? 0 : d[o + F.coarse] - 64 };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, data: toBase64(d), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === SIZE ? base : init()), r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.data) { r.mapped.push('all settings (same model)'); return { data: fromBase64(c.extra.data), report: r }; }
  (c?.parts || []).forEach((p, k) => {
    if (!p) return;
    const i = Number.isInteger(p.channel) ? p.channel : k, o = at(i);
    if (i < 0 || i >= CHANNELS) { r.dropped.push(`Part ${k + 1}: the QY300 has 16 channels`); return; }
    if (!!p.rhythm !== (i === DRUMS)) { r.dropped.push(`Channel ${i + 1}: ${p.rhythm ? 'drums play on channel 10 only' : 'channel 10 plays drums only'}`); return; }
    const kit = p.rhythm && KITS.find(([, n]) => norm(p.name).startsWith(norm(n))), voice = p.rhythm ? undefined : BY_NAME.get(norm(p.name)) ?? (!p.program?.bank && Number.isInteger(p.program?.number) ? p.program.number & 127 : undefined);
    if (kit) d[o] = kit[0]; else if (voice !== undefined) d[o] = voice; else r.dropped.push(`channel ${i + 1}: the sound ${p.name || ''}`.trimEnd());
    if (p.on === false) { d[o + F.volume] = 0; r.approximated.push(`channel ${i + 1} off: volume 0`); } else if (Number.isFinite(p.level)) { d[o + F.volume] = Math.round(lim(p.level, 0, 1) * 127); d[o + F.expression] = 127; }
    if (Number.isFinite(p.pan)) d[o + F.pan] = Math.round(lim(p.pan, -1, 1) * 7) + CENTER;
    if (!p.rhythm && Number.isFinite(p.transpose)) d[o + F.coarse] = lim(Math.round(p.transpose), -24, 24) + 64;
    r.mapped.push(`channel ${i + 1}: volume, pan${kit || voice !== undefined ? ', sound' : ''}`);
  });
  return { data: d, report: tidy(r) };
}

const mix = {
  key: 'channels', page: 'Channels', icon: '⇶', label: 'Channels', size: SIZE, cols: 3, init, params: PARAMS, name: () => '', generator: false,
  sections: [{ key: 'all', label: 'All channels' }, { key: 'main', label: 'Volume and tune' }, ...Array.from({ length: CHANNELS }, (_, i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}${i === DRUMS ? ' (drums)' : ''}` }))],
  multi: {
    tab: 'all', label: 'Channels', count: CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, drumPart: (i) => i === DRUMS,
    columns: [
      { label: 'Voice', params: ['Voice', 'Drum kit'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
      { label: 'Reverb', params: ['Reverb depth'], role: 'send' }, { label: 'Bend range', params: ['Bend range'] }, { label: 'Transpose', params: ['Transpose'] },
    ],
  },
  note: 'The QY300 sends nothing back: the page starts from the values of an empty song and shows what was last sent from here. The settings go into the song the QY300 shows.',
  sendParam: (p, _v, d) => paramMsgs(p, d),
  sendAll: { memory: true, label: 'Send to QY300', title: 'All 16 channels, volume and tune. They go into the song the QY300 shows', build: allMsgs },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ demo mode
export function simulate() {
  const st = { data: init(), bank: new Array(CHANNELS).fill(0), rpn: Array.from({ length: CHANNELS }, () => [127, 127, 0]), songs: [] };
  return {
    state: st,
    handle(b) {
      const d = st.data, i = b[0] & 15, o = at(i), s = b[0] & 0xf0;
      if (b[0] === 0xf0) {
        if (isSong(b)) st.songs.push(Uint8Array.from(b));
        else if (b[1] === 0x7f && b[3] === 4 && b[4] === 1) d[MASTER] = b[6];
        else if (b[1] === 0x7e && b[3] === 9 && b[4] === 1) { const t = d[TUNE]; d.set(init()); d[TUNE] = t; } else if (b[1] === 0x43 && b[3] === 0x27 && b[4] === 0x30) d[TUNE] = Math.max(0, ((((b[7] & 15) << 4) | (b[8] & 15)) * 200 >> 8) - 1);
        return [];
      }
      if (s === 0xc0) { if (i === DRUMS) d[o] = kitOf(b[1])[0]; else if (!st.bank[i]) d[o] = b[1]; return []; }
      if (s !== 0xb0) return [];
      const [, n, v] = b, r = st.rpn[i];
      if (n === 0) st.bank[i] = v; else if (n === 7) d[o + F.volume] = v; else if (n === 11) d[o + F.expression] = v;
      else if (n === 10) d[o + F.pan] = (v >> 3) === 7 ? CENTER : v >> 3; else if (n === 91) d[o + F.reverb] = Math.min(8, Math.floor((v * 8) / 114));
      else if (n === 121) d[o + F.expression] = 127; else if (n === 98 || n === 99) r[0] = r[1] = 127; else if (n === 101) r[0] = v; else if (n === 100) r[1] = v;
      else if ((n === 6 || n === 38) && !r[0] && i !== DRUMS) {
        if (n === 6) r[2] = v;
        if (r[1] === 0 && n === 6) d[o + F.bend] = Math.min(24, v); else if (r[1] === 2 && n === 6) d[o + F.coarse] = lim(v, 40, 88); else if (r[1] === 1) d[o + F.fine] = 100 + Math.trunc((((r[2] << 7) + (n === 38 ? v : 0) - 8192) * 100) / 8192);
      }
      return [];
    },
  };
}

/** The Song page, loaded when it opens. */
const SONG_PAGE = {
  key: 'song', label: 'Song', icon: '♫',
  view(root, g) {
    let page = null, gone = false;
    import('./yamaha-qy300-ui.js').then((m) => { if (!gone) page = m.songPage(root, g); }).catch((err) => g.error(err, 'Opening the Song page'));
    return { destroy() { gone = true; page?.destroy?.(); } };
  },
};
const def = {
  coverage: 'Sets everything the tone generator takes over MIDI, for each of the 16 channels: voice or drum kit, volume, expression, pan, reverb depth, bend range, transpose, fine tune; master volume and master tune. Sends a MIDI file as a song of four tracks with its time signatures and chords. The QY300 sends nothing back: songs, styles and phrases made on it leave it by floppy disk only.',
  deviceId: false, identity: false,
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: 'The QY300 never answers: the editor sends, nothing comes back.' }),
  linkNeeds: { reply: 'answers, which the QY300 does not give' },
  unitSetup: [{ name: 'Page shown', value: 'the Song page with an empty song, stopped', need: 'sending a song.', more: 'On other pages the QY300 shows "Bulk Ignored", with a song in place "Data Exists". Channels need nothing.' }],
  describe: () => null, simulate, neverSend,
  gapAfter: (raw) => (raw[0] !== 0xf0 ? 0 : isSong(raw) ? 1500 : 40),
  objects: [mix], pages: [SONG_PAGE],
  midiNotes: [
    'Notes with velocity, pitch bend, CC 1 modulation, CC 64 hold, CC 66 sostenuto, CC 84 portamento control, CC 120, 121, 123. Pressure has no effect.',
    'Its bank is always 0: after another bank number a program change gives silence. Send bank 0 first.',
    'The input filter on the System page can hold back program changes and SysEx.',
  ],
};
def._test = { simulate, allMsgs, toCommon, fromCommon };
export default def;
