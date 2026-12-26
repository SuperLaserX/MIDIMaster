// Roland RA-30 Realtime Arranger: a GS sound module of 24 voices (roland-sc-common.js over roland-gs.js, the SC-50's tones and nine drum
// kits), and what its manual does not name: three arranger settings and the recorded song over model 77h. Read from its ROM and checked
// by running its own OS (tools/roland/ra/ra30.mjs, tests/roland-ra30-emu.test.js). Notes: docs/devices/roland-ra30.md.
import { dt1, rq1, parseDt1 } from '../../core/midi/roland.js';
import { pools, UNIT } from './roland-ra30-data.js';
import { soundCanvas } from './roland-sc-common.js';

export const ARR_MODEL = [0x77];
const NAME = 'RA-30', dev = (ctx) => ctx?.deviceId ?? 0x10;
const nibbles = (d) => Array.from(d).flatMap((b) => [b >> 4, b & 15]);
const bytesOf = (n) => Uint8Array.from({ length: n.length >> 1 }, (_, i) => ((n[2 * i] & 15) << 4) | (n[2 * i + 1] & 15));

export const SC = soundCanvas({
  id: 'roland-ra30', name: NAME, data: UNIT, pools, generation: 2, options: { voices: 24, kitRound: 0x30 }, ident: /^GS Standard  VER=\d\.\d\d$/,
  unitSetup: [{ name: 'Mode', value: 'Normal (GS not on the display)', where: 'Press a One Touch button, or switch the unit off and on.', need: 'the Arranger and Song pages.', more: 'In GS mode the unit takes the GS pages only, and most of its buttons do nothing.' }],
  coverage: 'Edits the 16 GS parts, both drum maps, effects and master settings. It also has three arranger settings and the recorded song, which are not in the manual. Not covered: styles and their volumes. Checked with its own OS in an emulator, not on hardware.',
});
export const { GS } = SC;

// ------------------------------------------------------------------ modes
const EXIT_GS = (ctx) => dt1([0x42], dev(ctx), [0x40, 0, 0x7f], [0x7f]);
const NORMAL = {
  label: 'Leave GS mode', title: 'Back to the arranger. The GS settings then go to the arranger\'s own values.', sends: true,
  run: async (api) => { if (!(await api.confirm('Leave GS mode', 'The unit goes back to its arranger. The settings on the GS pages are lost on the unit.', 'Leave'))) return false; api.send(EXIT_GS(api.ctx)); return true; },
};
const ONLY = 'The unit answers this in normal mode only. Press a One Touch button, then try again.';

// ------------------------------------------------------------------ the arranger settings
const SETTINGS = [
  { key: 'keyboard', label: 'Keyboard tone', addr: [0x25, 0, 0], options: [[0, 'On'], [1, 'Off']], help: 'The tone you play from the keyboard. Off: the unit plays the accompaniment only.' },
  { key: 'arranger', label: 'Arranger', addr: [0x25, 0, 1], options: [[0, 'Off'], [1, 'On'], [2, 'On, keep tone and tempo']], help: 'On: chords start the style. The third choice does not change the tone and tempo with the style.' },
  { key: 'bass', label: 'Bass note', addr: [0x10, 0, 1], options: [[0, 'Root of the chord'], [0x7f, 'Lowest key played']], help: 'The note the bass takes for a chord with another note below it, as C over G.' },
].map((p, offset) => ({ ...p, offset, group: 'Arranger' }));
const settingMessage = (p, v, ctx) => dt1(ARR_MODEL, dev(ctx), p.addr, [v]);
const settingOf = (raw) => { const p = parseDt1(raw, ARR_MODEL, 3); return p?.ok && p.data.length === 1 ? { p: SETTINGS.find((x) => x.addr.every((b, i) => b === p.addr[i])), v: p.data[0] } : null; };
const settingValue = (p, v) => (p.key === 'bass' ? (v & 0x40 ? 0x7f : 0) : v);
const settingsFrom = (msgs) => { const d = new Uint8Array(SETTINGS.length); let n = 0; for (const m of msgs) { const x = settingOf(m); if (x?.p) { d[x.p.offset] = settingValue(x.p, x.v); n++; } } return n ? d : null; };
const settingMessages = (d, ctx) => SETTINGS.map((p) => settingMessage(p, d[p.offset], ctx));
const arranger = {
  key: 'arranger', page: 'Arranger', icon: '♫', label: 'Arranger', mainlib: false, size: SETTINGS.length, init: () => new Uint8Array(SETTINGS.length), params: SETTINGS, cols: 3,
  note: 'These settings are not in the manual. The unit takes them in normal mode, not in GS mode.',
  fetch: async (api) => {
    const d = new Uint8Array(SETTINGS.length);
    for (const p of SETTINGS) {
      let got = null;
      try { await api.g.client.request(Uint8Array.from(rq1(ARR_MODEL, dev(api.ctx), p.addr, 1)), { collect: (m, r) => { const x = settingOf(r ?? m.raw); if (x?.p !== p) return false; got = x.v; return true; }, complete: () => got !== null, timeout: 1500 }); } catch (e) { if (e?.cancelled) throw e; }
      if (got === null) throw new Error(ONLY);
      d[p.offset] = settingValue(p, got);
    }
    return d;
  },
  sendParam: (p, v, _d, ctx) => settingMessage(p, v, ctx),
  sendAll: { label: `Send to ${NAME}`, build: settingMessages }, actions: [NORMAL],
  toSyx: (d, ctx) => settingMessages(d, ctx).flat(), fromSyx: settingsFrom,
};

