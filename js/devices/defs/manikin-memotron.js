// Manikin Memotron (OS 1.3): a sample player for three tape sounds, the tracks A, B and C. It loads them from CD or memory card.
// What it takes over MIDI, read in its own program and run there (docs/devices/manikin-memotron.md):
//   20-22 Volume, 23-25 Attack, 26-28 Release, 29-31 Panorama (not in the manual) of track A, B, C; 10, 72, 73 one value for all three
//   1 fade A - B - C, 7 volume, 12 half speed, 74 tone, 95 pitch (the same place as pitch bend), 122 local, 123 notes off, 124 / 125 omni
// Its panel sends 1, 7, 12, 74 and pitch bend; it answers the identity request. No other SysEx, no request for its values.
import { noteName } from '../../core/music.js';

const ch = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v & 127];
const TRACKS = ['A', 'B', 'C'], range = { min: 0, max: 127, control: 'knob' };

/** As its display shows it: L64 ... C00 ... R63. */
export const panText = (v) => (v === 64 ? 'C00' : `${v < 64 ? 'L' : 'R'}${String(Math.abs(v - 64)).padStart(2, '0')}`);
export function parsePan(t) {
  const m = /^\s*([lcr]?)\s*(\d*)\s*$/i.exec(String(t)); if (!m || (!m[1] && !m[2])) return null;
  const n = Number(m[2] || 0), side = m[1].toUpperCase(); return Math.min(127, Math.max(0, side === 'L' ? 64 - n : side === 'R' ? 64 + n : side === 'C' ? 64 : n));
}
const pan = { ...range, format: panText, parse: parsePan };
const PITCH = { ...range, format: (v) => { const x = v === 64 ? 0 : ((v - 64) * 3) / (v < 64 ? 64 : 63); return `${x > 0 ? '+' : ''}${x.toFixed(1)} semitones`; } };
const ON_OFF = { options: [[0, 'Off'], [127, 'On']], control: 'switch' };
export const PARAMS = [
  ...TRACKS.flatMap((t, i) => [
    { key: `volume${t}`, cc: 20 + i, label: 'Volume', rest: 127, ...range },
    { key: `attack${t}`, cc: 23 + i, label: 'Attack', rest: 0, ...range, help: 'Fade-in after a key is pressed; 127 is about 4 seconds' },
    { key: `release${t}`, cc: 26 + i, label: 'Release', rest: 0, lineStart: true, ...range, help: 'Fade-out after a key is released; 127 is about 4 seconds' },
    { key: `pan${t}`, cc: 29 + i, label: 'Panorama', rest: 64, ...pan },
  ].map((p) => ({ ...p, group: `Track ${t}`, help: `${p.help ? `${p.help}. ` : ''}CC ${p.cc}${p.label === 'Panorama' ? ', not in the manual' : ''}` }))),
  { key: 'fade', cc: 1, group: 'Panel', label: 'Track (A B C)', rest: 0, ...range, format: (v) => (v === 0 ? 'A' : v === 64 ? 'B' : v === 127 ? 'C' : `${v < 64 ? 'A + B' : 'B + C'} (${v})`), parse: (t) => { const i = TRACKS.indexOf(String(t).trim().toUpperCase()); if (i >= 0) return [0, 64, 127][i]; const n = /\d+/.exec(String(t)); return n ? Math.min(127, Number(n[0])) : null; }, help: 'Fades from track A through B to C, as the A B C knob. CC 1' },
  { key: 'volume', cc: 7, group: 'Panel', label: 'Volume', rest: 127, ...range, help: 'CC 7' },
  { key: 'tone', cc: 74, group: 'Panel', label: 'Tone', rest: 127, ...range, help: 'Lowpass filter: 127 is open. At half speed it opens no further than 102. CC 74' },
  { key: 'pitch', cc: 95, group: 'Panel', label: 'Pitch', rest: 64, ...PITCH, help: 'Pitch bend moves the same setting: the last one counts. CC 95' },
  { key: 'half', cc: 12, group: 'Panel', label: 'Half speed', rest: 0, ...ON_OFF, help: 'One octave lower and twice as long. CC 12' },
  { key: 'local', cc: 122, group: 'Panel', label: 'Local control', rest: 127, ...ON_OFF, noRandom: true, help: 'Off: its own keys and knobs do not play its own sound. CC 122' },
].map((p, i) => ({ ...p, offset: i, size: 1, section: 'all' }));
const SIZE = PARAMS.length, P = Object.fromEntries(PARAMS.map((p) => [p.key, p]));
export const init = () => Uint8Array.from(PARAMS, (p) => p.rest);

