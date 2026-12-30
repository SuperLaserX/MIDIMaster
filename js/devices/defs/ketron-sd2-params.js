// Ketron SD2: the settings of its parts, effects and drums, and the message of each. From its manual (pages 42 to 45), corrected and
// completed by reading its OS V4.55 (docs/devices/ketron-sd2.md). The unit sends nothing: a page's data is an image of our own.
import { centre, cents, list, more, NOTES, noteName, ONOFF, Page, panText, sign, take, upTo, valuesOf } from './ketron-common.js';
import { BANKS, REVERBS, CHORUSES, DELAYS, DISTORSORS } from './ketron-sd2-data.js';

export { noteName, take, upTo, valuesOf };
export const PARTS = 32, OFF = 127, NO_CHANNEL = 16;


// ---------------------------------------------------------------- the parts
export const partTitle = (i) => `Part ${i + 1}`, isDrumPart = (i) => i % 16 === 9;
/** What moves a sound: name, start values, and the SysEx codes of pitch, filter, level, LFO to pitch, filter and level. The OS ignores code 45H. */
const MOVERS = [
  ['mod', 'Modulation wheel', [64, 64, 64, 43, 0, 0], [0x42, 0x43, 0x44, 0x46, 0x47, 0x48]], ['bend', 'Pitch bend', [66, 64, 64, 0, 0, 0], [0x49, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e]],
  ['at', 'Aftertouch', [64, 64, 64, 0, 0, 0], [0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e]], ['cc16', 'Controller 16', [64, 64, 64, 0, 0, 0], [0x60, 0x61, 0x62, 0x63, 0x64, 0x65]],
];
export const G = { play: 'Sound', send: 'Effect sends', pitch: 'Pitch', filter: 'Filter and envelope', lfo: 'LFOs', fm: 'FM amplitude', vel: 'Velocity', scale: 'Scale tuning' };