// ------------------------------------------------------------------ the recorded song: its block lists (28Ch bytes), then its memory (32 KB)
export const LISTS = 0x28c, SONG_SIZE = LISTS + 0x8000, SONG_MESSAGES = 262, PIECE = 128;
/** A memory without a song: the four lists of 128 empty, all 128 blocks free. */
export const emptySong = () => {
  const d = new Uint8Array(SONG_SIZE).fill(0xfe);
  for (let i = 0; i < 128; i++) d[512 + i] = 127 - i;
  d.set([0xd9, 0xca, 0xda, 0x4a, 0xda, 0xca, 0xdb, 0x4a, 0xdc, 0x49, 0], 640);
  return d;
};
const hasSong = (d) => d.subarray(0, 512).some((x) => x !== 0xfe);
const songMessages = (d, ctx) => {
  const out = [];
  for (let i = 0; i < LISTS; i += PIECE) out.push(dt1(ARR_MODEL, dev(ctx), [0x50, i / PIECE, 0], nibbles(d.subarray(i, Math.min(i + PIECE, LISTS)))));
  for (let i = 0; i < 0x8000; i += PIECE) out.push(dt1(ARR_MODEL, dev(ctx), [0x20 + (i >> 14), (i / PIECE) & 127, 0], nibbles(d.subarray(LISTS + i, LISTS + i + PIECE))));
  return out;
};
/** Where a message of the song lies in it, or null. */
const songPiece = (raw) => {
  const p = parseDt1(raw, ARR_MODEL, 3); if (!p?.ok || p.data.length & 1) return null;
  const [h, m, l] = p.addr, data = bytesOf(p.data), at = h === 0x50 ? m * 128 + l : h === 0x20 || h === 0x21 ? LISTS + ((h - 0x20) << 14) + m * 128 + l : -1;
  return at >= 0 && at + data.length <= (h === 0x50 ? LISTS : SONG_SIZE) ? { at, data } : null;
};
class SongParts {
  constructor() { this.d = new Uint8Array(SONG_SIZE); this.have = new Uint8Array(SONG_SIZE); this.count = 0; }
  take(raw) { const x = songPiece(raw); if (!x) return false; this.d.set(x.data, x.at); for (let i = 0; i < x.data.length; i++) if (!this.have[x.at + i]) { this.have[x.at + i] = 1; this.count++; } return true; }
  get full() { return this.count === SONG_SIZE; }
}
const songFrom = (msgs) => { const s = new SongParts(); for (const m of msgs) s.take(m); return s.full ? s.d : null; };
const songRequest = (ctx) => rq1(ARR_MODEL, dev(ctx), [0x20, 0, 0], SONG_SIZE);
const song = {
  key: 'song', page: 'Song', icon: '●', label: 'Song', mainlib: false, size: SONG_SIZE, init: emptySong, cols: 3, fetchOnOpen: false,
  params: [{ key: 'state', label: 'Recorder', offset: 0, options: [[0, 'Empty'], [1, 'Holds a song']], get: (d) => (hasSong(d) ? 1 : 0), set: () => {}, readOnly: true, group: 'Song', help: 'What this page holds: read from the unit or from a file.' }],
  note: 'Keeps the recorded song as a file and puts it back. This is not in the manual. Stop the unit first; a transfer takes about 30 s.',
  fetch: async (api) => {
    const s = new SongParts();
    try { await api.g.client.request(Uint8Array.from(songRequest(api.ctx)), { collect: (m, r) => s.take(r ?? m.raw), complete: () => s.full, timeout: 4000, quiet: 3000 }); } catch (e) { if (e?.cancelled) throw e; }
    if (!s.count) throw new Error(ONLY);
    if (!s.full) throw new Error(`The song did not arrive complete: ${s.count} of ${SONG_SIZE} bytes. Try again.`);
    return s.d;
  },
  sendParam: () => [],
  sendAll: { label: 'Send (replaces the song)', memory: true, question: () => 'Replace the song on the unit? Get its song from the unit and save it first. A transfer that stops early destroys the song.', build: songMessages },
  toSyx: (d, ctx) => songMessages(d, ctx).flat(), fromSyx: songFrom,
};