/** A message of the unit's own panel put into the page's data; false: nothing of this page. */
export function applyPanel(d, m) {
  const kind = m[0] & 0xf0;
  if (kind === 0xe0) { d[P.pitch.offset] = m[2]; return true; }
  const p = kind === 0xb0 && PARAMS.find((x) => x.cc === m[1] && x.group === 'Panel' && x.key !== 'local'); if (!p) return false;
  d[p.offset] = p.options ? (m[2] ? 127 : 0) : m[2]; return true;
}
const link = { g: null, off: null };
/** Turning a control of the unit moves it on the page. */
function follow(g) {
  if (link.g === g) return; link.off?.(); link.g = g; link.off = null; if (!g?.transport?.on) return;
  let drawn = null;
  const off = g.transport.on('midi', (m) => { const d = g.objectData?.sound; if (!d || (m[0] & 15) !== ch(g.ctx) || !applyPanel(d, m)) return; drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'sound'); }, 80); });
  link.off = () => { off?.(); clearTimeout(drawn); };
}

/** Attack, Release, Panorama and Volume of track A for all three. */
export function sameAsA(d) { const out = Uint8Array.from(d); for (let t = 1; t < 3; t++) out.copyWithin(t * 4, 0, 4); return out; }
const allOfA = (d, ctx) => [cc(ctx, 73, d[P.attackA.offset]), cc(ctx, 72, d[P.releaseA.offset]), cc(ctx, 10, d[P.panA.offset]), cc(ctx, 21, d[P.volumeA.offset]), cc(ctx, 22, d[P.volumeA.offset])];
const command = (label, title, build, said) => ({ label, title, sends: false, run: async (api) => { if (api.needsConnection()) { api.send(build(api.ctx)); if (said) api.toast(said, 'info', 6000); } return false; } });

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, cols: 3, init, params: PARAMS, name: () => '', mainlib: false,
  layout: [...TRACKS.map((t) => ({ group: `Track ${t}` })), { group: 'Panel' }],
  note: 'The unit cannot send its values: a control is right once you move it here or, for the Panel group, on the unit.',
  groupInfo: { Panel: { note: 'The controls of its front panel. The page follows them when its MIDI OUT is connected.' } },
  sendParam: (p, _v, d, ctx) => cc(ctx, p.cc, d[p.offset]),
  sendAll: { label: 'Send all', title: 'Every value of this page. To keep the values of the tracks, save a frame on the unit', memory: false, needs: 'cc', build: (d, ctx) => PARAMS.map((p) => cc(ctx, p.cc, d[p.offset])) },
  actions: [
    { label: 'A to all tracks', title: 'Volume, Attack, Release and Panorama of track A for B and C too', sends: true, needs: 'cc', run: (api) => { const d = sameAsA(api.data); api.setData(d); if (api.needsConnection()) api.send(allOfA(d, api.ctx)); return false; } },
    command('All notes off', 'Stop notes that hang (CC 123)', (ctx) => [cc(ctx, 123, 0)]),
    command('Receive on all channels', 'Rx Channel to omni until it is switched off (CC 125)', (ctx) => [cc(ctx, 125, 0)], 'The unit now receives on all channels, until it is switched off.'),
    command('Receive on channel 1', 'Rx Channel from omni to 1 until it is switched off (CC 124)', (ctx) => [cc(ctx, 124, 0)], 'If it received on all channels, the unit is now on channel 1. Set the channel of this editor to 1.'),
  ],
};

