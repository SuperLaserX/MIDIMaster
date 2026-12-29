// The phase8's program and global settings, byte for byte as its program 1.3 loads and builds them, with the names of its manual
// (docs/devices/korg-phase8.md, tests/korg-phase8*.test.js). A program: 21 lanes (a value, motion on, 768 values: 8 steps of 96
// ticks), the steps of the variations A and B, the steps that are not skipped, Quantize, Mute. All bytes are 7 bits wide and go through MIDI as they are.
export const NAME = 'phase8', PRODUCT = 0x7b, SIZE = 0x4b92, VOICES = 8, STEPS = 8, TICKS = 96, LENGTH = STEPS * TICKS, PROGRAMS = 8, GLOBAL = 0x1e, EVENTS = 8;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), OFF_ON = [[0, 'Off'], [1, 'On']], ON_OFF = [[0, 'On'], [1, 'Off']];
const LANE = 0x302, SHIFTS = 0x3f2e, NOTES = 0x3f3a, ACTIVE = 0x4b3a, QUANTIZE = 0x4b7a, MUTE = 0x4b8a, SHIFT_LANE = 0x3c2c;
export const AT = { LANE, SHIFTS, NOTES, ACTIVE, QUANTIZE, MUTE, SHIFT_LANE };
/** Lanes: key, label, place, control change, voice (null: all). */
export const LANES = [
  ...upTo(VOICES).map((v) => ({ key: `v${v}env`, label: 'Envelope', at: 4 + LANE * v, cc: 20 + v, voice: v })),
  ...upTo(VOICES).map((v) => ({ key: `v${v}vel`, label: 'Velocity', at: 0x1814 + LANE * v, cc: 12 + v, voice: v })),
  { key: 'depth', label: 'Depth', at: 0x3024, cc: 28 }, { key: 'rate', label: 'Rate', at: 0x3326, cc: 29 }, { key: 'mod', label: 'Mod Type', at: 0x3628, cc: 92 },
  { key: 'air', label: 'Air', at: 0x392a, cc: 30 }, { key: 'shift', label: 'Shift', at: SHIFT_LANE, cc: 90 },
];
export const BY_CC = new Map(LANES.map((l) => [l.cc, l]));
const word = (d, o, t) => { for (let i = 0; i < 4; i++) d[o + i] = t.charCodeAt(i); }, hasWord = (d, o, t) => upTo(4).every((i) => d[o + i] === t.charCodeAt(i));
export const isProgram = (d) => d?.length === SIZE && hasWord(d, 0, 'PROG') && hasWord(d, 0x3f36, 'SEQD') && d.every((x) => x < 128);
/** The unit's own values after "reset all controllers", all steps active, no notes. */
export function initProgram() {
  const d = new Uint8Array(SIZE); word(d, 0, 'PROG'); word(d, 0x3f36, 'SEQD');
  for (const l of LANES) if (l.voice !== undefined) d.fill(l.label === 'Envelope' ? 50 : 63, l.at, l.at + 1);
  d.fill(1, ACTIVE, ACTIVE + VOICES * STEPS); return d;
}
/** As the unit keeps a value: it takes the two ends a little wider. */
export const kept = (v) => (v === 1 ? 0 : v === 126 ? 127 : v), modKept = (v) => (v < 32 ? 0 : v < 96 ? 63 : 127);
const MODS = [[0, 'Tremolo'], [1, 'AM pitch envelope / vibrato'], [2, 'AM polyphonic']], modOf = (v) => (v < 32 ? 0 : v < 96 ? 1 : 2), modValue = (i) => [0, 63, 127][i];

/** Shift as the unit counts it: the echo comes 0-72 ticks after the hit (0: no echo); 96 ticks are a step. */
export const echoTicks = (v) => (v / 127 < 0.05 ? 0 : Math.floor((v / 127 - 0.05) * 74.7368392944336 + 1.0001));
const echo = (v) => { const t = echoTicks(v); return t ? `${t}/${TICKS} step` : 'Off'; }, ECHO = 'An echo of every hit, this long after it.';
/** The Tempo knob as its program counts it, in quarter notes a minute; slow: Tempo Range is Slow. */
export const bpm = (v, slow) => 6e7 / (2 * TICKS * ((slow ? 1736 : 520) + Math.floor((1 - v / 127) * (slow ? 13889 : 4688))));