function partsPage() {
  const P = new Page();
  P.partSize = 0; P.rx = (i) => i * P.partSize + P.rxAt;
  for (const i of upTo(PARTS)) {
    const section = `p${i}`, base = P.size, drum = isDrumPart(i) ? 5 : 0;
    const add = (w, key, ...a) => { const x = a.pop(); return P.add(w, `${section}.${key}`, ...a, { section, part: i, ...x }); };
    const one = (kind, key, label, group, start, x = {}) => add(P.wire(`${i}:${kind}`), key, label, group, start, x);
    // the channel: the OS keeps parts 17 to 32 on the second MIDI port, each port with 16 channels
    const rx = add(P.wire(`${i}:rx`), 'rx', 'Channel', G.play, i % 16, { options: [...upTo(16, 0).map((c) => [c, String(c + 1)]), [NO_CHANNEL, 'Off']] }); P.rxAt = rx.offset - base;
    const sound = P.wire(`${i}:sound`);
    add(sound, 'bank', 'Bank', G.play, drum, { options: BANKS.map((b, k) => [k, b.label]), relayout: true, get: (d) => d[base + 1], set: (d, v) => { if (d[base + 1] !== v) { d[base + 1] = v; d[base + 2] = 0; } } });
    add(sound, 'sound', 'Sound', G.play, 0, { options: BANKS[drum].sounds, noRandom: true, dynamic: (d) => { const l = BANKS[d[base + 1]]?.sounds ?? BANKS[0].sounds, v = d[base + 2]; return { options: l.some(([x]) => x === v) ? l : [...l, [v, `${String(v + 1).padStart(3, '0')} (none in the manual)`]] }; } });
    one('cc7', 'volume', 'Volume', G.play, 100); one('cc10', 'pan', 'Pan', G.play, 64, panText); one('cc11', 'expression', 'Expression', G.play, 127);
    one('mode', 'mono', 'Mode', G.play, 0, { options: [[0, 'Poly'], [1, 'Mono']] });
    one('cc91', 'reverb', 'Reverb send', G.send, 40); one('fx', 'fx', 'Effect', G.send, 3, { options: list(['None', 'Leslie', 'Distorsor', 'Chorus', 'Delay']), help: 'Where the effect send of this part goes.' }); one('cc93', 'effect', 'Effect send', G.send, 0);
    one('rpn2', 'coarse', 'Coarse tuning', G.pitch, 64, { min: 40, max: 88, ...more('semitones') }); one('rpn1', 'fine', 'Fine tuning', G.pitch, 64, cents); one('rpn0', 'range', 'Bend range', G.pitch, 2, { max: 24, format: (v) => `${v} semitones`, help: 'The same setting as Pitch under Pitch bend: the later one counts.' });
    one('cc65', 'porta', 'Portamento', G.pitch, 0, { options: ONOFF }); one('cc5', 'portatime', 'Portamento time', G.pitch, 0);
    const nrpn = (n, key, label, group, x = { min: 14, max: 114 }) => one(`nrpn${n}`, key, label, group, 64, { ...centre, ...x });
    nrpn(0x120, 'cutoff', 'Cutoff', G.filter); nrpn(0x121, 'resonance', 'Resonance', G.filter); nrpn(0x163, 'attack', 'Attack', G.filter); nrpn(0x164, 'decay', 'Decay', G.filter); nrpn(0x16b, 'sustain', 'Sustain', G.filter, {}); nrpn(0x166, 'release', 'Release', G.filter);
    nrpn(0x108, 'lfo1.rate', 'LFO 1 rate', G.lfo); nrpn(0x109, 'lfo1.pitch', 'LFO 1 to pitch', G.lfo); nrpn(0x10a, 'lfo1.delay', 'LFO 1 delay', G.lfo);
    nrpn(0x110, 'lfo2.rate', 'LFO 2 rate', G.lfo); nrpn(0x111, 'lfo2.delay', 'LFO 2 delay', G.lfo); nrpn(0x112, 'lfo2.filter', 'LFO 2 to filter', G.lfo); nrpn(0x113, 'lfo2.level', 'LFO 2 to level', G.lfo);
    for (const k of upTo(4)) nrpn(0x130 + k, `fm${k + 1}`, `Operator ${k + 1}`, G.fm, {});
    const sx = (code, key, label, group, start, x) => one(`x${code}`, key, label, group, start, x);
    sx(0x3e, 'vel.slope', 'Level: slope', G.vel, 64, centre); sx(0x3f, 'vel.offset', 'Level: offset', G.vel, 64, centre); sx(0x40, 'fvel.slope', 'Filter: slope', G.vel, 64, centre); sx(0x41, 'fvel.offset', 'Filter: offset', G.vel, 64, centre);
    for (const [key, group, start, codes] of MOVERS) {
      const pitch = key === 'bend' ? { min: 64, max: 88, ...more('semitones') } : { min: 40, max: 88, ...more('semitones') };
      [['pitch', 'Pitch', pitch], ['filter', 'Filter', centre], ['level', 'Level', centre], ['lfop', 'LFO to pitch', {}], ['lfof', 'LFO to filter', {}], ['lfol', 'LFO to level', {}]].forEach(([k, label, x], n) => sx(codes[n], `${key}.${k}`, label, group, start[n], x));
    }
    const scale = P.wire(`${i}:scale`); for (const [n, name] of NOTES.entries()) add(scale, `scale${n}`, name, G.scale, 64, centre);
    P.partSize = P.size - base;
  }
  // the bend range and the pitch of the pitch bend are one value of the unit
  for (const i of upTo(PARTS)) {
    const by = (k) => P.params.find((p) => p.key === `p${i}.${k}`), a = by('range'), b = by('bend.pitch');
    a.set = (d, v) => { d[a.offset] = v; d[b.offset] = 64 + v; }; a.get = (d) => d[a.offset]; b.set = (d, v) => { d[b.offset] = v; d[a.offset] = v - 64; }; b.get = (d) => d[b.offset];
  }
  P.info = {
    [G.filter]: { note: 'Changes of the sound\'s own values: 0 leaves them.', envelope: false }, [G.lfo]: { note: 'Changes of the sound\'s own values.' }, [G.fm]: { note: 'For FM sounds.' }, [G.scale]: { note: 'Each note against equal tuning, in cents. Not for drum parts.' },
    [MOVERS[3][1]]: { note: 'The manual calls these "Voices". They count while controller 16 moves.' },
  };
  return P;
}

