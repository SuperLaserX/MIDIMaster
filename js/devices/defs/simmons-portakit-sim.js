// Simmons Portakit for the demo mode: answers requests, takes data only on its SysEx page, keeps sequences as the unit does (its fault too).
// Kits, songs and the sequence are made up here.
import * as F from './simmons-portakit-format.js';

const upTo = (n) => Array.from({ length: n }, (_x, i) => i);
function demoKit(i) {
  const d = F.initKit(); F.setName(d, `Demo ${i + 1}`);
  for (let p = 0; p < F.PADS; p++) d[F.at('program', p)] = i;
  if (i % 3 === 1) { d[F.at('mode', 1)] = F.MODE.echo; d[F.at('transpose', 1)] = 3; d[F.at('duration', 1)] = 24; }
  if (i % 3 === 2) { d[F.at('mode', 5)] = F.MODE.chord; d[F.at('channel', 5)] = 1; d[F.at('mode', 6)] = F.MODE.sequence; }
  return d;
}
/** Two bars of a plain beat. */
export function demoSeq() {
  const d = F.initSeq(), events = []; F.setName(d, 'Demo'); d[F.Q.bars] = 2;
  for (let s = 0; s < 32; s++) for (const [note, on] of [[42, s % 2 === 0], [36, s % 8 === 0], [38, s % 8 === 4]]) if (on) events.push({ tick: s * 24, bytes: [0x99, note, 100] }, { tick: s * 24 + 12, bytes: [0x89, note, 0] });
  return F.encodeEvents(d, events);
}
export const IDENTITY = [0xf0, 0x7e, 0x7f, 0x06, 0x02, 0x38, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x01, 0x06, 0xf7];

export function simulate({ page = true } = {}) {
  const st = { page, kits: upTo(F.KITS).map(demoKit), songs: upTo(F.SONGS).map(() => F.initSong()), settings: F.initSettings(), seqs: upTo(F.SEQS).map(() => F.initSeq()), mem: new F.Memory(), kit: 0, open: null };
  const song = st.songs[0]; F.setName(song, 'Demo'); song[F.S.count] = 2; for (const e of [0, 1, 2]) { song[F.S.kit + e] = e; song[F.S.useKit + e] = 1; } song[F.S.command] = 2; song[F.S.command + 2] = 1;
  const withPlace = (n) => { const d = Uint8Array.from(st.seqs[n]), s = st.mem.seqs[n]; for (const [i, v] of [[13, s.start], [17, s.end]]) { d[i] = v >> 8; d[i + 1] = v & 255; } return d; };
  const sendSeq = (n) => { const d = withPlace(n), out = [F.message(F.T.head, n, d.subarray(0, F.HEAD))]; for (let i = F.HEAD; i < d.length; i += F.CHUNK) out.push(F.message(F.T.data, n, d.subarray(i, i + F.CHUNK), i + F.CHUNK < d.length ? 1 : 0)); return out; };
  const kitOut = (n) => F.message(F.T.kit, n, st.kits[n].subarray(0, F.KIT - 1)), songOut = (n) => F.message(F.T.song, n, st.songs[n].subarray(0, F.SONG - 1)), settingsOut = () => F.message(F.T.settings, 0, st.settings);
  function take(m) {
    const x = F.parse(m); if (!x || !st.page) return;
    if (x.type === F.T.kit) st.kits[x.n].set(x.data); else if (x.type === F.T.song) st.songs[x.n].set(x.data); else if (x.type === F.T.settings) st.settings = x.data;
    else if (x.type === F.T.head) { st.mem.head(x.n); st.seqs[x.n] = x.data; } else if (st.mem.data(x.n, x.data.length)) st.seqs[x.n] = Uint8Array.from([...st.seqs[x.n], ...x.data]);
  }
  const demo = demoSeq(); for (const m of F.seqMessages(0, demo)) { const was = st.page; st.page = true; take(m); st.page = was; }
  return {
    state: st,
    handle(b) {
      const m = Array.from(b); if (m.join() === '240,126,127,6,1,247') return [IDENTITY];
      if ((m[0] & 0xf0) === 0xc0) { if (!st.page && m[1] < F.KITS) st.kit = m[1]; return []; }
      if (!F.isOwn(m)) return null; if (!F.isRequest(m)) { take(m); return []; }
      const n = m[6];
      if (m[5] === F.T.all) return [...upTo(F.KITS).map(kitOut), ...upTo(F.SONGS).map(songOut), ...upTo(F.SEQS).flatMap(sendSeq), settingsOut()];
      if (m[5] === F.T.kit) return n < F.KITS ? [kitOut(n)] : []; if (m[5] === F.T.song) return n < F.SONGS ? [songOut(n)] : [];
      if (m[5] === F.T.settings) return [settingsOut()]; return m[5] === F.T.data && n < F.SEQS ? sendSeq(n) : [];
    },
  };
}
