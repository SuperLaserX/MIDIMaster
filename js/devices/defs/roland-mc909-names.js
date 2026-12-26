// Names that a Roland groovebox gives over MIDI and that no manual names (docs/devices/roland-mc909.md, roland-mc808.md):
//   RQ1 0F 00 07 02, size 00 pp qq 01   the samples that are there, 50 from page pp qq on (USER 0, CARD 32 x 128, PRESET 64 x 128; the MC-909 sends
//                                       all of USER at once). One DT1 for each: group (40 PRESET, 00 USER, 20 CARD on the MC-909), number in four
//                                       nibbles, a flag, 16 letters (the MC-808 adds 5 bytes). A record of zeros ends the answer.
//   RQ1 0F 00 00 00, size 1             the MC-909's expansion board: slot, number of the board (0: none), 5 letters, its name in 16 letters
// Reading only: these messages change nothing on the unit.

import { rq1, parseDt1, addrToInt } from '../../core/midi/roland.js';

const NAMES = [0x0f, 0, 7, 2], BOARD = [0x0f, 0, 0, 0], PAGE = 50;
/** Wave group ID -> where its names start and how many samples it can hold. */
export const GROUPS = { 1: { label: 'PRESET', page: 64 * 128, count: 50 }, 2: { label: 'USER', page: 0, count: 2000 }, 3: { label: 'CARD', page: 32 * 128, count: 7000 } };
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const num4 = (n) => String(n).padStart(4, '0');

const dataAt = (MODEL, raw, to) => { const p = raw && parseDt1(Uint8Array.from(raw), MODEL); return p?.ok && p.addr.every((b, i) => b === to[i]) ? p.data : null; };
/** [{number, name}] of the samples of one page. list: the unit's number for the list of samples (7; the Fantom-G has its multisamples there, and the samples under 8). */
export async function namesPage(api, MODEL, page, list = 7) {
  const from = NAMES.with(2, list), got = [], take = (raw) => { const d = dataAt(MODEL, raw, from); return d?.length >= 22 ? d : null; };
  await api.g.client.request(Uint8Array.from(rq1(MODEL, api.ctx.deviceId, from, addrToInt([0, page >> 7, page & 127, 1]))), {
    collect: (_m, raw) => { const d = take(raw); if (!d || !d.some((b) => b)) return false; got.push(d); return true; },
    match: (_m, raw) => { const d = take(raw); return !!d && !d.some((b) => b); }, timeout: 3000, quiet: 1500, resolveOnQuiet: true,
  });
  return got.map((d) => ({ number: ((d[1] & 15) << 12) + ((d[2] & 15) << 8) + ((d[3] & 15) << 4) + (d[4] & 15), name: String.fromCharCode(...d.slice(6, 22)).trimEnd() || '(no name)' }));
}

