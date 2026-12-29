// Yamaha Electone organs of the EL and ELS series: the panel and the voice, organ flute, rhythm and system settings, each with a message of its own
// that the unit takes and sends. From the MIDI Data Format of their manuals alone (fromDocs): docs/devices/yamaha-electone.md.
// There is no question for a setting: live-rows.js keeps what the page knows.
import { liveObject, range } from './live-rows.js';

const HEAD = [0xf0, 0x43, 0x70], ALL = 0x70, EL = 0x78, EVENT = 0x41, REGISTRATION = 0x42, SETTING = 0x44;
const same = (raw, ...l) => l.every((x, i) => raw?.[i] === x);
// how a value lies in a message. len: its bytes
const KINDS = {
  byte: { len: 1, max: 127, out: (v) => [v], in: ([a]) => a },
  pair: { len: 2, max: 16383, out: (v) => [v >> 7, v & 127], in: ([a, b]) => a * 128 + b },
  effect: { len: 3, max: 16383, out: (v) => [0, v >> 7, v & 127], in: ([, a, b]) => a * 128 + b },
  voice: { len: 5, max: 128 * 128 * 3 - 1, out: (v) => [Math.floor(v / 384), Math.floor(v / 3) % 128, v % 3, 0, 0], in: ([a, b, c]) => (a * 128 + b) * 3 + Math.min(c, 2) },
  menu: { len: 3, max: 299, out: (v) => [Math.floor(v / 60), Math.floor(v / 12) % 5, v % 12], in: ([a, b, c]) => (a * 5 + b) * 12 + c },
};
// how a panel message shows the same value
export const BRILLIANCE = [0, 0x15, 0x2b, 0x40, 0x55, 0x6b, 0x7f];
const EVENTS = { same: [(v) => v, (d) => d], turned: [(v) => 127 - v, (d) => 127 - d], brilliance: [(v) => BRILLIANCE.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(BRILLIANCE[best] - v) ? i : best), 0), (d) => BRILLIANCE[d] ?? null] };
const dots = (kind) => ({ format: (v) => (kind === 'voice' ? [Math.floor(v / 384), Math.floor(v / 3) % 128, v % 3] : [v >> 7, v & 127]).join('.'), parse: (t) => { const l = String(t).match(/\d+/g)?.map(Number); if (!l || l.some((x) => x > 127) || l.length < 2 || (l[2] ?? 0) > 2) return null; return kind === 'voice' ? (l[0] * 128 + l[1]) * 3 + (l[2] ?? 0) : l[0] * 128 + l[1]; } });
export const NUMBER = { control: 'number' };
export const setting = (key, group, label, addr, o = {}) => ({ key, group, label, addr, ...o });
export const event = (key, group, label, cc, o = {}, how = 'same') => ({ key, group, label, ev: [cc, how], ...o });
export const voiceNumber = { kind: 'voice', ...NUMBER, ...dots('voice') }, effectType = { kind: 'effect', ...NUMBER, ...dots('effect') };
export const button = (n) => ({ options: range(n).map((i) => [i, `Button ${i + 1}`]) });

/** The messages of a row. tempo: the bytes before the two of the tempo. */
function bytesOf(r, v, tempo) {
  if (r.tempo) { const t = v * 32; return [[...HEAD, ALL, 0x40, 0x50, ...tempo, t & 127, t >> 7, 0xf7]]; }
  if (r.addr) return [[...HEAD, EL, SETTING, ...r.addr, ...KINDS[r.kind ?? 'byte'].out(v), 0xf7]];
  return [[...HEAD, EL, EVENT, r.ev[0], EVENTS[r.ev[1]][0](v), 0xf7]];
}
/** What a message says: { id, bytes } (id: 'a:hh/mm/ll', 'e:cc', 'tempo'), 'new' when the whole panel changed, or null. */
function read(raw, tempo) {
  const d = Array.from(raw).slice(0, -1);
  if (same(raw, 0xf0, 0x43, 0x70, ALL, 0x40, 0x50)) { const l = d.slice(6 + tempo.length); return l.length === 2 ? { id: 'tempo', v: ((l[1] << 7) | l[0]) >> 5 } : null; }
  if (!same(raw, ...HEAD, EL)) return ((raw[0] & 0xff) === 0xcf ? 'new' : null);
  if (raw[4] === REGISTRATION) return 'new';
  if (raw[4] === EVENT && d.length === 7) return raw[5] === 0x0f ? 'new' : { id: `e:${raw[5]}`, v: raw[6] };
  return raw[4] === SETTING && d.length > 8 ? { id: `a:${d.slice(5, 8).join('/')}`, bytes: d.slice(8) } : null;
}

