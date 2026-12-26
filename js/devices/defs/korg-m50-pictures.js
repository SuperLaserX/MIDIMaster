// Korg M50 family: the envelope graphs of the EG cards, the curves of the equalizers.

/** The cards of the three-band equalizer: shelves at 80 Hz and 10 kHz, a middle band to move. One card name stands on several tabs. */
export const EQ_INFO = Object.fromEntries(['EQ', 'Drum Track EQ'].map((g) => [g, {
  eq: (ps) => {
    const k = (t) => ps.find((p) => p.label.endsWith(t))?.key, off = k('Bypass');
    return k('Mid Gain') ? { range: 18, bands: [{ type: 'lowshelf', freq: 80, gain: k('Low Gain'), label: 'Low', off }, { type: 'peak', freq: k('Mid Frequency'), gain: k('Mid Gain'), label: 'Mid', off }, { type: 'highshelf', freq: 10000, gain: k('High Gain'), label: 'High', off }] } : null;
  },
}]));

/** Cards named "Pitch EG", "Filter EG (OSC1)", "Amp EG (OSC2)" -> groupInfo entries. */
export function envelopeOf(params) {
  const cards = new Map();
  for (const p of params) if (/^(Pitch|Filter|Amp) EG( \(OSC\d\))?$/.test(p.group)) { if (!cards.has(p.group)) cards.set(p.group, {}); cards.get(p.group)[p.label] = p.key; }
  return Object.fromEntries([...cards].map(([g, k]) => [g, {
    envelope: /^Pitch/.test(g)
      ? { times: [k['Attack Time'], k['Decay Time'], k['Slope Time'], k['Release Time']], levels: [k['Attack Level'], k['Break Level'], 0, k['Release Level']], start: k['Start Level'], sustain: 2, bipolar: true }
      : { times: [k['Attack Time'], k['Decay Time'], k['Slope Time'], k['Release Time']], levels: [k['Attack Level'], k['Break Level'], k['Sustain Level'], k['Release Level'] ?? 0], start: k['Start Level'], sustain: 2, ...(/^Filter/.test(g) ? { bipolar: true } : {}) },
  }]));
}
