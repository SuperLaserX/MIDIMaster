// Roland SPD-30: a phrase (PHRASE/PHRASE01.BIN on the USB memory, and in a backup) and the groove model.
//
//   0     'phrs', name (16), 14h a value of 0 or 4 whose meaning is not known (kept)
//   20h   three parts of 16 bytes: kit from 0, level 0-100 (the unit has room for eight)
//   A0h   u16 beats, u16 beat unit, u16 measures, u16 tempo x 100, u16 the part chosen
//   AAh   256 bytes, 1 = off: part x 13 + pad (12 pads, then the hi-hat pedal). 1AAh the same places, 1 = the part has hits on that pad: made new with every change
//   32Ah  u32 number of events, then 12 bytes each: u16 ticks to the NEXT event (480 a quarter note), what it is, 9 bytes
//           8Ah start, 80h a rest (the first one ends with FFh), 8Ch end. The ticks add up to the length
//           97h a hit [part + 40h (recorded), 0, 0, pad, force, u16 how far the hi-hat pedal was down (other pads: 80h), 0, 0], 99h the pedal moves [part + 40h, 0, 0, pad, value ..]
//           others are kept as they are
// From the unit's own recorder, reader and check (tools/roland/td/spd30.mjs); docs/devices/roland-spd30.md.
export const PPQ = 480, HEAD = 0x32a, EVENT = 12, PARTS = 3, PART_AT = 0x20, MUTE_AT = 0xaa, USED_AT = 0x1aa, SPOTS = 13, MAX_BARS = 97;
/** What a phrase plays, the pads of the unit first: [name, number in an event, place in a kit (pad, side), the note a new kit gives it]. */
export const HITS = [...[1, 2, 3, 4, 5, 6, 7, 8].map((n, i) => [`Pad ${n}`, i, i, 0, 60 + i]), ...[[36, 35], [38, 40], [46, 26], [51, 53]].flatMap((n, i) => n.map((note, side) => [`Ext ${i + 1} ${side ? 'rim' : 'head'}`, 9 + 2 * i + side, 8 + i, side, note]))];
const BY_CODE = new Map(HITS.map((h) => [h[1], h])), BY_NOTE = new Map(HITS.map((h) => [h[4], h])), HIHAT = [13, 14], RECORDED = 0x40, OPEN = 0x80;
const u16 = (d, o) => (d[o] << 8) | d[o + 1], put16 = (d, o, v) => { d[o] = (v >> 8) & 255; d[o + 1] = v & 255; }, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
export const PART_KEYS = ['part1', 'part2', 'part3'];
export const kitOfPart = (head, p) => head[PART_AT + 16 * p];
export const parts = (head) => PART_KEYS.map((key, i) => ({ key, label: `Part ${i + 1}`, kind: 'drum', channel: 9, kit: `kit${head ? kitOfPart(head, i) : 0}` }));
export const barOf = (beats, unit) => Math.round(4 * PPQ * beats / (unit || 4));
export const lengthOf = (head) => Math.max(1, u16(head, 0xa4)) * barOf(u16(head, 0xa0) || 4, u16(head, 0xa2));
/** A hit has no length on the unit: one of the editor's own, so that it can be seen. */
export const GATE = 60;

