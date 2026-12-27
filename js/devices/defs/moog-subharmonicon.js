// Moog Subharmonicon (firmware 1.1.1): two oscillators with subharmonics, two sequencers, four rhythm generators. MIDI IN only,
// no presets. What it takes over MIDI, read in its firmware and run there (docs/devices/moog-subharmonicon.md):
// - controllers: 4/36 and 12/44 oscillator frequency, 23/55, 24/56, 28/60, 29/61 envelope times (14 bit), 103-106 subharmonics, 113 rhythm
//   logic, 119 the note a running sequence is transposed to (not in Moog's manual), 91 note priority (kept), 120 and 123 notes off;
// - notes, pitch bend (2 semitones), clock, start, continue, stop;
// - F0 04 1B 23 id hi lo, eight zeros, 7F F7: setting 1 the MIDI channel (0-15, 16 all), 2 start and stop by MIDI. Both are kept.
// Its answers (identity, calibration) would need a MIDI OUT. Never send: types 10, 11, 14-1D, 22, 24, 29, 2A, 30, 31, 34, 35, 38, 3B (tests,
// calibration, erase and firmware).
import { noteName } from '../../core/music.js';

const HEAD = [0xf0, 0x04, 0x1b, 0x23], num = (t) => { const x = parseFloat(String(t).replace(/[^0-9.+-]/g, '')); return Number.isFinite(x) ? x : null; };
const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, max) => Math.max(0, Math.min(max, v));
const ch = (ctx) => 0xb0 | ((ctx?.channel ?? 0) & 15);
export const setMsg = (id, v) => [...HEAD, id, v >> 7, v & 127, 0, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0xf7];
/** {id, value} of one of the two settings, or null. */
export function settingOf(m) {
  if (!m || m.length !== 17 || HEAD.some((b, i) => m[i] !== b) || (m[4] !== 1 && m[4] !== 2) || m[15] !== 0x7f || m[16] !== 0xf7) return null;
  const value = (m[5] << 7) | m[6];
  return value <= (m[4] === 1 ? 16 : 1) ? { id: m[4], value } : null;
}

// ------------------------------------------------------------------ the panel: controllers, two bytes each here
const semis = { control: 'knob', format: (v) => `${v < 0x2000 ? '' : '+'}${((v * 60) / 16384 - 30).toFixed(2)} semitones`, parse: (t) => { const x = num(t); return x === null ? null : clamp(Math.round(((x + 30) * 16384) / 60), 16383); } };
// ten seconds times the square of the knob
const time = {
  control: 'knob', format: (v) => { const s = 10 * (v / 16384) ** 2; return s < 1 ? `${(s * 1000).toFixed(s < 0.01 ? 2 : 0)} ms` : `${s.toFixed(2)} s`; },
  parse: (t) => { const x = num(t); if (x === null) return null; return clamp(Math.round(16384 * Math.sqrt(Math.max(0, /ms/i.test(t) ? x / 1000 : x) / 10)), 16383); },
};
// The unit takes a value only from the middle of its eight: 4, 12, 20 ... 124
const DIVIDE = range(16).map((i) => [i * 8 + 4, i === 15 ? '1 (as the oscillator)' : `${16 - i}`]);
const G = { v1: 'VCO 1', v2: 'VCO 2', vcf: 'VCF envelope', vca: 'VCA envelope', seq: 'Rhythm and sequencer' };
const wide = (key, group, label, cc, how, more) => ({ key, group, label, cc, lsb: cc + 32, max: 16383, ...how, ...more });
const REPLACES = 'Takes the place of the knob until the knob is turned.';
const sub = (key, group, label, cc) => ({ key, group, label, cc, max: 127, options: DIVIDE, control: 'list', help: `Divides the oscillator's frequency. ${REPLACES} CC ${cc}` });
const freq = (key, group, cc) => wide(key, group, 'Frequency', cc, semis, { help: `Added to the knob. While a MIDI note is held the pitch moves in whole semitones. CC ${cc} and ${cc + 32}` });
const env = (key, group, label, cc) => wide(key, group, label, cc, time, { help: `${REPLACES} CC ${cc} and ${cc + 32}` });
export const PANEL = [
  freq('v1freq', G.v1, 4), sub('v1sub1', G.v1, 'SUB 1 divides by', 103), sub('v1sub2', G.v1, 'SUB 2 divides by', 104),
  freq('v2freq', G.v2, 12), sub('v2sub1', G.v2, 'SUB 1 divides by', 105), sub('v2sub2', G.v2, 'SUB 2 divides by', 106),
  env('vcfA', G.vcf, 'Attack', 23), env('vcfD', G.vcf, 'Decay', 24), env('vcaA', G.vca, 'Attack', 28), env('vcaD', G.vca, 'Decay', 29),
  { key: 'logic', group: G.seq, label: 'Rhythm logic', cc: 113, max: 127, options: [[0, 'OR'], [127, 'XOR']], control: 'list', help: 'OR: every rhythm generator moves the sequencer. XOR: only when one of them fires alone. CC 113' },
  { key: 'transpose', group: G.seq, label: 'Transpose sequence to', cc: 119, max: 127, control: 'list', options: range(128).map((n) => [n, n ? `${n} ${noteName(n)}` : 'Off']), help: 'While the sequencer runs by MIDI. C4 (60): as it was. A note played then does the same. Not in the manual. CC 119' },
].map((p, i) => ({ ...p, offset: i * 2, size: 2, get: (d) => (d[i * 2] << 8) | d[i * 2 + 1], set: (d, v) => { d[i * 2] = v >> 8; d[i * 2 + 1] = v & 255; } }));
const PSIZE = PANEL.length * 2;
export const initPanel = () => { const d = new Uint8Array(PSIZE); for (const p of PANEL) p.set(d, p.options === DIVIDE ? 4 : p.key.endsWith('freq') ? 0x2000 : p.key === 'transpose' ? 0 : p.lsb ? 5182 : 0); return d; };
export const ccOf = (p, v, ctx) => (p.lsb ? [[ch(ctx), p.cc, v >> 7], [ch(ctx), p.lsb, v & 127]] : [[ch(ctx), p.cc, v]]);
const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));