const HELP = {
  Envelope: 'From a short pluck to a long sound. Above the middle it sustains.', Velocity: 'How hard the voice is hit. Above the middle a wavefolder adds harmonics.', depth: 'How strong the modulation is.', rate: 'The speed of the modulation.', mod: 'Tremolo moves the volume. The two AM types use a tone tuned to each bar. Pitch envelope or vibrato: Global, Mod Type 2.',
  air: 'How much of the pickups is always heard.', shift: `${ECHO} The unit uses this one for all voices while Shift Motion is On.`,
};
export const VARIATIONS = ['A', 'B'];
const PER_STEP = 4, CELL = TICKS / PER_STEP, CELLS = STEPS * PER_STEP, percent = (v) => String(v);
export function programParams() {
  const ps = [], add = (key, label, group, section, offset, o) => ps.push({ key, label, group, section, offset, size: 1, ...o });
  for (const l of LANES) {
    const own = l.voice !== undefined, section = own ? `v${l.voice}` : 'main', group = own ? `Voice ${l.voice + 1}` : l.key === 'shift' ? 'Timing' : l.key === 'air' ? 'Level' : 'Modulation', help = HELP[own ? l.label : l.key];
    add(l.key, l.key === 'shift' ? 'Shift of All Voices' : l.label, group, section, l.at, l.key === 'mod' ? { options: MODS, cc: l.cc, help, get: (d) => modOf(d[l.at]), set: (d, v) => { d[l.at] = modValue(v); } } : { min: 0, max: 127, cc: l.cc, help, ...(l.key === 'shift' ? { format: echo } : {}) });
    const mg = own ? `${l.label} Motion ${l.voice + 1}` : `${l.label} Motion`, ms = own ? section : 'motion';
    add(`${l.key}on`, `${l.label} Motion`, mg, ms, l.at + 1, { options: OFF_ON, control: 'switch', relayout: true, help: 'On: the setting follows the values below as the steps play.' });
    for (const c of upTo(CELLS)) {
      const o = l.at + 2 + CELL * c, label = `${l.label} ${Math.floor(c / PER_STEP) + 1}.${c % PER_STEP + 1}`;
      add(`${l.key}m${c}`, label, mg, ms, o, { min: 0, max: 127, size: CELL, get: (d) => d[o], set: (d, v) => { d.fill(v, o, o + CELL); }, format: l.key === 'mod' ? (v) => MODS[modOf(v)][1] : l.key === 'shift' ? echo : percent });
    }
  }
  for (const v of upTo(VOICES)) {
    add(`v${v}shift`, 'Shift', `Voice ${v + 1}`, `v${v}`, SHIFTS + v, { min: 0, max: 127, format: echo, help: `${ECHO} Used while Shift Motion is Off.`, set: (d, x) => { d[SHIFTS + v] = x; if (!v && !d[SHIFT_LANE + 1]) d[SHIFT_LANE] = x; } });
    add(`v${v}mute`, `Mute ${v + 1}`, 'Mute', 'main', MUTE + v, { options: OFF_ON, control: 'switch', help: 'The steps of the voice are silent.' });
    for (const b of [0, 1]) add(`q${b}v${v}`, `Quantize ${v + 1}`, `Quantize ${VARIATIONS[b]}`, 'main', QUANTIZE + 8 * b + v, { options: OFF_ON, control: 'switch', help: 'The hits of the voice play on the nearest 1/16.' });
    for (const s of upTo(STEPS)) add(`a${v}s${s}`, `Voice ${v + 1} Step ${s + 1} Active`, 'Skip', 'main', ACTIVE + 8 * v + s, { options: OFF_ON, control: 'switch', help: 'Off: the voice jumps over this step.' });
  }
  return ps;
}
const byKey = (params) => new Map(params.map((p) => [p.key, p]));
export const activeGrid = ({ params }) => { const by = byKey(params); return { length: STEPS, lanes: upTo(VOICES).map((v) => ({ label: `Voice ${v + 1}`, kind: 'bar', zero: 0, min: 0, max: 1, height: 20, names: ['Skip', 'Play'], steps: upTo(STEPS).map((s) => by.get(`a${v}s${s}`)) })) }; };
export const motionGrid = (key, label) => ({ params }) => { const by = byKey(params); return { length: CELLS, lanes: [{ label, kind: 'bar', zero: 0, min: 0, max: 127, height: 60, steps: upTo(CELLS).map((c) => by.get(`${key}m${c}`)) }] }; };

