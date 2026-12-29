// Boss DR-202 Dr. Groove: the controllers and NRPNs of its drum part and bass part, both ways, and its panel dumps kept whole.
// Built from the owner's manual, MIDI implementation 1.00 (1998); the manual does not say what is in the dumps. fromDocs. See docs/devices/boss-dr202.md.
//   F0 41 <dev> 00 13 12 <address, 4> <data> cs F7   00.. kits, 40.. settings, 50.. songs and patterns

import { openTable, fx, sw, simulateAll } from './cc-unknown.js';
import { steps, chan } from './cc-live.js';
import { analogTranslator } from './cc-analog-translate.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const t = (s) => s.split('|'), run = (n, f) => Array.from({ length: n }, (_, i) => f(i)), two = (i) => String(i).padStart(2, '0');
const some = (word, n, glue = ' ') => run(n, (i) => `${word}${glue}${i + 1}`);
export const KITS = [...some('HipHop', 28), 'BASS', ...some('Abstract', 6), 'TR-808 1', 'TR-808 2', 'TR-909', 'TR-707&78', '606 DST', ...some('House', 9), 'Eurobeat', ...some('Jungle', 4), ...some("Drum'n'Bs", 12), ...some('Techno', 9), 'Electro 1', 'Electro 2', 'Hardcore', 'Industrial1', 'Industrial2', 'Ambient 1', 'Ambient 2',
  ...some('Acid Jazz', 13), ...some('Latin', 8), ...some('Big Beat', 5), 'Rock 1', 'Rock 2', 'Standard 1', 'Standard 2', 'Hard Rock', 'Metal', 'Fusion 1', 'Fusion 2', 'Latin Rock', 'Jazz 1', 'Jazz 2', 'Jazz 3', 'R&B', 'Funk 1', 'Funk 2', 'Funk 3', 'Ballade', 'Reggae', 'Pop', 'Percussion'];
export const ROLLS = [...t('Flat|Cresc|Decresc|Up|Down|Up Cresc|Down Cresc|Flat Dir|Cresc Alt|Cresc Dir 1|Cresc Dir 2|Decresc Alt|Decresc Dir|Up Alt|Up Dir 1|Up Dir 2|Up Dir 3|Down Alt|Down Dir 1|Down Dir 2|Down Dir 3|Lo-Fi 1|Lo-Fi 2|Lo-Fi 3|Hi-Fi 1|Hi-Fi 2|Hi-Fi 3'),
  ...['Lo-Fi', 'Hi-Fi'].flatMap((w) => ['Alt', 'Dir 1', 'Dir 2'].flatMap((x) => run(3, (i) => `${w} ${i + 1} ${x}`))), ...run(12, (i) => `Phrase ${i + 1} Dir`), ...some('Fill', 8), ...some('Flam', 3)];
/** key, name, note. */
export const DRUMS = [['kick1', 'Kick 1', 36], ['kick2', 'Kick 2', 35], ['snare1', 'Snare 1', 38], ['snare2', 'Snare 2', 40], ['closed', 'Closed HH', 42], ['open', 'Open HH', 46], ['hit1', 'Hit 1', 50], ['ride', 'Ride', 51], ['hit2', 'Hit 2', 47], ['crash', 'Crash', 49], ['hit3', 'Hit 3', 43], ['perc1', 'Perc 1', 60], ['perc2', 'Perc 2', 61]];