export function toModel(name, head, file) {
  const events = []; let tick = 0;
  for (let o = 0; o + EVENT <= file.length; o += EVENT) {
    const dt = u16(file, o), what = file[o + 2], p = file[o + 3] & 63, part = PART_KEYS[p], hit = BY_CODE.get(file[o + 6]);
    if (what === 0x97 && part && hit && file[o + 7]) events.push({ part, tick, note: hit[4], vel: Math.min(127, file[o + 7]), gate: GATE, own: [file[o + 3] & 0xc0, file[o + 8], file[o + 9]] });
    else if (what === 0x99 && part && file[o + 6] === HIHAT[0]) events.push({ part, tick, ctl: 'pedal', value: file[o + 7] & 127, own: [file[o + 3] & 0xc0] });
    else if (![0x80, 0x8a, 0x8c].includes(what)) events.push({ part: part ?? PART_KEYS[0], tick, ctl: 'other', value: what, raw: [...file.subarray(o + 2, o + EVENT)] });
    tick += dt;
  }
  return { name, ppq: PPQ, length: lengthOf(head), timeSig: [u16(head, 0xa0) || 4, u16(head, 0xa2) || 4], tempo: u16(head, 0xa6) / 100, parts: parts(head), events };
}
/** The events of the model as the unit has them. */
export function toFile(p) {
  const list = p.events.map((e, i) => [e, i]).filter(([e]) => e.tick >= 0 && e.tick < p.length).sort((x, y) => x[0].tick - y[0].tick || x[1] - y[1]).map(([e]) => e), out = [], pedal = [0, 0, 0];
  const event = (dt, body) => { out.push(dt >> 8, dt & 255, ...body, ...new Array(EVENT - 2 - body.length).fill(0)); };
  /** One event and the time to the next one, with rests when it is longer than an event can say. */
  const timed = (gap, body) => { event(Math.min(gap, 0xffff), body); for (let left = gap - 0xffff; left > 0; left -= 0xffff) event(Math.min(left, 0xffff), [0x80]); };
  event(0, [0x8a]); timed(list[0]?.tick ?? p.length, [0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0xff]);
  list.forEach((e, i) => {
    const n = Math.max(0, PART_KEYS.indexOf(e.part)); let body;
    if (e.raw) body = [...e.raw];
    else if (e.ctl === 'pedal') { pedal[n] = clamp(e.value, 0, 127); body = [0x99, n | (e.own?.[0] ?? RECORDED), 0, 0, HIHAT[0], pedal[n]]; } else {
      const hit = BY_NOTE.get(e.note); if (!hit) throw new Error(`No pad of the SPD-30 stands for note ${e.note}.`);
      const foot = HIHAT.includes(hit[1]), own = e.own && (foot || e.own[2] === OPEN) ? e.own : [e.own?.[0] ?? RECORDED, 0, foot ? pedal[n] : OPEN]; // a hit moved to another pad gets the values of its new pad
      body = [0x97, n | own[0], 0, 0, hit[1], clamp(e.vel ?? 100, 1, 127), own[1], own[2]];
    }
    timed((list[i + 1]?.tick ?? p.length) - e.tick, body);
  });
  event(0, [0x8c]); return Uint8Array.from(out);
}
/** The pads each part has hits on, as the unit's own check of a phrase counts them. */
export function mark(head, file) {
  const d = Uint8Array.from(head); d.fill(0, USED_AT, USED_AT + 256);
  for (let o = 0; o + EVENT <= file.length; o += EVENT) if (file[o + 2] === 0x97) { const hit = BY_CODE.get(file[o + 6]); if (hit) d[USED_AT + SPOTS * (file[o + 3] & 63) + hit[2]] = 1; }
  return d;
}
/** The settings of a phrase with what the model holds of them. */
export function toHead(head, p, file) {
  const d = Uint8Array.from(head); put16(d, 0xa0, p.timeSig[0]); put16(d, 0xa2, p.timeSig[1]); put16(d, 0xa4, clamp(Math.ceil(p.length / barOf(...p.timeSig)), 1, 999)); put16(d, 0xa6, clamp(p.tempo * 100, 4000, 26000));
  return mark(d, file);
}
export const ticksOf = (file) => { let t = 0; for (let o = 0; o + EVENT <= file.length; o += EVENT) t += u16(file, o); return t; };
/** A phrase whose settings changed (measures, beats): its events cut or filled to fit. */
export function fit(head, file) { const f = ticksOf(file) === lengthOf(head) && file.length ? file : toFile(toModel('', head, file)); return { head: mark(head, f), file: f }; }