// ------------------------------------------------------------------ steps: an "on" and an "off" with the same number 1-127 are one hit
const cell = (b, v, s, e = 0) => NOTES + (((b * 8 + v) * 8 + s) * 8 + e) * 3;
/** The hits of a voice: [{ tick, gate }]. */
export function hitsOf(d, bank, v) {
  const on = [], off = [];
  for (const s of upTo(STEPS)) for (const e of upTo(EVENTS)) { const o = cell(bank, v, s, e); if (d[o] && d[o + 2] < TICKS) (d[o + 1] ? on : off).push([d[o], s * TICKS + d[o + 2]]); }
  return on.map(([id, tick]) => {
    const far = off.filter((x) => x[0] === id).map((x) => (x[1] - tick + LENGTH) % LENGTH || LENGTH - 1);
    return { tick, gate: far.length ? Math.min(...far) : TICKS / 2 };
  }).sort((a, b) => a.tick - b.tick || a.gate - b.gate);
}
/** The hits of a voice written anew. -> how many had no room (a step holds eight entries, a voice 127 numbers). */
export function putHits(d, bank, v, hits) {
  d.fill(0, cell(bank, v, 0), cell(bank, v, 0) + STEPS * EVENTS * 3);
  const room = Array(STEPS).fill(0); let id = 0, more = 0;
  for (const h of [...hits].sort((a, b) => a.tick - b.tick)) {
    const tick = Math.max(0, Math.min(LENGTH - 1, Math.round(h.tick))), end = (tick + Math.max(1, Math.min(LENGTH - 1, Math.round(h.gate ?? TICKS / 2)))) % LENGTH, a = Math.floor(tick / TICKS), z = Math.floor(end / TICKS);
    if (id >= 127 || room[a] + (a === z ? 2 : 1) > EVENTS || room[z] >= EVENTS) { more++; continue; }
    id++; d.set([id, 127, tick % TICKS], cell(bank, v, a, room[a]++)); d.set([id, 0, end % TICKS], cell(bank, v, z, room[z]++));
  }
  return more;
}
export const NOTE = 36, KIT = { key: 'voices', label: 'Voices', map: upTo(VOICES).map((v) => ({ note: NOTE + v, sound: `Voice ${v + 1}`, pad: '', label: `Voice ${v + 1}` })) };
const PART = { key: 'voices', label: 'Voices', kind: 'drum', channel: 0, kit: 'voices', vel: 127, mute: false };
export const toModel = (d, bank) => ({
  name: '', ppq: 2 * TICKS, timeSig: [4, 4], tempo: 120, swing: 0.5, length: LENGTH, parts: [{ ...PART }],
  events: upTo(VOICES).flatMap((v) => hitsOf(d, bank, v).map((h) => ({ part: 'voices', tick: h.tick, note: NOTE + v, vel: 127, gate: h.gate }))),
});
/** The page's pattern into the bytes; a voice that did not change keeps its own. */
export function fromModel(p, d0, bank) {
  const d = Uint8Array.from(d0), sig = (l) => JSON.stringify(l.map((h) => [h.tick, h.gate])); let more = 0, other = 0; const by = upTo(VOICES).map(() => []);
  for (const e of p.events) { if (e.note === undefined || e.ctl !== undefined) continue; const v = e.note - NOTE; if (v < 0 || v >= VOICES || e.tick >= LENGTH) { other++; continue; } by[v].push({ tick: Math.round(e.tick), gate: Math.max(1, Math.min(LENGTH - 1, Math.round(e.gate ?? TICKS / 2))) }); }
  by.forEach((l, v) => { l.sort((a, b) => a.tick - b.tick || a.gate - b.gate); if (sig(l) !== sig(hitsOf(d, bank, v))) more += putHits(d, bank, v, l); });
  return { data: d, more, other };
}
export const programWord = (d) => { const n = [0, 1].map((b) => upTo(VOICES).reduce((t, v) => t + hitsOf(d, b, v).length, 0)); return n[0] + n[1] ? `${n[0]} + ${n[1]} hits` : 'no hits'; };