// ---------------------------------------------------------------- effects and master
const typeOptions = (name, n) => [...upTo(n).map((v) => [v, `${name} ${v + 1}`]), [OFF, 'Off']];
export const E = { rev: 'Reverb', cho: 'Chorus', dly: 'Delay', dis: 'Distorsor', rot: 'Rotor', bars: 'Drawbars', bass: 'Bass boost', master: 'Master' };
function masterPage() {
  const P = new Page(), at = {}; const S = { [E.rev]: 'fx', [E.cho]: 'fx', [E.dly]: 'fx', [E.dis]: 'fx', [E.rot]: 'organ', [E.bars]: 'organ', [E.bass]: 'master', [E.master]: 'master' };
  const one = (kind, key, label, group, start, x = {}) => { const p = P.add(typeof kind === 'string' ? P.wire(kind) : kind, key, label, group, start, { section: S[group], ...x }); at[key] = p.offset; return p; };
  /** A type brings values of its own for the settings beside it. */
  const macro = (keys, rows) => (p) => { p.get = (d) => d[p.offset]; p.set = (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; rows[v]?.forEach((x, i) => { d[at[keys[i]]] = x; }); }; p.relayout = true; return p; };
  macro(['rev.program', 'rev.level', 'rev.time', 'rev.lpf'], REVERBS.map((r) => [3, 16, ...r]))(one('x0', 'rev.type', 'Type', E.rev, 2, { options: typeOptions('Reverb', 7), help: 'Sets every value beside it.' }));
  one('cc80', 'rev.program', 'Program', E.rev, 3, { options: list(['1', '2', '3', '4']), help: 'The kind of reverb. Every type of the manual uses 4. Not in the manual.' }).follow = ['x2', 'gs34', 'gs32'];
  one('x2', 'rev.level', 'Level', E.rev, 16, { max: 16 }); one('gs34', 'rev.time', 'Time', E.rev, REVERBS[2][0], { min: 0x66, format: (v) => String(v - 0x66), parse: (t) => (/^\s*\d+\s*$/.test(t) ? Number(t) + 0x66 : null), help: 'Not in the manual.' }); one('gs32', 'rev.lpf', 'Pre-LPF', E.rev, REVERBS[2][1], { help: 'Not in the manual: the pre-LPF of Roland GS.' });
  const CHO = ['cho.delay', 'cho.feedback', 'cho.rate', 'cho.depth'];
  macro(['cho.program', 'cho.volume', ...CHO], CHORUSES.map((r) => [3, 72, ...r]))(one('x1', 'cho.type', 'Type', E.cho, 0, { options: typeOptions('Chorus', 8), help: 'Sets every value beside it.' }));
  one('cc81', 'cho.program', 'Program', E.cho, 3, { options: list(['1', '2', '3', '4', '5', '6', '7', '8']), help: 'The kind of chorus. Every type of the manual uses 4. Not in the manual.' }).follow = ['gs3a', 'x116', 'x117', 'x118', 'x119'];
  one('gs3a', 'cho.volume', 'Volume', E.cho, 72); [['x116', 'Delay', 127], ['x117', 'Feedback', 0x78], ['x118', 'Rate', 127], ['x119', 'Depth', 127]].forEach(([w, label, max], i) => one(w, CHO[i], label, E.cho, CHORUSES[0][i], { max }));
  const DLY = ['dly.tc', 'dly.tl', 'dly.tr', 'dly.vc', 'dly.vl', 'dly.vr', 'dly.feedback', 'dly.filter'], time = P.wire('x41'), volume = P.wire('x42');
  macro(DLY, DELAYS)(one('x6', 'dly.type', 'Type', E.dly, OFF, { options: typeOptions('Delay', 8), help: 'Sets every value beside it.' })); P.wires.splice(P.wires.indexOf(time), 2); P.wires.push(time, volume);
  ['Time center', 'Time left', 'Time right', 'Volume center', 'Volume left', 'Volume right'].forEach((l, i) => one(i < 3 ? time : volume, DLY[i], l, E.dly, DELAYS[0][i]));
  one('x43', DLY[6], 'Feedback', E.dly, DELAYS[0][6]); one('x44', DLY[7], 'Filter', E.dly, DELAYS[0][7], { max: 0x68 });
  macro(['dis.volume', 'dis.tone', 'dis.resonance'], DISTORSORS.map((r) => [40, ...r]))(one('x17', 'dis.type', 'Type', E.dis, OFF, { options: typeOptions('Distorsor', 8), help: 'Sets every value beside it.' }));
  one('x34', 'dis.volume', 'Volume', E.dis, 40); one('x37', 'dis.tone', 'Tone', E.dis, DISTORSORS[0][0], { min: 0x10, max: 0x66 }); one('x38', 'dis.resonance', 'Resonance', E.dis, DISTORSORS[0][1], { min: 0x18 });
  one('cc30', 'rotor', 'Speed', E.rot, 0, { options: [[0, 'Off'], [64, 'Slow'], [127, 'Fast']], help: 'For parts with the effect Leslie.' });
  ["16'", "8'", "5 1/3'", "4'", "2 2/3'", "2'", "1 3/5'", "1'", "Percussion 4'", "Percussion 2 2/3'"].forEach((l, i) => one(`cc${20 + i}`, `bar${i}`, l, E.bars, i < 3 ? 127 : 0, i < 8 ? { control: 'drawbar' } : {}));
  const bass = P.wire('x125'); one(bass, 'bass.gain', 'Gain', E.bass, 7, { options: [[7, 'Off'], ...list(['1', '2', '3', '4', '5', '6'])] }); one(bass, 'bass.freq', 'Frequency', E.bass, 0, { options: list(['1', '2', '3', '4', '5', '6', '7', '8']) });
  one('x56', 'volume', 'Volume', E.master, 127); one('x57', 'pan', 'Pan', E.master, 64, panText); one('x7', 'transpose', 'Transpose', E.master, 64, { min: 40, max: 88, ...more('semitones') });
  one(P.wire('x12', { build: (d) => [d[at.tune] >> 4, d[at.tune] & 15], take: (d, [a, b]) => { d[at.tune] = Math.min(199, a << 4 | b); } }), 'tune', 'Tuning', E.master, 100, { max: 199, format: (v) => `${sign(v - 100)} cents`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v) + 100 : null; } });
  for (const p of P.params) if (p.follow) p.wire.follow = p.follow.map((k) => P.byKey.get(k));
  P.info = { [E.bars]: { note: 'For parts with the bank Drawbars. All parts share one set.' }, [E.cho]: { note: 'For parts with the effect Chorus.' }, [E.dly]: { note: 'For parts with the effect Delay.' }, [E.dis]: { note: 'For parts with the effect Distorsor.' } };
  return P;
}