// ------------------------------------------------------------------ what it keeps when it is off
const settings = [
  { key: 'channel', group: 'MIDI', label: 'MIDI Channel', offset: 0, options: [...range(16).map((i) => [i, String(i + 1)]), [16, 'All']], control: 'list', help: 'Set the channel of this editor to the same one' },
  { key: 'play', group: 'MIDI', label: 'Play (MIDI Transport)', offset: 1, options: [[0, 'Off'], [1, 'On']], control: 'list', help: 'On: MIDI Start, Continue and Stop run the sequencer. Moog delivers it On' },
  { key: 'priority', group: 'Keys', label: 'Note priority', offset: 2, options: [[0, 'Low'], [64, 'High'], [127, 'Last']], control: 'list', cc: 91, help: 'Which of the held MIDI notes plays, from the next note on. CC 91' },
];
const initSettings = () => Uint8Array.from([0, 1, 127]);
const send = (p, v, ctx) => (p.cc ? [ch(ctx), p.cc, v] : setMsg(p.offset + 1, v));

function simulate() {
  const st = { panel: initPanel(), settings: initSettings(), held: [], playing: false, bend: 0x2000 };
  return {
    state: st,
    handle(m) {
      if (m[0] === 0xfa || m[0] === 0xfb) { if (st.settings[1]) st.playing = true; return []; }
      if (m[0] === 0xfc) { if (st.settings[1]) st.playing = false; return []; }
      if (m[0] === 0xf0) { const s = settingOf(m); if (s) st.settings[s.id - 1] = s.value; return []; }
      if (m[0] >= 0xf0 || (st.settings[0] < 16 && (m[0] & 15) !== st.settings[0])) return [];
      const kind = m[0] & 0xf0;
      if (kind === 0x80 || (kind === 0x90 && !m[2])) st.held = st.held.filter((n) => n !== m[1]);
      else if (kind === 0x90) { if (st.playing) PANEL.at(-1).set(st.panel, m[1]); else st.held.push(m[1]); } else if (kind === 0xe0) st.bend = (m[2] << 7) | m[1];
      else if (kind === 0xb0) {
        if ([120, 122, 123].includes(m[1])) st.held = [];
        if (m[1] === 91) st.settings[2] = m[2] < 43 ? 0 : m[2] < 85 ? 64 : 127;
        const p = PANEL.find((x) => x.cc === m[1] || x.lsb === m[1]); if (!p) return [];
        const old = p.get(st.panel);
        if (p.options === DIVIDE) { if (m[2] % 8 > 2 && m[2] % 8 < 6) p.set(st.panel, (m[2] & 0x78) | 4); } else p.set(st.panel, !p.lsb ? (p.key === 'logic' ? (m[2] >= 63 ? 127 : 0) : m[2]) : m[1] === p.cc ? (m[2] << 7) | (old & 127) : (old & 0x3f80) | m[2]);
      }
      return [];
    },
  };
}

