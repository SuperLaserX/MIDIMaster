// Simple programs of our own for the Eventide H7600, H8000 and Orville: starting points, and what a sound of another device becomes.
const text = (...l) => `${l.join('\r\n')}\r\n`;
const KNOB = (name, statement, tag, min, max, step, v) => `KNOB ${name} "${statement}" "${tag}" ${min} ${max} ${step} ${v}`;
const PERCENT = (name, label, v, max = 100) => `PERCENTKNOB ${name} "${label}: %3.0f %%" "${label.slice(0, 8)}" 0 ${max} 1 ${v}`;
const OUT = (wetL, wetR) => ['C_SUBTRACT dry 1.0000 mix-out', `MIX outL adc-in1 ${wetL} dry-out mix-out`, `MIX outR adc-in2 ${wetR} dry-out mix-out`];
const head = (title, tag, ...objects) => [`HEADM adc 2 2 outL-out outR-out "${title}" "" 1 main-obj`, `MENUPAGE main "${tag}" "${tag}" ${objects.length} ${objects.map((o) => `${o}-obj`).join(' ')}`];
const TAIL = 'TAIL MIDIMaster';

export const STARTS = {
  through: { label: 'Through', text: text('HEADM adc 2 2 outL-out outR-out "Through" "" 1 main-obj', 'MENUPAGE main "level" "level" 1 level-obj', PERCENT('level', 'level', 100), 'MIX outL adc-in1 adc-null level-out 0.0000', 'MIX outR adc-in2 adc-null level-out 0.0000', TAIL) },
  delay: { label: 'Stereo delay', text: text(...head('Stereo Delay', 'delay', 'timeL', 'timeR', 'fb', 'mix'), KNOB('timeL', 'time L: %4.0f ms', 'time L', 0, 2000, 1, 400), KNOB('timeR', 'time R: %4.0f ms', 'time R', 0, 2000, 1, 400), PERCENT('fb', 'feedback', 35, 95), PERCENT('mix', 'mix', 35),
    'MIX inL adc-in1 dL-out 1.0000 fb-out', 'MIX inR adc-in2 dR-out 1.0000 fb-out', 'DELAY dL 2000 inL-out timeL-out', 'DELAY dR 2000 inR-out timeR-out', ...OUT('dL-out', 'dR-out'), TAIL) },
  reverb: { label: 'Reverb', text: text(...head('Simple Reverb', 'reverb', 'decay', 'size', 'pre', 'hicut', 'mix'), KNOB('decay', 'decay: %5.2f sec', 'decay', 0.1, 60, 0.05, 2), PERCENT('size', 'size', 70), KNOB('pre', 'predelay: %3.0f ms', 'predelay', 0, 250, 1, 15), KNOB('hicut', 'high cut: %5.0f Hz', 'high cut', 1000, 20000, 10, 6000), PERCENT('mix', 'mix', 35),
    'REVERB_D verb 2000 8 adc-in1 adc-in2 decay-out size-out pre-out 200.0000 hicut-out 0.0000 -3.0000 1.0000 0.3000 0.3000 0.5000 7.0000 13.0000 19.0000 29.0000 11.0000 17.0000 23.0000 31.0000', ...OUT('verb-left', 'verb-right'), TAIL) },
  chorus: { label: 'Chorus', text: text(...head('Simple Chorus', 'chorus', 'rate', 'depth', 'time', 'mix'), KNOB('rate', 'rate: %5.2f Hz', 'rate', 0, 10, 0.01, 0.6), KNOB('depth', 'depth: %4.1f ms', 'depth', 0, 20, 0.1, 3), KNOB('time', 'delay: %4.1f ms', 'delay', 0, 50, 0.1, 12), PERCENT('mix', 'mix', 50),
    'LFO lfo adc-null rate-out 0.0000 0.0000 0.5000 0.0000', 'C_SUBTRACT turned 0.0000 depth-out', 'MODDELAY cL 100 adc-in1 lfo-out time-out depth-out 100.0000', 'MODDELAY cR 100 adc-in2 lfo-out time-out turned-out 100.0000', ...OUT('cL-out', 'cR-out'), TAIL) },
  pitch: { label: 'Pitch shift', text: text(...head('Pitch Shift', 'pitch', 'pitchL', 'pitchR', 'time', 'mix'), KNOB('pitchL', 'pitch L: %5.0f cents', 'pitch L', -4800, 2400, 1, 8), KNOB('pitchR', 'pitch R: %5.0f cents', 'pitch R', -4800, 2400, 1, -8), KNOB('time', 'delay: %4.0f ms', 'delay', 0, 1000, 1, 10), PERCENT('mix', 'mix', 50),
    'PITCHSHIFT pL adc-in1 24.0000 -100.0000 20.0000 adc-null pitchL-out 0.0000 time-out', 'PITCHSHIFT pR adc-in2 24.0000 -100.0000 20.0000 adc-null pitchR-out 0.0000 time-out', ...OUT('pL-out', 'pR-out'), TAIL) },
};