// ------------------------------------------------------------------ global settings: "GLOB" and switches; sending stores them
export const initGlobal = () => { const d = new Uint8Array(GLOBAL); word(d, 0, 'GLOB'); return d; };
export const isGlobal = (d) => d?.length === GLOBAL && d.every((x) => x < 128);
/** ON_OFF: a byte that switches something off; the page shows it as On and Off all the same. */
const G = (key, label, group, offset, options, help) => ({ key, label, group, section: 'main', offset, size: 1, ...(options === ON_OFF ? { options: OFF_ON, get: (d) => (d[offset] ? 0 : 1), set: (d, v) => { d[offset] = v ? 0 : 1; } } : { options }), ...(options.length === 2 && options[0][1].length < 4 ? { control: 'switch' } : {}), help });
export const GLOBAL_PARAMS = [
  G('channel', 'MIDI Channel', 'MIDI', 0x1c, upTo(16).map((i) => [i, String(i + 1)]), 'Select the same channel in this editor after you send it.'),
  G('notes', 'MIDI Note Assignment', 'MIDI', 0x0c, [[0, 'Static'], [1, 'Frequency Based']], 'The notes of voices 1 to 8. Static: eight notes in a row. Frequency Based: the pitch of each bar.'),
  G('base', 'MIDI Transpose', 'MIDI', 0x18, [[0, 'Off (36 to 43)'], [1, '+2 octaves (60 to 67)']], 'The notes of voices 1 to 8 with Static notes.'),
  G('local', 'Local Control', 'MIDI', 0x16, ON_OFF, 'Off: its own knobs only send MIDI.'),
  G('din', 'MIDI Route', 'MIDI', 0x0d, [[0, 'USB + MIDI'], [1, 'USB']], 'USB: the MIDI sockets are off.'),
  G('ccin', 'MIDI CC RX', 'MIDI', 0x10, ON_OFF, 'This editor needs On.'), G('ccout', 'MIDI CC TX', 'MIDI', 0x11, ON_OFF, 'On: this editor follows its knobs.'),
  G('pcin', 'MIDI Prog Change RX', 'MIDI', 0x12, ON_OFF, 'This editor needs On to select a program.'), G('pcout', 'MIDI Prog Change TX', 'MIDI', 0x13, ON_OFF, 'On: a program selected there is sent.'),
  G('runin', 'MIDI Transport RX', 'Clock', 0x0e, ON_OFF, 'It follows Start and Stop of MIDI.'), G('runout', 'MIDI Transport TX', 'Clock', 0x0f, ON_OFF, 'It sends Start and Stop.'), G('clockout', 'MIDI Timing Clock TX', 'Clock', 0x14, ON_OFF, 'It sends its clock.'),
  G('clockusb', 'USB-MIDI Clock Ignore', 'Clock', 0x1b, OFF_ON, 'On: it does not follow a clock at USB.'), G('clockdin', 'TRS-MIDI Clock Ignore', 'Clock', 0x1a, OFF_ON, 'On: it does not follow a clock at MIDI IN. A cable in SYNC IN always comes first.'),
  G('syncin', 'Sync In PPQN', 'Clock', 0x08, [[0, '2 a quarter note'], [1, '4 a quarter note']], 'Pulses a quarter note.'), G('syncout', 'Sync Out PPQN', 'Clock', 0x09, [[0, '2 a quarter note'], [1, '4 a quarter note']], 'Pulses a quarter note.'),
  G('syncinpol', 'Sync In Polarity', 'Clock', 0x0a, [[0, 'Rise'], [1, 'Fall']], 'The edge of a pulse at SYNC IN that counts.'), G('syncpol', 'Sync Out Polarity', 'Clock', 0x0b, [[0, 'Rise'], [1, 'Fall']], 'The edge of a pulse at SYNC OUT that is on the beat.'),
  G('tempo', 'Tempo Range', 'Clock', 0x15, [[0, 'Default (60 to 600)'], [1, 'Slow (20 to 180)']], 'The range of the Tempo knob, in BPM.'),
  { ...G('cv', 'CV Route', 'Unit', 0x1d, [[0, 'Master amplitude'], [1, 'Envelope, all voices'], [2, 'Velocity, all voices'], [3, 'Air'], [4, 'Shift'], [5, 'Tempo'], [6, 'Depth'], [7, 'Rate'], ...upTo(16).map((i) => [8 + i, `${i < 8 ? 'Envelope' : 'Velocity'} ${i % 8 + 1}`])], 'What a voltage at CV IN moves, while a cable is in.') },
  G('skip', 'Skip Sequence Length Mode', 'Unit', 0x04, OFF_ON, 'What a key does in SKIP. Off: it skips that step. On: it skips all steps after it.'),
  G('power', 'Auto Power Off', 'Unit', 0x17, ON_OFF, 'It switches itself off when nothing plays.'),
  G('tune', 'Skip Calibration on Power On', 'Unit', 0x06, OFF_ON, 'On: it does not measure its bars at power on, but uses the last result.'),
  G('drive', 'Feedback Sustain', 'Unit', 0x07, ON_OFF, 'On: the unit keeps a bar in motion while its envelope is long.'),
  G('modwave', 'Mod Type 2', 'Unit', 0x05, [[0, 'Pitch envelope'], [1, 'AM vibrato']], 'What the middle position of MOD TYPE does.'),
  G('pluck', 'Pluck', 'Unit', 0x19, ON_OFF, 'Off: PLUCK does not record hits by hand.'),
];