/** cfg: { N, MODEL, groups: the wave group IDs that hold samples, sampleType: the wave group type of samples, whole: USER comes in one answer, board: it has a slot for an SRX board } */
export function unitNames({ N, MODEL, groups, sampleType, whole = false, board = false }) {
  /** Names of `count` samples of a group from number `from` + 1 on; '' where there is none. */
  async function sampleNames(api, group, from, count, stop) {
    const names = range(count, () => ''), g = GROUPS[group], first = Math.floor(from / PAGE), last = Math.floor((from + count - 1) / PAGE);
    for (let p = first; p <= last && !stop?.(); p++) {
      for (const { number, name } of await namesPage(api, MODEL, g.page + p)) if (number > from && number <= from + count) names[number - from - 1] = name;
      if (whole && group === 2) break; // from page p to the end
    }
    return names;
  }

  /** The wave lists of tones and pads with the names of samples, once they are read (settings.mcSamples: {group: {number: name}}). */
  const withNames = (wave) => ({ ...wave, wave: (label, back) => {
    const w = wave.wave(label, back);
    return { ...w, dynamic: (d, ctx, p) => {
      const o = p.offset - back, names = d[o - 1] === sampleType ? ctx?.settings?.mcSamples?.[d[o] * 4096 + d[o + 1] * 256 + d[o + 2] * 16 + d[o + 3]] : null;
      if (!names || !Object.keys(names).length) return w.dynamic(d, ctx, p);
      const list = [[0, 'OFF'], ...Object.entries(names).map(([n, s]) => [Number(n), `${num4(n)} ${s}`])], now = p.read(d);
      return { options: list.some(([v]) => v === now) ? list : [...list, [now, num4(now)]] };
    } };
  } });

  const own = groups.filter((g) => g !== 3);
  async function readNames(api) {
    const f = await api.form('Read sample names', [{ key: 'what', label: 'Samples', type: 'select', value: 'own', options: [['own', own.map((g) => GROUPS[g].label).join(' and ')], ['card', `${[...own, 3].map((g) => GROUPS[g].label).join(', ')} (longer)`]] }], 'Read',
      'The Wave lists then show the names of the samples. The manual does not name this request; it changes nothing on the unit.');
    if (!f) return false;
    const all = {};
    let n = 0;
    try {
      for (const group of f.what === 'card' ? [...own, 3] : own) {
        api.g.setBusy?.(1, `Reading the names of the ${GROUPS[group].label} samples`);
        const names = await sampleNames(api, group, 0, GROUPS[group].count, () => api.g.destroyed);
        all[group] = Object.fromEntries(names.flatMap((s, i) => (s ? [[i + 1, s]] : [])));
        n += Object.keys(all[group]).length;
      }
    } catch (err) { api.g.error(err, 'Read sample names'); return false; } finally { api.g.setBusy?.(0); }
    api.g.host.device.update({ mcSamples: { ...(api.ctx.settings?.mcSamples ?? {}), ...all } });
    api.refresh?.();
    api.toast(n ? `${n} sample names read. The Wave lists show them.` : `The ${N} has no samples there.`, n ? 'good' : 'info');
    return true;
  }

  /** The SRX board in the unit: {id, name}; id 0: none; null: no answer. */
  async function askBoard(api) {
    const answer = (raw) => dataAt(MODEL, raw, BOARD);
    let d = null;
    await api.g.client.request(Uint8Array.from(rq1(MODEL, api.ctx.deviceId, BOARD, 1)), { match: (_m, raw) => { const x = answer(raw); if (x) d = x; return !!x; }, timeout: 1500 }).catch(() => {});
    return d?.length === 23 ? { id: d[1], name: String.fromCharCode(...d.slice(7)).trim() } : null;
  }
  const checkBoard = async (api) => { const b = await askBoard(api); if (b) api.g.host.device.update({ mcBoard: b }); return b; };
  async function showBoard(api) {
    const b = await checkBoard(api);
    api.toast(!b ? `The ${N} did not answer.` : b.id ? `Expansion board: SRX-${String(b.id).padStart(2, '0')}${b.name ? ` "${b.name}"` : ''}.` : 'No expansion board in the unit.', b ? 'info' : 'warn', 8000);
    return !!b;
  }
  /** Words after a bank of an SRX board. */
  const boardNote = (id, ctx) => { const b = ctx?.settings?.mcBoard; return !b ? ' Needs this board in the unit.' : b.id === id ? ' This board is in the unit.' : ` Needs this board; the unit has ${b.id ? `SRX-${String(b.id).padStart(2, '0')}` : 'none'}.`; };

  /** The simulated unit's answers. */
  const simulate = (addr, size, reply) => {
    const key = addr.join();
    if (board && key === BOARD.join()) return [reply(BOARD, [1, 5, ...Array.from('SRX05Demo Board      ', (c) => c.charCodeAt(0))])];
    if (key !== NAMES.join()) return null;
    const page = size[1] * 128 + size[2], group = [2, 3, 1][page >> 12], from = (page & 4095) * PAGE, most = whole && group === 2 ? 2000 : PAGE;
    const there = { 1: [[1, 'Demo Beat'], [28, 'Demo Hit']], 2: [[1, 'Demo Loop'], [60, 'Demo Voice'], [2000, 'Demo Last']], 3: [] }[group].filter(([n]) => n > from && n <= from + most);
    return [...there.map(([n, s]) => reply(NAMES, [{ 1: 0x40, 2: 0, 3: 0x20 }[group], n >> 12, (n >> 8) & 15, (n >> 4) & 15, n & 15, 0, ...Array.from(s.padEnd(16), (c) => c.charCodeAt(0))])), reply(NAMES, Array(22).fill(0))];
  };
  return {
    sampleNames, withNames, askBoard, checkBoard, boardNote, simulate,
    actions: [{ label: 'Read sample names', title: 'The Wave lists then show the names of the samples', run: readNames }],
    boardAction: { label: 'Expansion board', title: 'Asks the unit which SRX board it has', run: showBoard },
  };
}
