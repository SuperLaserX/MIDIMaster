// The Pattern page (notes) of the Alesis Micron and the Akai Miniak (def.groove): the notes and wheel movements of patterns (sequences)
// and of rhythms, whose up to ten drums each hold a pattern of their own.
//
// The unit counts 2048 steps in a bar of 4/4. The page counts three times as fine, so that grids of 12 and 24 steps in a bar
// have whole numbers. A pattern's notes are distances from the key played: middle C (60) stands for the key itself. In a rhythm
// every drum has one row; a beat's own distance (drums can play tuned) stays with it.
import { word, put } from './alesis-ion-common.js';
import { patternAt, rhythmAt, readEvents, writeEvents, drumEvents, field, BAR } from './alesis-micron-objects.js';

const FINE = 3, PPQ = (BAR / 4) * FINE, KEY = 60, ROW = 36, KINDS = ['m1', 'm2', 'bend'], CENTER = 0x2000;
const at = { length: field(48, 3), rhythmLength: field(16, 3) };
const shape = (bits) => (BAR >> 2) * 2 ** bits; // 1/4 bar ... 16 bars
const LENGTHS = ['1/4 bar', '1/2 bar', '1 bar', '2 bars', '4 bars', '8 bars', '16 bars'];
const limit = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

/** The events of the image as the page draws them: a note's `shift` is its own distance on a drum row. */
function read(type, d, { PATTERN }) {
  const events = [];
  const add = (part, from, notes, controls, drum) => {
    const e = readEvents(d, from, notes, controls), mark = drum === null ? '' : `@${drum}`;
    for (const x of e.notes) events.push(drum === null ? { part, tick: x.time * FINE, note: limit(KEY + x.note, 0, 127), vel: limit(x.velocity, 1, 127), gate: Math.max(1, x.length * FINE) } : { part, tick: x.time * FINE, note: ROW + drum, vel: limit(x.velocity, 1, 127), gate: Math.max(1, x.length * FINE), shift: x.note });
    for (const x of e.controls) events.push({ part, tick: x.time * FINE, ctl: `${KINDS[x.kind] ?? `k${x.kind}`}${mark}`, value: x.value });
  };
  if (type === PATTERN) add('notes', patternAt.events, word(d, patternAt.notes), word(d, patternAt.controls), null);
  else for (let i = 0; i < word(d, rhythmAt.count); i++) { const [from, n, c] = drumEvents(d, i); add('drums', from, n, c, i); }
  return events.sort((a, b) => a.tick - b.tick);
}
/** Events of the page in an image. Notes past the end stay, as on the unit: they play again when it is made longer. */
function write(type, base, pattern, { PATTERN }) {
  const span = pattern.length / FINE, bits = Math.max(0, LENGTHS.findIndex((_, i) => shape(i) >= span)), byTime = (a, b) => a.time - b.time;
  const pack = (drum) => {
    const notes = [], controls = [];
    for (const e of pattern.events) {
      const time = Math.floor(e.tick / FINE);
      if (time < 0 || time > 0x7fff) continue;
      if (e.ctl !== undefined) { const [k, n] = String(e.ctl).split('@'), kind = KINDS.indexOf(k); if (kind >= 0 && (drum === null || Number(n) === drum)) controls.push({ time, kind, value: limit(e.value, 0, 0x3fff) }); }
      else if (drum === null || e.note === ROW + drum) notes.push({ time, length: limit(e.gate / FINE, 0, 0xffff), note: drum === null ? e.note - KEY : e.shift ?? 0, velocity: limit(e.vel, 1, 127) });
    }
    return { notes: notes.sort(byTime), controls: controls.sort(byTime) };
  };
  const join = (head, blocks) => { const out = new Uint8Array(head.length + blocks.reduce((s, b) => s + b.length, 0)); out.set(head); let i = head.length; for (const b of blocks) { out.set(b, i); i += b.length; } return out; };
  if (type === PATTERN) {
    const head = base.slice(0, patternAt.events), e = pack(null);
    at.length.set(head, bits, 16); put(head, patternAt.notes, e.notes.length); put(head, patternAt.controls, e.controls.length);
    return join(head, [writeEvents(e)]);
  }
  const head = base.slice(0, rhythmAt.events), blocks = [];
  at.rhythmLength.set(head, bits, 16);
  for (let i = 0; i < word(head, rhythmAt.count); i++) { const x = rhythmAt.drum(i), e = pack(i); at.rhythmLength.set(head, bits, x + 44); put(head, x + 48, e.notes.length); put(head, x + 52, e.controls.length); blocks.push(writeEvents(e)); }
  return join(head, blocks);
}

