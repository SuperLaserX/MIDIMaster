// Kawai MP9000 and MP9500: the settings of a setup / multi and of a sound. See kawai-mp9-data.js.
import * as F from './kawai-mp9-data.js';

const signed = (v) => (v > 0 ? `+${v}` : String(v)), off = (v) => signed(v - 64), SW = [[0, 'Off'], [1, 'On']], list = (l) => l.map((n, i) => [i, n]), pan = (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], keyName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`; // the manual: 0 is C-2, 127 is G8
/** What the first effect knob does for each type (the table in the manual). */
const PERCENT = { 7: 'Delay time', 8: 'Delay time', 15: 'Sense', 16: 'Intensity', 17: 'Intensity', 18: 'Drive', 19: 'Drive', 20: 'Early reflections' };
export const rateLabel = (t) => (t === 13 || t === 14 ? 'Rotary speed' : PERCENT[t] ?? 'Effect rate');
export const rateText = (t, v) => (t === 13 || t === 14 ? (v < 64 ? 'Slow' : 'Fast') : PERCENT[t] ? `${Math.round((v * 100) / 127)} %` : `${(v / 10).toFixed(1)} Hz`);
const level = { min: 0, max: 127 }, switchOf = (key, label, o) => ({ key, label, options: SW, control: 'switch', ...o }), centred = (key, label) => ({ key, label, min: 14, max: 114, format: off });
const fx = (typeAt) => [{ key: 'effectType', label: 'Effect type', options: list(F.EFFECTS) }, { key: 'effectRate', label: 'Effect rate', ...level, dynamic: (d) => ({ label: rateLabel(d[typeAt]), format: (v) => rateText(d[typeAt], v) }) }];
const reverb = [{ key: 'reverbType', label: 'Reverb type', options: list(F.REVERBS) }, { key: 'reverbTime', label: 'Reverb time', ...level }], voicing = { key: 'voicing', label: 'Voicing', options: list(F.VOICINGS), help: 'How hard the piano hammers are' };
const CC = { 1: 'Modulation', 2: 'Breath', 5: 'Portamento time', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 16: 'General 1', 17: 'General 2', 64: 'Damper', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 71: 'Resonance', 72: 'Release', 73: 'Attack', 74: 'Cutoff', 75: 'Decay', 91: 'Reverb', 93: 'Chorus' };
const CCS = Array.from({ length: 115 }, (_, i) => [i, `CC ${i}${CC[i] ? ` ${CC[i]}` : ''}`]);

const VEL = [[0, 'Off'], [1, 'Loud: above the value'], [2, 'Soft: below the value']], CARDS = { sound: 'Sound', tone: 'Tone', fx: 'Effects', keys: 'Keys', pedals: 'Pedals and wheels', out: 'MIDI OUT', knobs: 'MIDI OUT knobs' };
/** The settings that a section has, by its list of bytes. `a`: its first byte. */
function section(kind, a, keys, ext) {
  const at = (k) => a + keys.indexOf(k), nine = kind === 'mp9000', has = (k) => keys.includes(k), when = (k) => ({ dynamic: (d) => ({ hidden: !d[at(k)] }) }), key = { min: 0, max: 127, format: keyName }, sound = 'sound', g = (card, ...l) => l.filter((p) => has(p.key)).map((p) => ({ ...p, offset: at(p.key), group: CARDS[card] }));
  const send = (k, what) => switchOf(`send${k}`, `Send ${what}`);
  return [
    ...g(sound, { key: 'tone', label: 'Sound', options: F.MODEL[kind].tones.map((_, n) => [n, F.toneLabel(kind, n)]) }, voicing),
    ...g(ext ? 'out' : sound, { key: 'channel', label: 'Channel', options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) }, send('Program', 'program'), { key: 'program', label: 'Program', ...level, format: (v) => String(v + 1), control: 'list', ...when('sendProgram') },
      send('Bank', 'bank'), { key: 'msb', label: 'Bank MSB', ...level, control: 'number', ...when('sendBank') }, { key: 'lsb', label: 'Bank LSB', ...level, control: 'number', ...when('sendBank') },
      send('Level', 'volume'), ...(ext ? [] : [switchOf('levelOn', 'Volume fader')]), { key: 'level', label: 'Volume', ...level, control: 'fader' }, send('Pan', 'pan'), { key: 'pan', label: 'Pan', min: 1, max: 127, format: pan },
      send('Coarse', 'coarse tune'), { key: 'coarse', label: 'Coarse tune', min: 40, max: 88, format: off, help: 'Semitones' }, send('Fine', 'fine tune'), { key: 'fine', label: 'Fine tune', min: 1, max: 127, format: off }),
    ...g('tone', { ...centred('cutoff', 'Cutoff') }, { ...centred('attack', 'Attack') }, { ...centred('decay', 'Decay') }, { ...centred('release', 'Release') }, ...['Cutoff', 'Attack', 'Decay', 'Release'].map((n) => send(n, n.toLowerCase()))),
    ...g('fx', switchOf('effectOn', 'Effect'), { key: 'effectDepth', label: 'Effect depth', ...level }, switchOf('reverbOn', 'Reverb'), { key: 'reverbDepth', label: 'Reverb depth', ...level }),
    ...g('keys', { key: 'low', label: 'Lowest key', ...key }, { key: 'high', label: 'Highest key', ...key }, { key: 'transpose', label: 'Transpose', min: nine ? 40 : 28, max: nine ? 88 : 100, format: off, help: 'Semitones' },
      { key: 'velType', label: 'Velocity switch', options: VEL }, { key: 'velValue', label: 'Switch value', ...level, ...when('velType') }, { key: 'velSense', label: 'Velocity sense', min: nine ? 1 : 0, max: 127, format: off, help: 'Below 0, harder keys are softer' },
      switchOf('solo', 'Solo', { help: 'One note at a time' }), { key: 'soloMode', label: 'Solo note', options: list(['Last', 'Highest', 'Lowest']), ...when('solo') }),
    ...g('pedals', switchOf('damper', 'Damper pedal'), switchOf('footSwitch', 'Foot switch'), switchOf('expression', 'Expression pedal'), switchOf('modulation', 'Modulation wheel'), switchOf('bender', 'Pitch bend'), send('Bend', 'bend range'), { key: 'bendRange', label: 'Bend range', min: 0, max: ext ? 12 : 7, help: 'Semitones' }),
    ...['A', 'B', 'C', 'D'].flatMap((k) => g('knobs', { key: `cc${k}`, label: `Knob ${k} controller`, options: CCS }, { key: `value${k}`, label: `Knob ${k} value`, ...level }, switchOf(`send${k}`, `Send knob ${k}`))),
  ];
}
const OUT_CARD = { Tone: 'MIDI OUT tone', Effects: 'MIDI OUT effects', Keys: 'MIDI OUT keys', 'Pedals and wheels': 'MIDI OUT pedals and wheels' };
const PLAYS = [[1, 'Internal sound'], [2, 'MIDI OUT'], [0, 'Both']];

export function setupParams(kind) {
  const m = F.MODEL[kind], nine = kind === 'mp9000', at = (k) => m.common.indexOf(k), c = (key, label, group, o) => ({ key, label, offset: at(key), section: 'all', group, ...o }), typeAt = at('effectType'), on = (z, ext) => (ext ? F.EXT : F.INT)(kind, z) + (ext ? m.ext : m.int).indexOf('on');
  const all = [
    ...fx(typeAt).map((p) => ({ ...p, offset: at(p.key), section: 'all', group: 'Effect' })), ...reverb.map((p) => ({ ...p, offset: at(p.key), section: 'all', group: 'Reverb' })),
    ...['Low', 'Low mid', 'High mid', 'High'].map((n, i) => c(`eq${i}`, n, 'Equalizer', { min: 58, max: 70, format: off })),
    c('transposeOn', 'Transpose', 'Panel', { options: SW, control: 'switch' }), c('transpose', 'Transpose by', 'Panel', { min: nine ? 52 : 40, max: nine ? 76 : 88, format: off, help: 'Semitones' }),
    ...(nine ? [c('splitOn', 'Split', 'Panel', { options: SW, control: 'switch' }), c('split', 'Split key', 'Panel', { min: 21, max: 108, format: keyName })] : []),
    c('selected', nine ? 'Section selected' : 'Zone selected', 'Panel', { options: list(nine ? ['INT Lower', 'INT Upper', 'EXT Lower', 'EXT Upper'] : ['1', '2', '3', '4']) }), c('knobs', 'Knobs set', 'Panel', { options: list(['Effect', 'EQ', 'Tone modify', 'MIDI controllers']) }),
    ...(nine ? [] : [1, 2, 3, 4].map((z) => c(`shows${z}`, `Zone ${z} menu`, 'Panel', { options: [[1, 'Internal'], [2, 'External']], help: 'The menu the unit shows for a zone that plays both' }))),
  ];
  if (nine) return [...['il', 'iu', 'el', 'eu'].flatMap((s, i) => { const ext = i > 1, z = i & 1; return [{ key: `${s}.on`, label: 'Section', offset: on(z, ext), options: SW, control: 'switch', section: s, group: 'Section' }, ...section(kind, (ext ? F.EXT : F.INT)(kind, z), ext ? m.ext : m.int, ext).map((p) => ({ ...p, key: `${s}.${p.key}`, section: s }))]; }), ...all];
  // the unit keeps which sections play beside the zone switch and its mode
  const follow = (d, z) => { const zoneOn = d[at(`zone${z + 1}`)], mode = d[at(`mode${z + 1}`)]; d[on(z, false)] = zoneOn && mode !== 2 ? 1 : 0; d[on(z, true)] = zoneOn && mode !== 1 ? 1 : 0; };
  return [...[0, 1, 2, 3].flatMap((z) => {
    const s = `z${z + 1}`, modeAt = at(`mode${z + 1}`), hide = (p, no) => ({ ...p, dynamic: (d, ctx) => ({ ...(p.dynamic?.(d, ctx) ?? {}), ...(d[modeAt] === no ? { hidden: true } : {}) }) });
    return [
      { key: `${s}.on`, label: 'Zone', offset: at(`zone${z + 1}`), options: SW, control: 'switch', section: s, group: 'Zone', set: (d, v) => { d[at(`zone${z + 1}`)] = v; follow(d, z); } },
      { key: `${s}.mode`, label: 'Plays', offset: modeAt, options: PLAYS, relayout: true, section: s, group: 'Zone', set: (d, v) => { d[modeAt] = v; if (v) d[at(`shows${z + 1}`)] = v; follow(d, z); } },
      ...section(kind, F.INT(kind, z), m.int, false).map((p) => hide({ ...p, key: `${s}.${p.key}`, section: s }, 2)),
      ...section(kind, F.EXT(kind, z), m.ext, true).map((p) => hide({ ...p, key: `${s}.out.${p.key}`, section: s, group: OUT_CARD[p.group] ?? p.group }, 1)),
    ];
  }), ...all];
}
export const sectionsOf = (kind) => (kind === 'mp9000' ? [{ key: 'iu', label: 'INT Upper' }, { key: 'il', label: 'INT Lower' }, { key: 'eu', label: 'EXT Upper' }, { key: 'el', label: 'EXT Lower' }] : [1, 2, 3, 4].map((z) => ({ key: `z${z}`, label: `Zone ${z}` }))).concat({ key: 'all', label: kind === 'mp9000' ? 'All sections' : 'All zones' });

/** One of the sounds, with its own settings. The last byte is its number. */
export function soundParams(kind) {
  const m = F.MODEL[kind], at = (k) => m.sound.indexOf(k), put = (group, ...l) => l.map((p) => ({ ...p, offset: p.offset ?? at(p.key), group })), nine = kind === 'mp9000', bit = (key, label, b) => switchOf(key, label, { offset: at('switches'), get: (d) => (d[at('switches')] >> b) & 1, set: (d, v) => { d[at('switches')] = (d[at('switches')] & ~(1 << b)) | (v << b); } });
  return [
    ...put('Sound', { key: 'tone', label: 'Sound', offset: m.sound.length, options: m.tones.map((_, n) => [n, F.toneLabel(kind, n)]), help: 'A place always plays its own sound' }, voicing), ...put('Tone', centred('cutoff', 'Cutoff'), centred('attack', 'Attack'), centred('decay', 'Decay'), centred('release', 'Release')),
    ...put('Effect', ...(nine ? [] : [bit('effectOn', 'Effect', 1)]), ...fx(at('effectType')), ...(nine ? [switchOf('effectUpper', 'Effect, upper'), { key: 'depthUpper', label: 'Depth, upper', ...level }, switchOf('effectLower', 'Effect, lower'), { key: 'depthLower', label: 'Depth, lower', ...level }] : [{ key: 'effectDepth', label: 'Effect depth', ...level }])),
    ...put('Reverb', ...(nine ? [] : [bit('reverbOn', 'Reverb', 0)]), ...reverb, ...(nine ? [switchOf('reverbUpper', 'Reverb, upper'), { key: 'sendUpper', label: 'Depth, upper', ...level }, switchOf('reverbLower', 'Reverb, lower'), { key: 'sendLower', label: 'Depth, lower', ...level }] : [{ key: 'reverbDepth', label: 'Reverb depth', ...level }])),
  ];
}
/** The sound alone in a setup, so that it can be heard before it is kept. */
export function soundAsSetup(kind, s) {
  const m = F.MODEL[kind], nine = kind === 'mp9000', d = F.initSetup(kind), z = F.INT(kind, nine ? 1 : 0), v = (k) => s[m.sound.indexOf(k)], put = (k, x) => { d[z + m.int.indexOf(k)] = x; };
  put('tone', s[m.sound.length]); for (const k of ['cutoff', 'attack', 'decay', 'release', 'voicing']) put(k, v(k)); for (const k of ['effectType', 'effectRate', 'reverbType', 'reverbTime']) d[m.common.indexOf(k)] = v(k);
  put('effectOn', nine ? v('effectUpper') : (v('switches') >> 1) & 1); put('effectDepth', v(nine ? 'depthUpper' : 'effectDepth')); put('reverbOn', nine ? v('reverbUpper') : v('switches') & 1); put('reverbDepth', v(nine ? 'sendUpper' : 'reverbDepth')); return F.putName(kind, d, 'Sound');
}
export function setupAsSound(kind, d) {
  const m = F.MODEL[kind], nine = kind === 'mp9000', at = [...Array(m.zones).keys()].reverse().sort((a, b) => (nine ? b - a : a - b)).find((z) => d[F.INT(kind, z) + m.int.indexOf('on')]) ?? (nine ? 1 : 0), i = (k) => d[F.INT(kind, at) + m.int.indexOf(k)], s = F.initSound(kind, i('tone')), put = (k, x) => { const n = m.sound.indexOf(k); if (n >= 0) s[n] = x; };
  for (const k of ['cutoff', 'attack', 'decay', 'release', 'voicing', 'effectDepth', 'reverbDepth']) put(k, i(k)); for (const k of ['effectType', 'effectRate', 'reverbType', 'reverbTime']) put(k, d[m.common.indexOf(k)]);
  put('switches', i('reverbOn') | (i('effectOn') << 1)); for (const k of ['Upper', 'Lower']) { put(`effect${k}`, i('effectOn')); put(`depth${k}`, i('effectDepth')); put(`reverb${k}`, i('reverbOn')); put(`send${k}`, i('reverbDepth')); } return s;
}
