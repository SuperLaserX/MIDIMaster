// The effects of the Yamaha CK and YC (docs/devices/yamaha-ck61.md): what the two knobs of each set.
export const FX = {
  'G Chorus': ['Depth', 'Speed'], 'SPX Chorus': ['Depth', 'Speed'], Symphonic: ['Depth', 'Speed'], '816 Chorus': ['Depth', 'Speed'], 'VCM Flanger': ['Depth and feedback', 'Speed'], 'Cross FB Flanger': ['Depth and feedback', 'Speed'], 'VCM Stereo Phaser': ['Depth and feedback', 'Speed'],
  'Small Phaser': ['Kind (left / right)', 'Speed'], Max90: ['Feedback (left / right)', 'Speed'], 'Dual Phaser': ['Speed of phaser 1', 'Speed of phaser 2'], Tremolo: ['Depth', 'Speed'], 'Auto Pan': ['Width', 'Speed'], 'Simple Rotary': ['Volume and distortion', 'Speed'],
  'British Combo': ['Distortion', 'Brilliance'], 'British Lead': ['Distortion', 'Treble'], 'Small Stereo': ['Distortion', 'Presence'], Compressor: ['Threshold', 'Output volume'], 'Tone Control': ['Low', 'High'], '1 Band EQ Narrow': ['Gain', 'Frequency'], '1 Band EQ Wide': ['Gain', 'Frequency'],
  'Auto Wah': ['Resonance', 'Speed'], 'Touch Wah': ['Sensitivity', 'Resonance'], 'Pedal Wah': ['Distortion', 'Resonance'], 'Cross Delay': ['Depth and feedback', 'Time'], 'Digital Delay': ['Depth and feedback', 'Time'], 'Analog Delay': ['Feedback', 'Time'], 'Room Reverb': ['Depth', 'Time'], 'Hall Reverb': ['Depth', 'Time'], 'Reverse Reverb': ['Depth', 'Time'],
  'Ring Modulator': ['Depth', 'Frequency'], Slicer: ['Gate time', 'Fineness'], 'LP Filter': ['Cutoff', 'Resonance'], 'HP Filter': ['Cutoff', 'Resonance'], 'Lo-Fi': ['Coarseness', 'Sampling frequency'], 'Damper Resonance': ['Depth', 'Damper openness'], 'Harmonic Enhancer': ['Filter cutoff', 'Level'],
  'Tempo Delay': ['Depth', 'Rate'], 'Looper Delay': ['Depth', 'Rate'], 'GS1 Ensemble': ['Depth', 'Speed'], // (YC only)
};
/** For `dynamic`: the name of knob n (0 depth, 1 rate) of the effect that byte o chooses from the list. */
export const knobOf = (list, o, n) => (d) => { const t = FX[list[d[o]]]?.[n]; return t ? { hidden: false, label: t } : { hidden: true }; };