// ------------------------------------------------------------------ demo mode: what the unit does with each message
const OMNI = 16;
export function simulate({ channel = 0, deviceId = 0 } = {}) {
  const st = { data: init(), channel, deviceId, held: new Set() };
  return { state: st, handle(m) {
    if (m[0] === 0xf0) return m.length === 6 && m[1] === 0x7e && (m[2] === 0x7f || m[2] === st.deviceId) && m[3] === 6 && m[4] === 1 ? [[0xf0, 0x7e, st.deviceId, 6, 2, 0, 0x20, 0x57, 1, 0, 0, 0, 0x76, 0x31, 0x2e, 0x33, 0xf7]] : [];
    if (m[0] >= 0xf0 || (st.channel !== OMNI && (m[0] & 15) !== st.channel)) return [];
    const kind = m[0] & 0xf0, d = st.data;
    if (kind === 0x90 && m[2]) { if (m[1] >= LOW && m[1] <= HIGH) st.held.add(m[1]); } else if (kind === 0x80 || kind === 0x90) st.held.delete(m[1]);
    else if (kind === 0xe0) d[P.pitch.offset] = m[2];
    else if (kind === 0xb0) {
      const p = PARAMS.find((x) => x.cc === m[1]), all = { 10: 'pan', 72: 'release', 73: 'attack' }[m[1]];
      if (p) d[p.offset] = p.options ? (m[2] ? 127 : 0) : m[2]; else if (all) for (const t of TRACKS) d[P[all + t].offset] = m[2];
      else if (m[1] === 123) st.held.clear(); else if (m[1] === 125) st.channel = OMNI; else if (m[1] === 124 && st.channel === OMNI) st.channel = 0;
    }
    return [];
  } };
}

/** The keys it has: other notes are silent. */
export const LOW = 43, HIGH = 77;
const isIdentity = (r) => r?.[0] === 0xf0 && r[1] === 0x7e && r[3] === 6 && r[4] === 2 && r[5] === 0 && r[6] === 0x20 && r[7] === 0x57 && r[8] === 1;
const NAMES = new Map([...PARAMS.map((p) => [p.cc, p.group === 'Panel' ? p.label : `${p.group} ${p.label}`]), [10, 'Panorama of all tracks'], [72, 'Release of all tracks'], [73, 'Attack of all tracks']]);
export default {
  coverage: 'Moves everything the unit takes over MIDI: Volume, Attack, Release and Panorama of its three tracks, the fade between them, volume, tone, pitch, half speed and local control; follows its panel. Not over MIDI: loading tracks and frames, the effect. Checked with its own panel program (OS 1.3) in an emulator, not on hardware.',
  sysex: { manufacturer: [0, 0x20, 0x57] }, deviceId: false, identity: { family: [1, 0], model: [0, 0] }, minGap: 2,
  describeIdentity: (r) => (isIdentity(r) ? `Memotron (OS ${String.fromCharCode(...r.slice(12, 16))})` : null),
  simulate, status: (g) => { follow(g); return []; },
  unitSetup: [
    { name: 'Rx Channel', value: 'As the channel of this editor, or omni', where: 'MIDI Setup menu', need: 'everything the editor sends.', required: true },
    { name: 'Tx Channel', value: 'As the channel of this editor', where: 'MIDI Setup menu', need: 'the page to follow its panel.' },
    { name: 'Rx Transpose', value: '0', where: 'MIDI Setup menu', need: 'notes at their own pitch.' },
  ],
  recognise: () => false, isOwn: () => false,
  describe: (m) => ((m?.[0] & 0xf0) === 0xb0 && NAMES.has(m[1]) ? `Memotron ${NAMES.get(m[1])}: ${m[2]}` : null),
  objects: [sound],
  midiNotes: [
    `Notes ${LOW} to ${HIGH} (${noteName(LOW)} to ${noteName(HIGH)}), its 35 keys; other notes are silent. No velocity, no aftertouch, no program change.`,
    'Pitch bend: 3 semitones down and up, in 128 steps.',
    'The unit answers the identity request. It has no other SysEx.',
  ],
};
export const _test = { sound, P, allOfA };
