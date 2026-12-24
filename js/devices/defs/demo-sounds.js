// Made-up sounds for simulated units (demo mode), in the shared synth model (core/mainlib/common.js). A device's own translator turns
// them into its records, so that no maker's preset is needed. `demoSounds(count, make)` gives `count` records from them in turn.
const env = (attack, decay, sustain, release) => ({ attack, decay, sustain, release });
const patch = (name, voice, osc, filter, amp, more = {}) => ({ model: 1, kind: 'patch', name, voice: { mode: voice }, osc, filter: { type: 'lpf', slope: 24, lfo1: 0, ...filter }, amp: { level: 1, env: amp }, ...more });

export const DEMO_PATCHES = [
  patch('Demo Pad', 'poly', [{ wave: 'saw', coarse: 0 }, { wave: 'saw', coarse: 0, fine: 9 }], { cutoff: 0.55, resonance: 0.12, envDepth: 0.2, env: env(0.4, 0.5, 0.6, 0.5) }, env(0.4, 0.5, 0.85, 0.55), { lfo: [{ wave: 'triangle', rate: 0.45 }], effects: { modulation: { type: 'chorus', level: 0.4 } } }),
  patch('Demo Bass', 'mono', [{ wave: 'square', coarse: -12, pulseWidth: 0.5 }, { wave: 'saw', coarse: -12, fine: 4 }], { cutoff: 0.38, resonance: 0.3, envDepth: 0.45, env: env(0, 0.3, 0.2, 0.2) }, env(0, 0.4, 0.7, 0.15)),
  patch('Demo Lead', 'legato', [{ wave: 'saw', coarse: 0 }, { wave: 'square', coarse: 12, fine: -6 }], { cutoff: 0.7, resonance: 0.2, envDepth: 0.15, env: env(0.05, 0.4, 0.5, 0.3) }, env(0.02, 0.4, 0.9, 0.25), { pitch: { lfo1: 0.03, target: 'osc1+2' }, lfo: [{ wave: 'triangle', rate: 0.6 }], effects: { delay: { type: 'delay', level: 0.3 } } }),
  patch('Demo Strings', 'poly', [{ wave: 'saw', coarse: 0, fine: -7 }, { wave: 'saw', coarse: 12, fine: 7 }], { cutoff: 0.65, resonance: 0.05, envDepth: 0, env: env(0.2, 0.4, 0.8, 0.4) }, env(0.3, 0.4, 0.9, 0.45), { effects: { reverb: { type: 'hall', level: 0.4 } } }),
  patch('Demo Pluck', 'poly', [{ wave: 'triangle', coarse: 0 }, { wave: 'square', coarse: 12, pulseWidth: 0.3 }], { cutoff: 0.3, resonance: 0.25, envDepth: 0.6, env: env(0, 0.35, 0, 0.3) }, env(0, 0.45, 0, 0.35)),
  patch('Demo Organ', 'poly', [{ wave: 'sine', coarse: 0 }, { wave: 'sine', coarse: 12 }], { cutoff: 1, resonance: 0, envDepth: 0, env: env(0, 0, 1, 0.05) }, env(0, 0, 1, 0.05)),
  patch('Demo Brass', 'poly', [{ wave: 'saw', coarse: 0 }, { wave: 'saw', coarse: 0, fine: 5 }], { cutoff: 0.42, resonance: 0.08, envDepth: 0.4, env: env(0.15, 0.4, 0.6, 0.25) }, env(0.08, 0.3, 0.9, 0.2)),
  patch('Demo Bell', 'poly', [{ wave: 'sine', coarse: 12 }, { wave: 'triangle', coarse: 19 }], { cutoff: 0.8, resonance: 0.1, envDepth: 0.1, env: env(0, 0.6, 0.1, 0.6) }, env(0, 0.65, 0, 0.65)),
  patch('Demo Sweep', 'poly', [{ wave: 'saw', coarse: 0 }, { wave: 'saw', coarse: -12, fine: 11 }], { cutoff: 0.25, resonance: 0.55, envDepth: 0.65, env: env(0.6, 0.6, 0.3, 0.6) }, env(0.2, 0.4, 1, 0.6), { lfo: [{ wave: 'triangle', rate: 0.3 }] }),
  patch('Demo Wind', 'poly', [{ wave: 'noise' }, { wave: 'saw', coarse: 0, on: false }], { cutoff: 0.5, resonance: 0.5, envDepth: 0, lfo1: 0.2, env: env(0.3, 0.3, 0.8, 0.5) }, env(0.5, 0.4, 0.8, 0.6), { lfo: [{ wave: 'triangle', rate: 0.2 }] }),
];

/** `count` records of a device: `make(patch)` builds one from a made-up sound. Each is a copy. */
export function demoSounds(count, make) {
  const made = DEMO_PATCHES.map((p) => make(structuredClone(p)));
  return Array.from({ length: count }, (_, n) => Uint8Array.from(made[n % made.length]));
}

// ------------------------------------------------------------------ drum kits
const KEYS = 'kick kick stick snare clap snare tom hat tom hat tom hat tom tom crash tom ride china bell tamb splash cowbell crash vibra ride bongo bongo conga conga conga timbale timbale agogo agogo cabasa maracas whistle whistle guiro guiro claves block block cuica cuica triangle triangle'.split(' ');
const FIND = { // a unit's sounds of each kind, by their names; the first that finds any
  kick: [/kick|kik|bass ?dr|\bbd/i], snare: [/snare|snr|\bsd/i], stick: [/stick|rim/i, /snare|snr/i], clap: [/clap|snap/i, /snare|snr/i], hat: [/hat|hh\b/i, /cym/i], tom: [/tom/i],
  crash: [/crash|crsh/i, /cym/i], ride: [/ride/i, /cym/i], bell: [/bell|ride/i, /cym/i], china: [/china|crash/i, /cym/i], splash: [/splash|crash/i, /cym/i],
};
const PERCUSSION = [/perc|prc|conga|bongo|cowb|clave|shak|tamb|agogo|timb|guiro|block|tri/i];
/** The made-up kit n over a unit's sounds (their names, group words included): [{ note, kind, sound (index), level 0-1, pan -1..1, muteGroup }]
 * for keys 35-81. Another n takes other sounds of the same kinds. */
export function demoKit(n, names) {
  const pools = new Map();
  const pool = (kind) => {
    if (!pools.has(kind)) { const all = [...names.keys()], hit = [...(FIND[kind] ?? [new RegExp(kind, 'i'), ...PERCUSSION])].map((re) => all.filter((i) => re.test(names[i]))).find((l) => l.length); pools.set(kind, hit ?? all); }
    return pools.get(kind);
  };
  return KEYS.map((kind, i) => { const p = pool(kind), side = ((i * 5) % 7) - 3; return { note: 35 + i, kind, sound: p[(n * 7 + i) % p.length], level: kind === 'kick' || kind === 'snare' ? 0.95 : 0.7 + ((i + n) % 3) * 0.08, pan: kind === 'kick' || kind === 'snare' ? 0 : side / 4, muteGroup: kind === 'hat' ? 1 : 0 }; });
}
export const DEMO_KIT_NAMES = ['Demo Studio', 'Demo Room', 'Demo Dance', 'Demo Jazz', 'Demo Rock', 'Demo Latin', 'Demo Dry', 'Demo Big'];