const FIFTY = { min: 14, max: 114, def: 64, format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), parse: (x) => { const m = /^\s*([+-]?\d+)\s*$/.exec(x); return m ? Number(m[1]) + 64 : null; } };
const PAN = { def: 64, format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - Math.max(1, v)}` : `R${v - 64}`), parse: (x) => { const m = /^\s*(?:([LR])\s*(\d+)|c(?:enter)?)\s*$/i.exec(x); return m ? (m[1] ? 64 + (m[1].toUpperCase() === 'L' ? -1 : 1) * Number(m[2]) : 64) : null; } };
const nr = (key, section, group, label, hi, lo, more) => ({ key, section, group, label, nrpn: [hi, lo], ...FIFTY, ...more });
const modify = (key, group) => [nr(`${key}cutoff`, 'all', group, 'Cutoff', 1, 0x20), nr(`${key}reso`, 'all', group, 'Resonance', 1, 0x21), nr(`${key}decay`, 'all', group, 'Decay', 1, 0x64)];
const KIT = 'kit', LIVE = { generator: false };
export const DRUM_ROWS = [
  // The kit is a row for its place and its "?". It goes out as Bank Select and Program Change, never as a controller.
  { key: KIT, section: 'all', group: 'Kit', label: 'Kit', cc: KIT, ...steps(...KITS.map((n, i) => [i, `P${String(i).padStart(3, '0')}: ${n}`]), ...run(64, (i) => [128 + i, `User kit ${two(i)}`])), control: 'list', def: null, ...LIVE },
  fx('volume', 'all', 'Drum part', 'Volume', 7, { def: 100, ...LIVE }), fx('expression', 'all', 'Drum part', 'Expression', 11, { def: 127, ...LIVE }), fx('pan', 'all', 'Drum part', 'Pan', 10, { ...PAN, help: 'Moves all drums together' }),
  ...modify('', 'All drums'),
  fx('reverb', 'all', 'Effects', 'Reverb level / delay feedback', 91, { def: 64, help: 'The effect of the kit decides which. The drums need a send level in the kit' }), fx('flanger', 'all', 'Effects', 'Flanger level', 93, { def: 0, help: 'The drums need a flanger send level in the kit' }),
  fx('roll', 'all', 'Roll', 'Type', 18, { ...steps(...ROLLS.map((n, i) => [i, `${two(i)}: ${n}`])), control: 'list', def: 0 }), fx('rollspeed', 'all', 'Roll', 'Speed', 19, { def: 64 }),
  ...DRUMS.flatMap(([key, name, note]) => [['cutoff', 'Cutoff', 0x15], ['reso', 'Resonance', 0x16], ['decay', 'Decay', 0x17]].map(([k, label, hi]) => nr(`${key}.${k}`, 'all', 'Drums', `${name} ${label.toLowerCase()}`, hi, note))),
];
const BASS_KEY = 'dr202Bass';
/** The channel of the bass part, 0-15: a setting of the editor. */
export const bassChannel = (ctx) => { const n = Number(ctx?.settings?.[BASS_KEY] ?? 1); return Number.isInteger(n) && n >= 0 && n < 16 ? n : 1; };
export const BASS_ROWS = [
  fx('volume', 'all', 'Bass part', 'Volume', 7, { def: 100, ...LIVE }), fx('expression', 'all', 'Bass part', 'Expression', 11, { def: 127, ...LIVE }), fx('pan', 'all', 'Bass part', 'Pan', 10, PAN), ...modify('', 'Tone'),
  sw('porta', 'all', 'Pitch', 'Portamento', 65, { def: 0 }), fx('time', 'all', 'Pitch', 'Portamento time', 5, { def: 20, help: '0 is the fastest' }), fx('mod', 'all', 'Pitch', 'Modulation', 1, { def: 0 }),
  { key: 'range', section: 'all', group: 'Pitch', label: 'Pitch bend range', nrpn: [0, 0], max: 24, def: 12, format: (v) => `${v} st`, parse: (x) => (/^\s*\d+/.test(x) ? parseInt(x, 10) : null), ...LIVE },
  { key: 'tune', section: 'all', group: 'Pitch', label: 'Fine tuning', nrpn2: [0, 1], def: 8192, format: (v) => `${((v - 8192) * 100 / 8192).toFixed(1).replace(/^-0\.0$/, '0.0')} cents`, parse: (x) => { const m = /[+-]?\d+(?:[.,]\d+)?/.exec(x); return m ? 8192 + Math.round(Number(m[0].replace(',', '.')) * 81.92) : null; }, ...LIVE },
];
const drums = openTable(DRUM_ROWS, { programs: false }), bass = openTable(BASS_ROWS, { channel: bassChannel, programs: false });

// ------------------------------------------------------------------ the kit, and the registered parameters of the bass
const OF_KIT = DRUM_ROWS.map((r) => r.key).filter((k) => ![KIT, 'volume', 'expression', 'pan', 'roll', 'rollspeed'].includes(k)), forget = (d) => { for (const k of OF_KIT) drums.forget(d, k); return d; };
export const choose = (n, ch) => [[0xb0 | ch, 0, n < 128 ? 81 : 85], [0xb0 | ch, 32, 0], [0xc0 | ch, n & 127]];
const real = (msgs) => msgs?.flatMap((m) => (m[1] === KIT ? choose(m[2], m[0] & 15) : [m])) ?? null;
function drumReceiver() {
  const take = drums.receiver(); let bank = 81;
  return (raw, d, ctx) => {
    const ch = chan(ctx); if (raw[0] === (0xb0 | ch) && raw[1] === 0) { bank = raw[2]; return null; }
    if (raw[0] !== (0xc0 | ch)) return take(raw, d, ctx);
    if (bank !== 81 && (bank !== 85 || raw[1] > 63)) return null;
    return forget(drums.set(Uint8Array.from(d), KIT, raw[1] + (bank === 85 ? 128 : 0)));
  };
}
function drumPage(o) {
  const params = o.params.map((p) => (p.key === KIT ? { ...p, send: (v, ctx, d) => real(p.send(v, ctx, d)), after: (d) => { forget(d); return null; } } : p));
  return { ...o, params, receive: drumReceiver(), sendAll: { ...o.sendAll, build: (d, ctx) => real(o.sendAll.build(d, ctx)) } };
}
const isRpn = (m) => m[1] === 98 || m[1] === 99, REGISTERED = new Set(['range', 'tune']);
const registered = (msgs) => msgs?.map((m) => (isRpn(m) ? [m[0], m[1] + 2, m[2]] : m)) ?? null, heard = (take) => { const other = (m) => ((m[0] & 0xf0) === 0xb0 && (m[1] === 100 || m[1] === 101) ? [m[0], m[1] - 2, m[2]] : m); return (raw, d, ctx) => take(other(raw), d, ctx); };
function bassPage(o) {
  const params = o.params.map((p) => (REGISTERED.has(p.key) ? { ...p, send: (v, ctx, d) => registered(p.send(v, ctx, d)) } : p));
  return { ...o, params, receive: heard(o.receive), sendAll: { ...o.sendAll, build: (d, ctx) => params.filter((p) => bass.known(d, p.key)).flatMap((p) => p.send(bass.value(d, p.key), ctx, d)) } };
}

// ------------------------------------------------------------------ Head Library
const ID = 'boss-dr202', kitTranslator = {
  category: () => 'drums', patchKinds: ['rhythm'],
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: KITS[drums.value(d, KIT)] ?? '', notes: DRUMS.map(([, name, note]) => ({ note, label: name, name })), extra: { family: ID, model: ID, program: toBase64(d), match: hashBytes(d) } }),
  fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.model === ID && x.program) { const d = Uint8Array.from(base); d.set(fromBase64(x.program).subarray(0, d.length)); r.mapped.push('every setting (the same instrument)'); return { data: d, report: r }; }
    const d = drums.plain(), want = String(c?.name ?? '').trim().toLowerCase(), n = want ? KITS.findIndex((k) => k.toLowerCase() === want) : -1;
    if (n >= 0) { drums.set(d, KIT, n); r.approximated.push(`Kit: ${KITS[n]}, by its name`); } else if (want) r.dropped.push('Name (choose a kit)');
    for (const k of c?.notes ?? []) if (!DRUMS.some((y) => y[2] === k.note)) r.dropped.push(`${k.label ?? `Note ${k.note}`} (no such drum)`);
    if (c?.notes?.length) r.approximated.push('The drums: the kit gives the sounds');
    return { data: d, report: tidy(r) };
  },
};
const bassTranslator = analogTranslator({ id: ID, label: 'DR-202 bass', table: bass, map: { osc: [{}], mode: 'mono', glide: { time: 'time', on: 'porta' }, filter: { cutoff: 'cutoff', resonance: 'reso', env: [null, 'decay'] }, amp: { level: 'volume', env: [null, 'decay'] } } });

// ------------------------------------------------------------------ dumps from the panel
const AREAS = [['kits', 'All user kits', 0x00, 0x30], ['settings', 'MIDI and utility settings', 0x40, 0x50], ['songs', 'All songs and patterns', 0x50, 0x70]];
/** The area of a data message, or null when it is damaged or of another unit. */
export function areaOf(m) {
  if (m?.[0] !== 0xf0 || m[1] !== 0x41 || m[3] !== 0 || m[4] !== 0x13 || m[5] !== 0x12 || m.length < 13 || m[m.length - 1] !== 0xf7) return null;
  const body = Array.from(m.slice(6, -1)); if (body.some((x) => x > 127) || body.reduce((s, x) => s + x, 0) & 127) return null;
  return AREAS.find(([, , lo, hi]) => body[0] >= lo && body[0] < hi) ?? null;
}
const ours = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[3] === 0 && m[4] === 0x13, refuse = (m) => (ours(m) && !areaOf(m) ? 'only whole dumps of the DR-202 are sent' : null);
const bassAction = { label: 'Bass channel...', title: 'The MIDI channel of the bass part (CHANNEL BASS on the unit)', run: async (api) => {
  const f = await api.form('Bass channel', [{ key: 'n', label: 'Channel', type: 'select', value: String(bassChannel(api.ctx)), options: run(16, (i) => ({ value: String(i), label: String(i + 1) })) }], 'Use', 'The same number as CHANNEL BASS in the MIDI mode of the unit.');
  if (f) api.g.host.device.update({ [BASS_KEY]: Number(f.n) });
} };

export default {
  coverage: 'The settings of the DR-202 that have a controller or an NRPN, live in both directions: the kit, the tone of each of the 13 drums, effects, rolls, and the bass part. The unit cannot be read: a setting is unknown ("?") until it is set here or moved on the unit. The manual does not say what is in its dumps, so they are kept and sent back whole. Built from the manual, not checked with the unit\'s own program or on hardware.',
  fromDocs: true, deviceId: false, identity: false, minGap: 20,
  unitSetup: [
    { name: 'CHANNEL DRUM', value: 'the channel on this page', where: '[MIDI]', need: 'the Drums page.', required: true }, { name: 'CHANNEL BASS', value: '2, or the number of Bass channel here', where: '[MIDI]', need: 'the Bass page.', required: true },
    { name: 'CONTROL CHG SW', value: 'ON', where: '[MIDI]', need: 'all controls.', required: true }, { name: 'PROG CHG SW', value: 'ON', where: '[MIDI]', need: 'choosing kits.', required: true },
    { name: 'VOLUME SW and EXPRESSION SW', value: 'ON', where: '[MIDI]', need: 'Volume and Expression.' },
  ],
  recognise: (m) => areaOf(m) !== null, isOwn: ours, isRequest: () => false, describe: (m) => (areaOf(m) ? `DR-202: ${areaOf(m)[1]}` : null), skipOnSend: refuse, neverSend: refuse,
  sendQuestion: (msgs) => { const a = [...new Set(msgs.map((m) => areaOf(m)?.[1]).filter(Boolean))]; return a.length ? { title: 'Send', ok: 'Send', text: `This replaces on the unit: ${a.join(', ')}. The unit must be stopped, with the MIDI mode open.` } : null; },
  libraryItems: (msgs) => AREAS.map((a) => ({ key: a[0], label: a[1], msgs: msgs.filter((m) => areaOf(m) === a) })).filter((x) => x.msgs.length),
  requests: [], panelDump: { text: 'Stop the unit, press [MIDI], choose BULK DUMP: All, and start it', quiet: 3000, expect: 1 },
  simulate: () => { const s = simulateAll({ drums, bass }), take = drumReceiver(), low = heard(bass.receiver()), c = { channel: 0 }; return { state: s.state, handle(m) { const a = take(m, s.state.drums.data, c), b = low(m, s.state.bass.data, c); if (a) s.state.drums.data = a; if (b) s.state.bass.data = b; return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : []; } }; },
  objects: [
    drumPage(drums.page({ key: 'drums', page: 'Drums', icon: '▦', label: 'Drums', unit: 'DR-202', note: 'Values from -50 to +50 change the sound of the kit; 0 leaves it. Another kit sets them to "?".', ...kitTranslator,
      layout: [{ group: 'Kit' }, { group: 'Drum part' }, { group: 'All drums' }, { group: 'Effects' }, { group: 'Roll' }, { group: 'Drums', wide: true, rows: DRUMS.map(([key, label]) => ({ label, keys: ['cutoff', 'reso', 'decay'].map((k) => `${key}.${k}`) })) }] })),
    bassPage(bass.page({ key: 'bass', page: 'Bass', icon: '◆', label: 'Bass', unit: 'DR-202', actions: [bassAction], note: 'The bass sound itself belongs to the kit.', ...bassTranslator })),
  ],
  midiNotes: ['Drum notes: Kick 36 and 35, Snare 38 and 40, Closed HH 42, Open HH 46, Hits 50, 47 and 43, Ride 51, Crash 49, Perc 60 and 61.', 'Notes 100 to 112 play the same drums as rolls.', 'The external part plays other instruments only, so it has no page.'],
  _test: { drums, bass },
};