/** K: what alesis-micron-common.js knows of the unit. Returns { def: def.groove, read, write, demo }. */
export function micronGroove(K) {
  const { PATTERN, RHYTHM, NEW, BANK } = K, R = 10; // banks 0-3 patterns, 10-13 rhythms
  const banks = [...[PATTERN, RHYTHM].flatMap((t) => Array.from({ length: K.banks[t] }, (_, b) => [b + (t === RHYTHM ? R : 0), `${K.words[t][1]} ${b * BANK + 1}-${(b + 1) * BANK}`])), [NEW, `New ${K.lower(PATTERN)}`], [NEW + 1, 'New rhythm']];
  const place = (bank) => (bank >= NEW ? [bank === NEW ? PATTERN : RHYTHM, NEW] : bank >= R ? [RHYTHM, bank - R] : [PATTERN, bank]);
  const kits = new Map();
  const drumLabel = (d, i) => { const at_ = rhythmAt.drum(i) + 8; let s = ''; for (let k = 0; k < 16 && d[at_ + k]; k++) s += String.fromCharCode(d[at_ + k]); return `Drum ${K.drumLetter(i)}${s ? `: ${s.replace(/[^ -~]/g, ' ')}` : ''}`; };
  function toPattern(type, d, slot) {
    const drums = type === RHYTHM ? word(d, rhythmAt.count) : 0, length = (type === PATTERN ? at.length : at.rhythmLength).get(d, 16);
    const kit = `rhythm ${slot}`, key = type === PATTERN ? { key: 'notes', label: 'Notes', kind: 'melodic' } : { key: 'drums', label: 'Drums', kind: 'drum', kit };
    if (drums) kits.set(kit, { key: kit, label: 'Drums', map: Array.from({ length: drums }, (_, i) => ({ note: ROW + i, sound: drumLabel(d, i), label: drumLabel(d, i) })) });
    return { name: K.getName(d), ppq: PPQ, timeSig: [4, 4], tempo: 120, swing: 0.5, length: shape(length) * FINE, parts: [key], events: read(type, d, K), type, image: d };
  }
  const toImage = (pattern) => { const type = pattern.type ?? PATTERN, d = write(type, pattern.image ?? K.init[type](), pattern, K); if (pattern.name) K.setName(d, pattern.name); return d; };
  const wheels = (names) => names.map(([key, label], i) => ({ key, label, min: 0, max: 0x3fff, format: i === 2 ? (v) => `${v > CENTER ? '+' : ''}${Math.round(((v - CENTER) / CENTER) * 100)} %` : (v) => `${Math.round((v / 0x3fff) * 100)} %` }));
  const controls = [['m1', K.wheels[0]], ['m2', K.wheels[1]], ['bend', 'Pitch wheel']];
  return {
    read, write, toPattern, toImage,
    demo(type, d, n) {
      const events = type === PATTERN ? Array.from({ length: 8 }, (_, i) => ({ part: 'notes', tick: (i * PPQ) / 2, note: KEY + [0, 7, 12, 3][(i + n) % 4], vel: 100, gate: PPQ / 4 })) : Array.from({ length: 16 }, (_, i) => i).flatMap((i) => [i % 4 === 0 ? 0 : i % 8 === 4 ? 1 : -1, i % 2 ? -1 : 2].filter((k) => k >= 0).map((k) => ({ part: 'drums', tick: (i * PPQ) / 4, note: ROW + k, vel: 100, gate: PPQ / 8, shift: 0 })));
      return write(type, d, { length: BAR * FINE, events }, K);
    },
    def: {
      pages: ['pattern'],
      parts: [{ key: 'notes', label: 'Notes', kind: 'melodic' }],
      ppq: PPQ, kitsLocal: true,
      kits: (kit) => kits.get(kit) ?? { key: kit, label: 'Drums', map: [] },
      patterns: {
        label: 'Notes', banks, count: (b) => (b >= NEW ? 1 : BANK),
        slotLabel: (b, i) => { const [t, bank] = place(b); if (bank === NEW) return 'New'; const n = K.numberAt(bank, i); return `${K.pp3(n)} ${K.nameOf(null, t, n)}`.trimEnd(); },
        read: async (api, b, i) => { const [t, bank] = place(b); if (bank === NEW) return toPattern(t, K.init[t](), `new ${t}`); const n = K.numberAt(bank, i); return toPattern(t, await K.must(api, t, n), n); },
        offline: (b) => b >= NEW,
        empty: (b, i) => { const [t] = place(b); return toPattern(t, K.init[t](), `new ${t} ${i}`); },
        writable: () => true,
        /** The unit files by name: a number keeps the name it has, "new" files under the pattern's own. */
        write: async (api, b, i, pattern) => {
          const [t, bank] = place(b), d = toImage(pattern);
          if ((pattern.type ?? PATTERN) !== t) throw new Error(`This is a ${K.lower(pattern.type ?? PATTERN)}: select a number of the ${K.words[pattern.type ?? PATTERN][1].toLowerCase()}`);
          if (bank !== NEW) await K.must(api, t, K.numberAt(bank, i));
          api.send(K.store(t, bank, i, api.ctx, d));
          const kept = await K.stored(t, api, bank, i, d);
          if (!kept) throw new Error(`The ${K.lower(t)} was not found again after sending: is memory protection off on the unit?`);
        },
        toSyx: (pattern) => K.store(pattern.type ?? PATTERN, NEW, 0, null, toImage(pattern)),
        grids: [[PPQ, '1/4'], [PPQ / 2, '8 steps/bar'], [PPQ / 3, '12 steps/bar'], [PPQ / 4, '16 steps/bar'], [PPQ / 6, '24 steps/bar'], [PPQ / 8, '32 steps/bar']],
        lengths: LENGTHS.map((t, i) => [shape(i) * FINE, t]), lengthTicks: true,
        limits: { grid: 1, length: shape(6) * FINE, velocity: [1, 127], maxGate: 0xffff * FINE },
        note: (b) => { const [t, bank] = place(b); return `${t === PATTERN ? 'Middle C (60) is the key that is played; other notes keep their distance from it.' : 'One row for each drum; drums are added on the Rhythm settings page.'} ${bank === NEW ? 'Send stores it as a new one.' : 'Send stores it over this number.'} The program, the type and the grid are on the ${K.words[t][0]} page.`; },
      },
      motion: { controls: (pattern) => (pattern?.type !== RHYTHM ? wheels(controls) : (kits.get(pattern.parts[0]?.kit)?.map ?? []).flatMap((m, i) => controls.map(([k, l]) => [`${k}@${i}`, `${K.drumLetter(i)} ${l}`])).flatMap((c, i) => wheels(controls.map(() => c)).slice(i % 3, (i % 3) + 1))) },
    },
  };
}