const play = (label, title, b) => ({ label, title, sends: true, run: async (api) => { await api.send([b]); return true; } });
const isBend = (m) => (m[0] & 0xf0) === 0xe0;
export default {
  coverage: 'Moves everything the unit does over MIDI: both oscillators, the four subharmonics, the envelopes, the rhythm logic and the transposing of a sequence, and sets its channel, transport and note priority, for firmware 1.1.1. The unit has no presets and no MIDI OUT: nothing is read back. The filter, mixer, sequencer steps and rhythm knobs do not use MIDI.',
  sysex: { manufacturer: [0x04], model: 0x1b },
  deviceId: false,
  simulate,
  ports: { output: /subharmonicon/i },
  link: () => ({ key: 'din', label: 'MIDI IN', short: 'MIDI IN', can: ['sysex', 'cc', 'notes', 'bend'], note: 'The unit has a MIDI IN only, in its patchbay: the editor sends, nothing comes back.' }),
  linkNeeds: { reply: 'a MIDI OUT, which the Subharmonicon does not have', pc: 'program changes, which the Subharmonicon does not take' },
  minGap: 2,
  gapAfter: (m) => (settingOf(m) ? 60 : 0),
  recognise: (raw) => !!settingOf(raw),
  isOwn: (raw) => !!settingOf(raw),
  describe: (raw) => {
    const s = settingOf(raw); if (s) { const p = settings[s.id - 1]; return `Subharmonicon ${p.label}: ${p.options.find(([v]) => v === s.value)[1]}`; }
    if (!raw || (raw[0] & 0xf0) !== 0xb0 || isBend(raw)) return null;
    if (raw[1] === 91) return `Subharmonicon note priority ${raw[2]}`;
    const p = PANEL.find((x) => x.cc === raw[1] || x.lsb === raw[1]); return p ? `Subharmonicon ${p.group}, ${p.label}${p.lsb === raw[1] ? ' (fine)' : ''}: ${raw[2]}` : null;
  },
  libraryItems: (msgs) => {
    const some = msgs.map(settingOf).filter(Boolean); if (!some.length) return [];
    const data = initSettings(); for (const s of some) data[s.id - 1] = s.value;
    return [{ key: 'settings', label: 'Settings', name: '', object: 'global', data, msgs: msgs.filter(settingOf) }];
  },
  objects: [
    {
      key: 'panel', page: 'Panel', icon: '◆', label: 'Panel', size: PSIZE, init: initPanel, params: PANEL, cols: 3, mainlib: false, layout: layoutOf(PANEL),
      note: 'The unit cannot tell where its knobs stand: a value is right once you move it here. It keeps none of them when it is switched off.',
      sendParam: (p, v, _d, ctx) => ccOf(p, v, ctx),
      sendAll: { label: 'Send all', title: 'All values of this page (not stored)', memory: false, needs: 'cc', build: (d, ctx) => PANEL.flatMap((p) => ccOf(p, p.get(d), ctx)) },
      actions: [
        play('Start', 'Run the sequencer from step 1 (MIDI Start; Play on the Settings page must be On)', 0xfa), play('Continue', 'Go on where it stopped (MIDI Continue)', 0xfb), play('Stop', 'MIDI Stop', 0xfc),
        { label: 'All notes off', title: 'Stop a note that hangs (controller 123)', sends: true, run: async (api) => { await api.send([[ch(api.ctx), 123, 0]]); return true; } },
      ],
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: 3, init: initSettings, params: settings, cols: 3, mainlib: false, layout: layoutOf(settings),
      note: 'The unit stores these at once and cannot tell what it has: this page starts with what Moog delivers.',
      sendParam: (p, v, _d, ctx) => send(p, v, ctx),
      sendAll: { label: 'Send to the unit', title: 'Store all settings', memory: true, needs: 'sysex', build: (d, ctx) => [2, 1, 0].map((i) => send(settings[i], d[i], ctx)) },
      toSyx: (d) => [setMsg(1, d[0]), setMsg(2, d[1])],
      fromSyx: (msgs) => { const some = msgs.map(settingOf).filter(Boolean); if (!some.length) return null; const d = initSettings(); for (const s of some) d[s.id - 1] = s.value; return d; },
    },
  ],
};