// ---------------------------------------------------------------- one drum map, for every part that plays drums
export const DRUM = [['coarse', 'Pitch', 0x18, 64, more('semitones')], ['fine', 'Fine', 0x19, 0, { help: '0 to half a tone up.' }], ['level', 'Level', 0x1a, 127, {}], ['pan', 'Pan', 0x1c, 64, panText], ['reverb', 'Reverb', 0x1d, 64, centre], ['effect', 'Effect', 0x1e, 64, centre]];
export const drumSection = (o) => `o${o}`, drumGroup = (o) => `Notes ${12 * o}-${Math.min(127, 12 * o + 11)}`;
function drumsPage() {
  const P = new Page();
  for (const n of upTo(128)) { const o = Math.floor(n / 12); for (const [key, label, msb, start, x] of DRUM) P.add(P.wire(`d${msb}:${n}`), `n${n}.${key}`, label, drumGroup(o), start, { section: drumSection(o), ...x }); }
  P.rows = (o) => upTo(Math.min(12, 128 - 12 * o), 12 * o).map((n) => ({ label: `${n} ${noteName(n)}`, keys: DRUM.map(([k]) => `n${n}.${k}`) }));
  return P;
}
export const parts = partsPage(), master = masterPage(), drums = drumsPage(), PAGES = { parts, master, drums };