// ------------------------------------------------------------------ demo unit
const base = SC.def;
function simulate() {
  const u = base.simulate(), st = Object.assign(u.state, { arranger: true, settings: new Uint8Array(SETTINGS.length), song: emptySong() });
  const mode = (normal) => { if (normal !== st.arranger) st.settings.fill(0); st.arranger = normal; };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 9 && (b[4] === 1 || b[4] === 2)) { mode(b[4] === 2); return null; }
      if (b[0] !== 0xf0 || b[1] !== 0x41 || b[3] !== ARR_MODEL[0]) {
        const p = b[0] === 0xf0 ? parseDt1(b, [0x42], 3) : null;
        if (p?.ok && p.addr[0] === 0x40 && !p.addr[1] && p.addr[2] === 0x7f && (!p.data[0] || p.data[0] === 0x7f)) mode(!!p.data[0]);
        return u.handle(b);
      }
      if (!st.arranger || b[2] !== st.device) return null;
      if (b[4] === 0x12) {
        const s = settingOf(b), x = songPiece(b);
        if (s?.p) { if (s.p.key === 'bass' || s.v < s.p.options.length) st.settings[s.p.offset] = settingValue(s.p, s.v); } else if (x) st.song.set(x.data, x.at);
        return null;
      }
      const p = SETTINGS.find((q) => q.addr.every((v, i) => v === b[5 + i]));
      if (p) return [settingMessage(p, st.settings[p.offset], { deviceId: st.device })];
      return b[5] === 0x20 ? songMessages(st.song, { deviceId: st.device }) : null;
    },
  };
}

// ------------------------------------------------------------------ the definition
const isArr = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === ARR_MODEL[0];
const isRq = (raw) => isArr(raw) && raw[4] === 0x11;
const carries = (raw) => isArr(raw) && !isRq(raw) && !!(settingOf(raw)?.p || songPiece(raw));
export default {
  ...base,
  simulate,
  recognise: (raw) => base.recognise(raw) || carries(raw), isOwn: (raw) => base.isOwn(raw) || carries(raw), isRequest: (raw) => base.isRequest(raw) || isRq(raw),
  describe: (raw) => { if (!isArr(raw)) return base.describe(raw); const s = settingOf(raw), x = songPiece(raw); return s?.p ? `Arranger: ${s.p.label}` : x ? `Song, ${x.at < LISTS ? 'block lists' : 'memory'}` : null; },
  libraryItems: (msgs) => {
    const a = settingsFrom(msgs), s = songFrom(msgs), of = (f) => msgs.filter(f);
    return [...base.libraryItems(of((m) => !isArr(m))), ...(a ? [{ key: 'arranger', label: 'Arranger settings', name: 'Arranger', object: 'arranger', data: a, msgs: of((m) => settingOf(m)?.p) }] : []), ...(s ? [{ key: 'song', label: 'Song', name: 'Song', object: 'song', data: s, msgs: of(songPiece) }] : [])];
  },
  objects: [...base.objects.map((o) => ({ ...o, sendAll: { ...o.sendAll, memory: false }, actions: [...o.actions, NORMAL] })), arranger, song],
  fullDump: [...base.fullDump,
    ...SETTINGS.map((p) => ({ gap: 50, retry: 1, timeout: 1500, label: `Arranger: ${p.label}`, bytes: (ctx) => rq1(ARR_MODEL, dev(ctx), p.addr, 1), accept: (raw) => settingOf(raw)?.p === p, expect: 1, silentOk: true, group: 'Arranger settings', entry: 'Arranger settings' })),
    { gap: 50, retry: 0, timeout: 4000, label: 'Song', bytes: songRequest, accept: (raw) => !!songPiece(raw), expect: SONG_MESSAGES, silentOk: true, seconds: 30, entry: 'Song' }],
  requests: [...base.requests, ...SETTINGS.map((p) => ({ label: `Arranger: ${p.label}`, bytes: (ctx) => rq1(ARR_MODEL, dev(ctx), p.addr, 1) })), { label: 'Song', bytes: songRequest }],
};
export const _test = { SETTINGS, songMessages, songRequest, settingMessage, EXIT_GS };
