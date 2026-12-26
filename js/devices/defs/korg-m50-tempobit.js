// A bit of an effect's data that no setting shows: the unit writes it when a tempo setting changes. The editor writes it the same way,
// so that its copy stays equal to the unit's. Read from the units' programs: every effect, MIDI Sync and BPM in all combinations.
// Rows: effect, byte, bit mask (and the beginning of the setting's name where an effect has two).
const M3 = [[10, 19, 64], [11, 21, 32], [12, 19, 4], [13, 22, 16], [15, 15, 8], [16, 20, 16], [26, 18, 1], [27, 19, 32], [32, 16, 8], [33, 18, 32], [35, 18, 1], [36, 18, 32], [38, 17, 2], [40, 20, 4], [41, 17, 1], [43, 14, 1], [44, 15, 8], [46, 15, 2], [47, 19, 32], [48, 18, 128], [52, 15, 8], [58, 21, 32], [60, 20, 32], [67, 22, 16], [68, 21, 16]];
const KROME = [[11, 19, 64], [12, 21, 32], [14, 19, 4], [15, 22, 16], [17, 15, 8], [18, 20, 16], [29, 18, 1], [33, 19, 32], [38, 16, 8], [40, 18, 32], [42, 18, 1], [47, 18, 32], [49, 17, 2], [51, 20, 4], [52, 17, 1], [54, 14, 1], [55, 15, 8], [58, 15, 2], [59, 19, 32], [60, 18, 128], [63, 15, 1], [64, 15, 8], [71, 21, 32], [73, 20, 32], [77, 15, 128], [78, 18, 16], [79, 18, 16], [80, 18, 2], [81, 22, 16], [82, 21, 16], [83, 26, 32], [135, 26, 128], [143, 19, 128], [150, 20, 16], [156, 19, 2], [161, 24, 128], [165, 20, 64], [168, 21, 64], [170, 20, 1], [171, 23, 2, '[1]'], [171, 23, 16, '[2]'], [186, 17, 8], [190, 13, 1], [191, 18, 16], [192, 18, 16]];

const table = (rows) => { const m = new Map(); for (const [t, ...x] of rows) m.set(t, [...(m.get(t) ?? []), x]); return m; };
const TABLES = { m3: table(M3), krome: table(KROME) };
const MIDI = 3999; // the BPM settings' first choice: the tempo of the MIDI clock
const BPM = /BPM ?(\(Delay\))?$/, SYNC = /^(MIDI Sync|Loop BPM Sync)$/, OWN = /\(Delay\)$|^\[/;

const ALSO = { 11: 'Sweep Mode', 17: 'Sweep Mode', 63: 'Delay Base Note' }; // Krome: these settings write the bit too

/** After setting r of effect type was written. rows: the effect's settings, read(row): its value, put(byte, mask, on). */
export function tempoBit(T, type, rows, r, read, put) {
  const krome = Boolean(T.WORDS), sync = rows.find((x) => SYNC.test(x[0])), isSync = r === sync, isBpm = BPM.test(r[0]) && !isSync;
  const also = krome && ALSO[type] === r[0];
  if (!isBpm && !also && !(krome && isSync)) return;
  for (const [byte, mask, name] of TABLES[krome ? 'krome' : 'm3'].get(type) ?? []) {
    if (name && !r[0].startsWith(name)) continue;
    const synced = !sync || read(sync) === 1;
    if (krome) {
      // on: the tempo comes from MIDI. With two tempos the LFO's one decides when MIDI Sync changes
      const bpm = isBpm ? r : rows.find((x) => x[0] === 'MIDI Sync: BPM') ?? rows.find((x) => x[0] === 'BPM') ?? rows.find((x) => BPM.test(x[0]));
      const free = !sync || isBpm && (OWN.test(r[0]) || (r[0] === 'BPM' && rows.some((x) => x[0] === 'MIDI Sync: BPM')));
      const sweep = [11, 12, 17].includes(type) ? rows.find((x) => x[0] === 'Sweep Mode') : null;
      put(byte, mask, !(also && type === 11) && read(bpm) === MIDI && (free || synced) && (!sweep || read(sweep) === sweep[6]));
    } else if (!OWN.test(r[0]) && !(r[0] === 'BPM' && rows.some((x) => x[0] === 'MIDI Sync: BPM')) && !synced) put(byte, mask, false);
  }
}