/** model: { id, name, modelId, objects: [{ key, page, icon, label, rows, sections, note, cols }], tempo: extra bytes, dumps: [[code, name]], coverage, more } */
export function electone(m) {
  const tempo = m.tempo ?? [];
  const object = ({ rows, ...o }) => {
    const byId = new Map(rows.flatMap((r) => [...(r.addr ? [[`a:${r.addr.join('/')}`, r]] : []), ...(r.ev ? [[`e:${r.ev[0]}`, r]] : []), ...(r.tempo ? [['tempo', r]] : [])]));
    const value = (r, e) => { const k = KINDS[r.kind ?? 'byte']; return e.id[0] === 'a' ? (e.bytes.length === k.len ? k.in(e.bytes) : null) : r.ev ? EVENTS[r.ev[1]][1](e.v) : e.v; };
    return liveObject({ rows, unit: m.name, max: (r) => KINDS[r.kind ?? 'byte'].max, messages: (r, v) => bytesOf(r, v, tempo), read: (raw) => { const e = read(raw, tempo); if (!e || e === 'new') return e; const r = byId.get(e.id); return r ? [r, value(r, e)] : null; }, ...o });
  };
  const command = (label, title, ...bytes) => ({ label, title, run: (api) => api.send([...bytes, 0xf7]) });
  const askModel = [...HEAD, ALL, 0x30, 0xf7], isModel = (raw) => same(raw, ...HEAD, m.modelId, 0) && raw.length === 6, isDump = (raw) => same(raw, ...HEAD) && [ALL, EL, m.modelId].includes(raw[3]) && raw[4] === 0 && raw.length > 7;
  const isPanel = (raw) => same(raw, ...HEAD, EL, REGISTRATION) && raw.length > 8, own = (raw) => same(raw, ...HEAD);
  const actions = [
    ...(m.commands ?? []).map(([label, title, ...b]) => command(label, title, ...b)),
    command('Recorder: play', 'Starts the playback of the Music Disk Recorder', ...HEAD, ALL, 0x70, 1), command('Recorder: stop', 'Stops the playback of the Music Disk Recorder', ...HEAD, ALL, 0x70, 2),
  ];
  const objects = m.objects.map((o, i) => object({ ...o, ...(i === m.objects.length - 1 ? { actions } : {}) }));
  const dumpRequest = (code) => [...HEAD, EL, code, 0xf7];
  return {
    fromDocs: true, sysex: { manufacturer: [0x43] }, deviceId: false, identity: false, minGap: 4,
    coverage: `${m.coverage} Made from the manual, not checked on a unit.`,
    gapAfter: (raw) => (raw[0] === 0xf0 && raw.length > 40 ? 100 : 0),
    unitSetup: m.unitSetup,
    isOwn: own, recognise: (raw) => isModel(raw) || isPanel(raw) || (raw?.[3] === m.modelId && isDump(raw)),
    describe: (raw) => { if (!own(raw)) return null; if (isModel(raw)) return `${m.name}: its model number`; if (isPanel(raw)) return `${m.name}: the current registration, ${raw.length} bytes`; if (isDump(raw)) return `${m.name}: memory dump, ${raw.length} bytes`; const e = read(raw, tempo), r = e?.id && objects.flatMap((o) => o._rows).find((x) => (x.addr && `a:${x.addr.join('/')}` === e.id) || (x.ev && `e:${x.ev[0]}` === e.id) || (x.tempo && e.id === 'tempo')); return r ? `${m.name}: ${r.name ?? r.label}` : null; },
    libraryItems: (msgs) => [['panel', 'Current registration', isPanel], ['dump', 'Memory', isDump]].flatMap(([key, label, f]) => { const l = msgs.filter(f); return l.length ? [{ key, label, name: '', object: null, msgs: l }] : []; }),
    requests: [{ label: 'Model number', bytes: () => askModel }, ...(m.dumps ?? []).map(([code, label]) => ({ label, bytes: () => dumpRequest(code) }))],
    ...(m.dumps ? { fullDump: m.dumps.map(([code, label]) => ({ entry: 'Memories', group: 'Memories', label, bytes: () => [dumpRequest(code)], timeout: 4000, quiet: 1500, seconds: 5, accept: isDump, expect: (l) => l.length > 0 })) } : {}),
    objects,
    simulate: () => {
      const state = Object.fromEntries(objects.map((o) => [o.key, o.init()]));
      return { state, handle(raw) {
        if (same(raw, ...askModel)) return [[...HEAD, m.modelId, 0, 0xf7]];
        if (raw.length === 6 && raw[3] === EL && m.dumps?.some(([c]) => c === raw[4])) return [[...HEAD, EL, 0, raw[4], ...range(32), 0xf7]];
        if (raw[0] === 0xf0 && !own(raw)) return null;
        for (const o of objects) state[o.key] = o.receive(raw, state[o.key]) ?? state[o.key];
        return [];
      } };
    },
    midiNotes: m.midiNotes, _test: { objects, read: (raw) => read(raw, tempo), isDump },
  };
}
export const TEMPO = (group) => ({ key: 'tempo', group, label: 'Tempo', tempo: true, min: 40, max: 240, def: 120, format: (v) => `${v} BPM` });
export const RHYTHM_COMMANDS = [['Start rhythm', 'Starts the rhythm', 0xf0, 0x43, 0x60, 0x7a], ['Stop rhythm', 'Stops the rhythm', 0xf0, 0x43, 0x60, 0x7d]];
export const EL_ON = ['EL mode', 'Puts the unit in its organ mode (after XG or GM data)', ...HEAD, ALL, 0x73];
