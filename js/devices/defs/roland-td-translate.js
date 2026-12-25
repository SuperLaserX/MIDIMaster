// Roland TD-20 and TD-12 drum kits and percussion sets <-> the shared model (core/mainlib/common.js).
// A kit is its sounds (a head and a rim for each pad) as rhythm notes, a percussion set its 128 notes: instrument, level, pan, sends.
// Everything else (V-Edit, compressors, equalizers, the effects) travels in `extra`: the same module gets every byte, the other one all it has too
// (the two have the same instruments and the same layout of a pad).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';

/** siblings(): { D, M } of the other modules whose kits are known here. */
export function tdTranslate(id, M, D, siblings = () => []) {
  const FAMILY = 'roland-td20', SIZE = M.B.objects.kits.size, SOUNDS = M.SOUNDS.length;
  const exact = (what, d) => ({ family: FAMILY, model: id, what, data: toBase64(d), match: hashBytes(d) });
  const own = (c, what) => (c?.extra?.family === FAMILY && c.extra.what === what ? fromBase64(c.extra.data) : null);
  /** A kit of the other module: its sounds, settings and effect by their names. A pad this one does not have is left out, one the other does not have is off. */
  function fromSibling(d, T) {
    const out = M.firstKit(), { D: E, M: N } = T;
    const first = D.KIT.filter((r) => r[0] > 1000).map((r) => [r[2], out[r[2]]]); // what only this module has
    out.set(d.subarray(0, 0x31));
    for (const r of E.KIT) if (r[0] > 1000) out[r[2]] = 0;
    for (const [at, v] of first) out[at] = v;
    for (const r of D.KIT) if (r[0] >= 274 && r[0] < 1000) out[r[2]] = d[r[2]];
    const name = (Q, t) => Q.LISTS[Q.KIT.find((r) => r[0] === 198)[8]].split('|')[t], t = upTo(D.MFX.length).findIndex((k) => name(D, k) === name(E, d[0x31]));
    M.setMfx(out, Math.max(0, t));
    if (t >= 0) { out[0x32] = d[0x32]; out.set(d.subarray(0x34, 0x54), 0x34); } else out[0x30] = 0;
    for (let s = 0; s < SOUNDS; s++) {
      const from = N.SOUNDS.indexOf(M.SOUNDS[s]);
      if (from < 0) { M.setInst(out, s, OFF); continue; }
      out.set(d.subarray(N.padAt(from), N.padAt(from) + M.PAD_SIZE), padAt(s));
      const o = padAt(s), p = M.u16(out, o + 0x1c), user = N.USER;
      M.put16(out, o + 0x1c, p > 0 && p <= user ? patternNamed(E.PATTERNS[p - 1]) : p > user ? p - user + M.USER : 0);
      out[o + 0x12] = 128 - Math.round((128 - out[o + 0x12]) / STEP) * STEP;
    }
    const lost = N.PADS.filter((p) => !M.PADS.includes(p));
    return { data: out, lost: [...(lost.length ? [`the pads ${lost.join(', ')}`] : []), ...(t < 0 && d[0x30] ? [`the effect ${name(E, d[0x31])}`] : [])] };
  }
  const STEP = -D.PAD.find((r) => r[0] === 95)[6], patternNamed = (name) => D.PATTERNS.indexOf(name) + 1;
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const s8 = (v) => (v << 24) >> 24;
  const { padAt, u16, upTo, OFF } = M;

  /** The instrument a drum note of any kit stands for, when its name says nothing: by the General MIDI drum map. */
  const GM = [[[35, 36], 0], [[37, 38, 39, 40], 70], [[41, 43, 45, 47, 48, 50], 150], [[42, 44, 46], 292], [[49, 57], 310], [[55], 330], [[52], 340], [[51, 53, 59], 349]];
  const instForNote = (note) => GM.find(([n]) => n.includes(note))?.[1] ?? 383;
  function instOf(n) {
    const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '').trim();
    const k = name ? D.INSTS.findIndex((x) => x.toLowerCase() === name.toLowerCase()) : -1;
    if (k >= 0) return [k, true];
    const near = name ? nearestName(name, D.INSTS) : -1;
    return [near >= 0 ? near : instForNote(n.note), false];
  }

  const soundNote = (d, s) => { const v = d[padAt(s) + 0x18]; return v < 128 ? v : null; };
  function kitToCommon(d) {
    const notes = upTo(SOUNDS).flatMap((s) => {
      const o = padAt(s), k = u16(d, o + 12), note = soundNote(d, s);
      return k >= OFF || note === null ? [] : [{ note, label: M.SOUNDS[s], name: D.INSTS[k], level: d[o + 0x10] / 127, pan: s8(d[o + 0x11]) / 15, sends: { reverb: d[o + 0x14] / 127 } }];
    });
    const effects = d[0x28] ? { reverb: { type: 'Room', level: d[0x2e] / 127 } } : {};
    return { model: COMMON_MODEL, kind: 'rhythm', name: M.nameOf(d), notes, effects, extra: exact('kit', d) };
  }
  /** The sound a note of a General MIDI drum kit goes to; the rest go to the AUX pads in turn, the heads first. */
  const at = (name) => M.SOUNDS.indexOf(name), named = Object.entries({ 35: 'KICK RIM', 36: 'KICK HEAD', 38: 'SNARE HEAD', 40: 'SNARE RIM', 48: 'TOM1 HEAD', 50: 'TOM1 RIM', 47: 'TOM2 HEAD', 45: 'TOM2 RIM', 43: 'TOM3 HEAD', 41: 'TOM4 HEAD', 42: 'HIHAT HEAD', 46: 'HIHAT RIM',
    49: 'CRSH1 HEAD', 55: 'CRSH1 RIM', 57: 'CRSH2 HEAD', 52: 'CRSH2 RIM', 51: 'RIDE HEAD', 53: 'RIDE RIM', 59: 'EDGE HEAD' });
  const PLACE = Object.fromEntries(named.map(([n, name]) => [n, at(name) < 0 ? at('TOM3 RIM') : at(name)]));
  const AUX = ['HEAD', 'RIM'].flatMap((s) => M.SOUNDS.flatMap((x, i) => (x.startsWith('AUX') && x.endsWith(s) ? [i] : [])));
  function kitFromCommon(c, base) {
    const r = emptyReport(), mine = own(c, 'kit'), other = mine && siblings().find((T) => T.M.B.objects.kits.size === mine.length);
    if (mine?.length === SIZE) { r.mapped.push('the whole kit'); return { data: mine, report: r }; }
    if (other) { const { data, lost } = fromSibling(mine, other); r.mapped.push(`the kit of the ${other.M.NAME}: instruments, V-Edit, equalizers, compressors, effects`); r.dropped.push(...lost); return { data, report: r }; }
    const d = Uint8Array.from(base?.length === SIZE ? base : M.firstKit()), notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
    if (c?.name) M.putName(d, 0, c.name);
    const taken = new Map(), rest = [];
    for (const n of notes) { const s = PLACE[n.note]; if (s !== undefined && !taken.has(s)) taken.set(s, n); else rest.push(n); }
    for (const s of AUX) if (rest.length) taken.set(s, rest.shift());
    let named = 0;
    if (taken.size) for (let s = 0; s < SOUNDS; s++) if (!taken.has(s)) M.setInst(d, s, OFF);
    for (const [s, n] of taken) {
      const [k, exactly] = instOf(n), o = padAt(s);
      if (exactly) named++;
      M.setInst(d, s, k);
      d[o + 0x18] = n.note;
      if (num(n.level)) d[o + 0x10] = clamp(n.level * 127, 0, 127);
      if (num(n.pan)) d[o + 0x11] = clamp(n.pan * 15, -15, 15) & 255;
      if (num(n.sends?.reverb)) d[o + 0x14] = clamp(n.sends.reverb * 127, 0, 127);
    }
    report(r, taken.size, named, rest.length ? `${rest.length} more drum note(s): a kit has ${SOUNDS} sounds` : null);
    return { data: d, report: tidy(r) };
  }
  function report(r, all, named, left) {
    if (!all) { r.dropped.push('no drum notes in the source sound'); return; }
    if (named) r.mapped.push(`${named} instrument(s) by name`);
    if (all > named) r.approximated.push(`${all - named} instrument(s) by the nearest name or by their note: listen and choose`);
    r.mapped.push('level, pan and reverb send');
    r.dropped.push('pitch, filters and envelopes of single drums');
    if (left) r.dropped.push(left);
  }

  function percToCommon(d) {
    const notes = upTo(128).flatMap((note) => {
      const o = M.percAt(note), k = u16(d, o);
      return k >= OFF ? [] : [{ note, name: D.INSTS[k], level: d[o + 4] / 127, pan: s8(d[o + 5]) / 15, sends: { chorus: d[o + 7] / 127, reverb: d[o + 8] / 127 } }];
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: M.nameOf(d), notes, extra: exact('perc', d) };
  }
  function percFromCommon(c, base) {
    const r = emptyReport(), mine = own(c, 'perc');
    if (mine?.length === M.B.objects.percs.size) { r.mapped.push('the whole percussion set'); return { data: mine, report: r }; }
    const d = Uint8Array.from(base?.length === M.B.objects.percs.size ? base : M.firstPerc()), notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
    if (c?.name) M.putName(d, 0, c.name);
    if (notes.length) for (let n = 0; n < 128; n++) M.put16(d, M.percAt(n), OFF);
    let named = 0;
    for (const n of notes) {
      const [k, exactly] = instOf(n), o = M.percAt(n.note);
      if (exactly) named++;
      M.put16(d, o, k);
      if (num(n.level)) d[o + 4] = clamp(n.level * 127, 0, 127);
      if (num(n.pan)) d[o + 5] = clamp(n.pan * 15, -15, 15) & 255;
      if (num(n.sends?.chorus)) d[o + 7] = clamp(n.sends.chorus * 127, 0, 127);
      if (num(n.sends?.reverb)) d[o + 8] = clamp(n.sends.reverb * 127, 0, 127);
    }
    report(r, notes.length, named, null);
    return { data: d, report: tidy(r) };
  }
  return {
    instForNote, kitToCommon, kitFromCommon, percToCommon, percFromCommon,
  };
}