// ------------------------------------------------------------------ messages: F0 42 3n 00 01 7B fn [n 0] data F7
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const head = (ctx, fn) => [0xf0, 0x42, 0x30 | chOf(ctx), 0, 1, PRODUCT, fn];
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x42 && (r[2] & 0xf0) === 0x30 && !r[3] && r[4] === 1 && r[5] === PRODUCT, fnOf = (r) => (isOwn(r) ? r[6] : null);
export const is = (...l) => (r) => l.includes(fnOf(r));
const u8 = (l) => Uint8Array.from(l);
export const M = {
  askEdit: (ctx) => u8([...head(ctx, 0x10), 0xf7]), askProgram: (ctx, n) => u8([...head(ctx, 0x1c), n, 0, 0xf7]), askGlobal: (ctx) => u8([...head(ctx, 0x0e), 0xf7]),
  edit: (ctx, d) => u8([...head(ctx, 0x40), ...d, 0xf7]), store: (ctx, n, d) => u8([...head(ctx, 0x4c), n, 0, ...d, 0xf7]), global: (ctx, d) => u8([...head(ctx, 0x51), ...d, 0xf7]),
  cc: (ctx, cc, v) => [0xb0 | chOf(ctx), cc, v], select: (ctx, n) => [0xc0 | chOf(ctx), n], say: (ctx, fn) => u8([...head(ctx, fn), 0xf7]),
};
export const numberOf = (r) => r[7] | r[8] << 7;
/** The data of 40, 4C or 51; null when it is damaged. */
export function dump(r) {
  const fn = fnOf(r), n = fn === 0x40 || fn === 0x51 ? 7 : fn === 0x4c ? 9 : 0; if (!n || r.at(-1) !== 0xf7) return null;
  const d = u8(r.slice(n, -1)); return (fn === 0x51 ? isGlobal(d) : isProgram(d)) ? d : null;
}
/** A knob of the unit into a program. */
export function takeCC(d, cc, v) {
  const l = BY_CC.get(cc); if (!l) return null; const e = u8(d);
  if (l.key === 'shift') { if (!e[l.at + 1]) return null; e.fill(kept(v), SHIFTS, SHIFTS + VOICES); }
  e[l.at] = l.key === 'mod' ? modKept(v) : kept(v); return e;
}
