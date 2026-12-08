// Dreadbox Typhon preset: the SysEx frame and its protobuf body (firmware 4.2.1).
//
// Frame (Dreadbox's preset manager, typhonMIDI.js / common.js of the 4.2.1 updater):
//   F0 00 21 35 00 04 CC <payload as nibbles, low first> F7, no checksum.
//   CC 0A: a preset sent by the unit (the reply to 08), 0B: a preset sent to the unit (written to the slot in its `id`
//   field; the unit replies 0C on success, 0D on failure). Request: F0 00 21 35 00 04 08 n0 n1 n2 n3 F7 (the slot
//   0-255 as a 16-bit number in four nibbles, low first).
// Payload: the nanopb encoding of message `Preset` (the updater's static/preset.proto, matched field for field by
// the firmware's own descriptors: 4.2.1 image at 0x08020200, Preset at 0x080C6F3C, 22 fields; the repeated step
// levels and sequencer notes hold up to 64 entries, the name up to 19 characters).
//
// The editor keeps a preset as a fixed layout (MODEL_SIZE bytes) so the generic editor can address every value:
// each scalar as 4 bytes (float32 or int32, little-endian) plus a presence byte, a submessage as a presence byte
// plus its fields, a repeated field as a count byte plus 64 slots, the name as 20 bytes (NUL-terminated). Absent
// fields hold their protobuf default, as nanopb fills them in on the unit. nanopb writes the fields in tag order,
// only those present, and repeated scalars packed; encoding does the same, so a preset read from the unit encodes
// back to the same bytes.

// ------------------------------------------------------------------ the schema (preset.proto)
// [tag, name, type, sub | default]
// types: 'f' float, 'u' uint32, 'i' int32, 'e' enum, 'b' bool, 's' string, 'm' message, 'rf' repeated float,
// 'rm' repeated message
const ENVELOPE = [[1, 'input_time', 'f'], [2, 'input_attack', 'f'], [3, 'input_decay', 'f'], [4, 'input_sustain', 'f'], [5, 'input_release', 'f']];
export const MOD_DEST_INPUTS = [[1, 'vco_pitch', 'f'], [2, 'vco1_pitch', 'f'], [3, 'vco2_pitch', 'f'], [4, 'vco_wave', 'f'], [5, 'vcf_lp_cut', 'f'],
  [6, 'custom1', 'f'], [7, 'custom2', 'f'], [8, 'vca_lvl', 'f'], [9, 'fx1_mix', 'f'], [10, 'vcf_ffm_lvl', 'f'], [11, 'fx2_mix', 'f'],
  [12, 'custom3', 'f'], [13, 'fx3_mix', 'f']];
/** GenericDestinationLevels, tags 1-40 (the targets of mod wheel, velocity, aftertouch, key track and CC2). */
export const GENERIC_LEVELS = ['vco_pitch', 'vco1_pitch', 'vco2_pitch', 'vco_wave', 'vcf_lp_cut', 'vcf_lp_res', 'vcf_eg_lvl', 'vca_lvl',
  'fx1_mix', 'vcf_ffm_lvl', 'fx2_mix', 'fx3_par1', 'fx3_mix', 'vco_lvl', 'vcf_hp_cut', 'vcf_eg_time', 'vca_eg_time',
  'm1_cust1_lvl', 'm1_cust2_lvl', 'm1_cust3_lvl', 'm1_rate', 'm2_cust1_lvl', 'm2_cust2_lvl', 'm2_cust3_lvl', 'm2_rate',
  'm3_cust1_lvl', 'm3_cust2_lvl', 'm3_cust3_lvl', 'm3_rate', 'fx1_par1', 'fx1_par2', 'fx2_par1', 'fx2_par2', 'fx2_par3',
  'fx2_par4', 'fx3_par2', 'fx3_par3', 'fx3_par4', 'seq_div', 'tempo'];
const GENERIC = GENERIC_LEVELS.map((n, k) => [k + 1, n, 'f']);
const LEVELS = [[1, 'destination_levels', 'm', GENERIC]];
const MODULATOR = [
  [1, 'input_envelope_attack', 'f'], [2, 'input_envelope_decay_release', 'f'], [3, 'input_envelope_sustain', 'f'],
  [4, 'input_lfo_rate_old', 'f'], [5, 'input_lfo_wave', 'f'], [6, 'input_lfo_fade', 'f'], [7, 'input_random_rate_old', 'f'],
  [8, 'input_random_lag', 'f'], [9, 'input_random_prob', 'f'], [10, 'input_step_sequencer_step_count', 'f'],
  [11, 'input_step_sequencer_step', 'f'], [12, 'input_step_sequencer_level', 'f'], [13, 'input_destination', 'f'],
  [14, 'input_level', 'f'], [15, 'step_sequencer_levels', 'rf'], [16, 'destination_inputs', 'm', MOD_DEST_INPUTS],
  [17, 'mode', 'e'], [18, 'sync_type', 'e'], [19, 'custom1_destination', 'e', 6], [20, 'custom2_destination', 'e', 7],
  [21, 'custom3_destination', 'e', 12], [22, 'input_lfo_rate', 'f'], [23, 'input_random_rate', 'f'],
];
const FX1 = [[1, 'input_param1', 'f'], [2, 'input_param2', 'f'], [3, 'input_ffm', 'f'], [4, 'type', 'e'], [5, 'distortion_type', 'e'],
  [6, 'input_distortions_gain', 'f'], [7, 'input_distortions_level', 'f', 1], [8, 'input_decimator_rate', 'f'],
  [9, 'input_decimator_bit', 'f'], [10, 'input_mix', 'f'], [11, 'input_cut', 'f'], [12, 'input_res', 'f']];
const FX2 = [[1, 'input_chorus_depth', 'f'], [2, 'input_chorus_speed', 'f'], [3, 'input_chorus_width', 'f'], [4, 'input_chorus_feedback', 'f'],
  [5, 'input_ensm_depth', 'f'], [6, 'input_ensm_speed', 'f'], [7, 'input_ensm_width', 'f'], [8, 'input_ensm_feedback', 'f'],
  [9, 'input_flanger_depth', 'f'], [10, 'input_flanger_speed', 'f'], [11, 'input_flanger_width', 'f'], [12, 'input_flanger_feedback', 'f'],
  [13, 'input_mix', 'f'], [14, 'type', 'e'], [15, 'input_phaser_speed', 'f', 0.5], [16, 'input_phaser_width', 'f', 0.5],
  [17, 'input_phaser_feedback', 'f', 1], [18, 'input_pitch_shifter_left_semitones', 'f', 0.7],
  [19, 'input_pitch_shifter_right_semitones', 'f', 0.7], [20, 'input_pitch_shifter_damp', 'f', 0.5],
  [21, 'input_pitch_shifter_feedback', 'f', 0.5]];
const FX3 = [[1, 'input_delay_left_time_old', 'f'], [2, 'input_delay_right_time_old', 'f'], [3, 'input_delay_feed', 'f'],
  [4, 'input_ping_pong_time_old', 'f'], [5, 'input_ping_pong_feed', 'f'], [6, 'input_heavy_reverb_pre', 'f'],
  [7, 'input_heavy_reverb_size', 'f'], [8, 'input_heavy_reverb_feed', 'f'], [9, 'input_damp', 'f'], [10, 'input_mix', 'f'],
  [11, 'type', 'e'], [12, 'sync_type', 'e'], [13, 'input_light_reverb_pre', 'f'], [14, 'input_light_reverb_size', 'f', 0.5],
  [15, 'input_light_reverb_feed', 'f', 0.4], [16, 'input_delay_damp', 'f'], [17, 'input_ping_pong_damp', 'f'],
  [18, 'input_heavy_reverb_damp', 'f'], [19, 'input_light_reverb_damp', 'f', 0.5], [20, 'input_cloud_reverb_tune', 'f'],
  [21, 'input_cloud_reverb_size', 'f', 0.5], [22, 'input_cloud_reverb_feed', 'f', 0.5], [23, 'input_cloud_reverb_grains', 'f', 0.7],
  [24, 'input_delay_left_time', 'f'], [25, 'input_delay_right_time', 'f'], [26, 'input_ping_pong_time', 'f']];
const NOTE = [[1, 'gate', 'f'], [2, 'velocity', 'f'], [3, 'octave_index', 'u'], [4, 'semitone_index', 'u']];
const SEQUENCER = [[1, 'input_step_count', 'f'], [2, 'input_divisions_old', 'f'], [3, 'input_probability', 'f'], [4, 'input_swing', 'f'],
  [5, 'bpm', 'u'], [6, 'input_step', 'f'], [7, 'input_octave', 'f'], [8, 'input_semitone', 'f'], [9, 'input_gate', 'f'],
  [10, 'input_velocity', 'f'], [11, 'note_settings', 'rm', NOTE], [12, 'step', 'u'], [13, 'step_count', 'u'], [14, 'input_divisions', 'f']];
const SETTINGS = [[1, 'input_glide', 'f'], [2, 'input_filter_key_track', 'f'], [3, 'input_vco_levels', 'f'], [4, 'input_ffm', 'f'],
  [5, 'input_vca_level', 'f', 1]];
const KEYTRACK_OLD = ['wave_level', 'cut_level', 'res_level', 'eg_level', 'fx1_level', 'ffm_level', 'fx2_level', 'delay_level', 'fx3_level']
  .map((n, k) => [k + 1, n, 'f']);
export const PRESET = [
  [1, 'id', 'u'], [2, 'name', 's'], [3, 'vca_eg', 'm', ENVELOPE], [4, 'vcf_eg', 'm', ENVELOPE],
  [5, 'modulator1', 'm', MODULATOR], [6, 'modulator2', 'm', MODULATOR], [7, 'modulator3', 'm', MODULATOR],
  [8, 'mod_wheel', 'm', LEVELS], [9, 'velocity', 'm', LEVELS], [10, 'aftertouch', 'm', LEVELS],
  [11, 'key_track', 'm', [[1, 'old_destination_levels', 'm', KEYTRACK_OLD], [2, 'destination_levels', 'm', GENERIC]]],
  [12, 'pitch_wheel', 'm', [[1, 'semitones', 'i']]], [13, 'cc2', 'm', LEVELS], [14, 'fx1', 'm', FX1], [15, 'fx2', 'm', FX2],
  [16, 'fx3', 'm', FX3], [17, 'sequencer', 'm', SEQUENCER], [18, 'settings', 'm', SETTINGS],
  [19, 'vcos', 'm', [[1, 'input_resonance', 'f'], [2, 'input_waveform', 'f'], [3, 'input_offset', 'f']]],
  [20, 'vcf', 'm', [[1, 'input_cutoff', 'f'], [2, 'input_envelope_level', 'f']]], [21, 'legato', 'b'], [22, 'glide_mode', 'e'],
];
export const MAX_REPEATED = 64; // the firmware's array sizes for step_sequencer_levels and note_settings
export const NAME_SIZE = 20; // the firmware's name buffer (19 characters + NUL); the unit's own editor writes 7
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456789/-+%*.?_ '; // the manual (5.2); the firmware also shows 0

/** The factory presets of banks A-D as shipped (firmware 4.2.1: two tables of C structs, name at +2, at 0x081000A0
 *  and 0x081200A0). */
export const FACTORY_NAMES = [
  'ATHENA', 'ELECTRA', 'ORION', 'URANUS', 'PANAS', 'DIMITRA', 'YBRIS', 'AEOLUS', 'EUTERPE', 'NYMPHES', 'JASON', 'ATREUS',
  'EDDISOS', 'HERMIS', 'HADES', 'APPOLLO', 'EOS', 'IDALIA', 'ORPHEUS', 'EREBUS', 'PLUTO', 'IRENE', 'PRIAPUS', 'CHARON',
  'CALYPSO', 'ZEUS', 'KRONOS', 'LAPETOS', 'DRAKON', 'MIDAS', 'RHEA', 'BOREAS', 'AIAS', 'EUROPA', 'CRYSOS', 'LEONDAS',
  'HESIOD', 'MEDEA', 'IAPETOS', 'ULYSSES', 'OCEANOS', 'ATLAS', 'KLOTSOS', 'DIAS', 'EUGENIA', 'KREIOS', 'PHAIDRA', 'TYXH',
  'KODON', 'ARES', 'BATHI', 'CYCLOS', 'PHONOS', 'ARGYROS', 'MELISSA', 'AGLAIA', 'KEPHEUS', 'PALLEAS', 'TYCHOS', 'ASTRAIA',
  'AELLA', 'LYSSA', 'GAIA', 'LOGIOS',
  'TIBBY', 'T-1000', 'NEWTRON', 'ELASTIC', 'TITAN', 'GOA', 'BIRTH', 'THICC', 'DIRTY 5', 'DREAD', 'SAWFISH', 'RAVE',
  'RAINDUB', 'MOVER', 'STING', 'CHOPPED', 'ALERTED', 'HERTZ', 'BUTTER', 'ASEEED', 'HI NICK', 'BOMB', 'ROBOTIC', 'DREAMS',
  'ROAR', 'RUMBLE', 'BITZ', 'RAKI', 'SERPENT', 'SOAPY', 'BLAST', 'MOUSAKA', 'BREAK', 'QUAKE', 'LAZZER', 'MAYBE',
  'FUNKEY', 'FIVER', 'RYTTM', 'DATA', 'PUSHER', 'DOPPLER', 'NASTY', 'DISCO', 'ROLLER', 'D-TUNE', 'BANG', 'DROPS',
  'MAD TB', 'BITBEAT', 'CANS', 'MANIA', 'MELTED', 'STEREO', 'ROAR 5', 'FATTY', 'SILVER', 'MELTDWN', 'DANCITY', 'LARD',
  'WONDER', 'SAVRA', 'VIBRATE', 'XTAPODI',
  'EXT IN', 'SAW', '50FT T', 'RESON', 'PWM', 'SNAP', 'BRASS', 'FM', 'FFM', 'BASS', 'HI PASS', 'BAND PS',
  'TYPICAL', 'NO TUNE', 'THIN', 'MINI MG', 'WAVE M', 'DB STEP', 'PRGRPPL', 'SONORUS', 'GLITCH', 'DUBDLAY', 'BLACID', 'ADDITIV',
  'LF_REZR', 'TROMAZO', 'BUG', 'WARMY', 'SH_Y', 'SLIP', 'BORE', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL',
  'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL',
  'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL',
  'INITIAL', 'INITIAL', 'INITIAL', 'INITIAL',
  'BABYLON', 'DOMAIN6', 'METH199', 'WWWMWWW', 'BOLD+ +', 'SIGILVM', 'SANITAR', 'VANITY+', 'CRUTIAL', '-0ONE+0', 'KATATON', 'BABALON',
  'SIRENHL', 'FOG-555', 'ODISEIA', 'DETGUIT', 'AMBIENT', 'LVIOLIN', 'BAFTA44', 'MOVE-+-', 'GIDDY+6', 'ETHIDAL', 'BASTIAL', 'CRUCIF.',
  'DC88++-', 'TRESHD.', 'GOMORA.', 'E+FIA+E', 'MOVE++-', 'BIBLOS7', 'BESTIAL', 'DRILL', 'ICYHUNT', 'CHURCH1', 'INDUSTR', 'KICKBA5',
  'GNOSTI.', 'MHD-000', '---+---', 'COMCITY', 'CENTENC', 'BONED .', 'PEBASS0', 'PEBASS1', 'PEBASS2', 'PEBASS3', 'PEBASS4', 'PELEAD0',
  'PELEAD1', 'PMELODY', 'WONDER.', 'JHARP .', 'KABALAH', 'NWWOUND', 'FAREAST', 'ARAKI', 'AIMA.', 'ANIMAN.', 'ELEYSIS', 'SCREAMS',
  'CHURCH.', 'LITHIUM', 'BEHERIT', 'SEE-YOU',
];
/** Slot 0-255 as the unit shows it: bank A-D, preset 1-64. */
export const slotName = (i) => `${"ABCD"[i >> 6]}${(i & 63) + 1}`;

// ------------------------------------------------------------------ the fixed layout
/** key ("vca_eg.input_attack", "modulator2.step_sequencer_levels[3]", "sequencer.note_settings[5].gate") ->
 *  {offset, type, present: presence byte offset | null, def} */
export const FIELDS = new Map();
/** message key ("modulator1", "modulator1.destination_inputs", "sequencer.note_settings[5]") -> presence byte offset */
export const MESSAGES = new Map();
/** repeated field key -> {count: count byte offset, type, base key} */
export const REPEATED = new Map();
export const MODEL_SIZE = (() => {
  let o = 0;
  const walk = (fields, prefix) => {
    for (const [, name, type, extra] of fields) {
      const key = prefix + name;
      if (type === 'm') { MESSAGES.set(key, o++); walk(extra, key + '.'); continue; }
      if (type === 's') { FIELDS.set(key, { offset: o, type, present: o + NAME_SIZE, def: '' }); o += NAME_SIZE + 1; continue; }
      if (type === 'rf') {
        REPEATED.set(key, { count: o++, type });
        for (let k = 0; k < MAX_REPEATED; k++) { FIELDS.set(`${key}[${k}]`, { offset: o, type: 'f', present: null, def: 0 }); o += 4; }
        continue;
      }
      if (type === 'rm') {
        REPEATED.set(key, { count: o++, type });
        for (let k = 0; k < MAX_REPEATED; k++) walk(extra, `${key}[${k}].`);
        continue;
      }
      const required = key === 'id';
      FIELDS.set(key, { offset: o, type, present: required ? null : o + 4, def: typeof extra === 'number' ? extra : 0 });
      o += required ? 4 : 5;
    }
  };
  walk(PRESET, '');
  return o;
})();

const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const field = (key) => {
  const f = FIELDS.get(key);
  if (!f) throw new Error(`Typhon preset: no field ${key}.`);
  return f;
};
/** A value as stored (a float for 'f', an integer otherwise; the name as text). */
export function get(d, key) {
  const f = field(key);
  if (f.type === 's') return readName(d, f.offset);
  return f.type === 'f' ? view(d).getFloat32(f.offset, true) : view(d).getInt32(f.offset, true);
}
/** Sets a value and marks it, and the messages around it, present. */
export function set(d, key, v) {
  const f = field(key);
  if (f.type === 's') writeName(d, f.offset, v);
  else if (f.type === 'f') view(d).setFloat32(f.offset, v, true);
  else view(d).setInt32(f.offset, Math.trunc(v), true);
  if (f.present != null) d[f.present] = 1;
  markParents(d, key);
}
export const has = (d, key) => { const f = field(key); return f.present == null || !!d[f.present]; };
function markParents(d, key) {
  const parts = key.split('.');
  for (let k = 1; k < parts.length; k++) {
    const m = parts.slice(0, k).join('.');
    if (MESSAGES.has(m)) d[MESSAGES.get(m)] = 1;
    const r = m.match(/^(.*)\[(\d+)\]$/);
    if (r && REPEATED.has(r[1])) d[REPEATED.get(r[1]).count] = Math.max(d[REPEATED.get(r[1]).count], +r[2] + 1);
  }
  const r = key.match(/^(.*)\[(\d+)\]$/);
  if (r && REPEATED.has(r[1])) d[REPEATED.get(r[1]).count] = Math.max(d[REPEATED.get(r[1]).count], +r[2] + 1);
}
export const count = (d, key) => d[REPEATED.get(key).count];
export function setCount(d, key, n) {
  d[REPEATED.get(key).count] = Math.max(0, Math.min(MAX_REPEATED, n));
  markParents(d, key + '[0]');
  if (!n) d[REPEATED.get(key).count] = 0;
}
function readName(d, o) {
  let s = '';
  for (let k = 0; k < NAME_SIZE - 1 && d[o + k]; k++) s += String.fromCharCode(d[o + k]);
  return s;
}
function writeName(d, o, s) {
  const t = String(s ?? '').slice(0, NAME_SIZE - 1);
  d.fill(0, o, o + NAME_SIZE);
  for (let k = 0; k < t.length; k++) d[o + k] = t.charCodeAt(k) & 0x7f;
}
export const getName = (d) => get(d, 'name');
export const setName = (d, s) => set(d, 'name', s);

/** A preset with nothing present but the slot number (every value at its default). */
export function emptyModel(id = 0) {
  const d = new Uint8Array(MODEL_SIZE);
  const dv = view(d);
  for (const f of FIELDS.values()) if (f.def && f.type === 'f') dv.setFloat32(f.offset, f.def, true);
    else if (f.def && f.type !== 's') dv.setInt32(f.offset, f.def, true);
  dv.setInt32(FIELDS.get('id').offset, id, true);
  return d;
}

// ------------------------------------------------------------------ what the unit takes
// The import handler (FUN_0804f3ec, run on every 0B preset after pb_decode) stores a preset only when it holds every
// field it needs, the newer form or the older one (it converts those); otherwise it answers 0D. Its checks:
// the name; both envelopes (5 fields); each modulator (FUN_0805db6c: envelope A, D/R, S, LFO rate (or the old rate
// with the sync type), wave, fade, random rate (or old), lag, prob, the step sliders #, STEP, ->LVL, exactly 32 step
// levels, mode, sync type, the 13 destination levels); velocity, aftertouch and CC2 (FUN_0806439c: their first 13
// target levels; the mod wheel only if present); key track (the 40 targets' first 13, and then no old list; or the
// old list of 9); pitch wheel only if present; FX1 (gain, decimator rate and bit, mix, type, distortion type); FX2
// (tags 1-14); FX3 (both delay times, ping pong time (or the old ones with the sync type), delay feed, damp of delay,
// ping pong and large reverb (or the old damp), ping pong feed, large reverb pre / size / feed, mix, type); the
// sequencer (divisions (or old), probability, swing, BPM, the OCV / NOTE / GATE / VEL sliders, exactly 32 notes with
// all four values, the length (or the old slider)); settings (glide, key track, VCO levels, FFM (or FX1's old FFM));
// VCOs (3); VCF (2); legato. Glide mode may be left out (it then follows legato).
export const STEPS = 32; // the step levels of a modulator and the notes of the sequencer, as the unit stores them
/** Fields of older firmware the 4.2.1 import reads only in place of a newer field (the unit's own presets leave them out). */
export const OLD_FIELDS = new Set(['input_lfo_rate_old', 'input_random_rate_old', 'input_param1', 'input_param2', 'input_ffm', 'input_damp',
  'input_delay_left_time_old', 'input_delay_right_time_old', 'input_ping_pong_time_old', 'input_step_count', 'input_divisions_old',
  'input_step', 'step']);
const isOld = (key) => {
  const parts = key.split('.');
  if (parts[0] === 'key_track' && parts[1] === 'old_destination_levels') return true;
  const f = parts[parts.length - 1];
  if (f === 'input_ffm') return parts[0] === 'fx1'; // settings.input_ffm is the current one
  return OLD_FIELDS.has(f);
};
const MOD_REQ = ['input_envelope_attack', 'input_envelope_decay_release', 'input_envelope_sustain', 'input_lfo_wave', 'input_lfo_fade',
  'input_random_lag', 'input_random_prob', 'input_step_sequencer_step_count', 'input_step_sequencer_step', 'input_step_sequencer_level', 'mode', 'sync_type',
  ...MOD_DEST_INPUTS.map(([, n]) => `destination_inputs.${n}`)];
const LEVELS13 = GENERIC_LEVELS.slice(0, 13).map((n) => `destination_levels.${n}`);
/** What the unit's import would refuse in this preset: [] when it takes it. */
export function importIssues(d) {
  const out = [];
  const msg = (m) => !!d[MESSAGES.get(m)];
  // present: the field and every message around it (a message left out takes its fields with it)
  const on = (key) => {
    const parts = key.split('.');
    for (let k = 1; k < parts.length; k++) { const m = parts.slice(0, k).join('.'); if (MESSAGES.has(m) && !msg(m)) return false; }
    return has(d, key);
  };
  const need = (key, alt) => { if (!on(key) && !(alt && alt.every(on))) out.push(key); };
  need('name');
  for (const env of ['vca_eg', 'vcf_eg']) for (const [, n] of ENVELOPE) need(`${env}.${n}`);
  for (let m = 1; m <= 3; m++) {
    const M = `modulator${m}`;
    for (const n of MOD_REQ) need(`${M}.${n}`);
    need(`${M}.input_lfo_rate`, [`${M}.input_lfo_rate_old`, `${M}.sync_type`]);
    need(`${M}.input_random_rate`, [`${M}.input_random_rate_old`, `${M}.sync_type`]);
    if (count(d, `${M}.step_sequencer_levels`) !== STEPS) out.push(`${M}.step_sequencer_levels (${STEPS} needed)`);
  }
  if (msg('mod_wheel')) for (const n of LEVELS13) need(`mod_wheel.${n}`);
  for (const src of ['velocity', 'aftertouch', 'cc2']) for (const n of LEVELS13) need(`${src}.${n}`);
  if (msg('key_track.destination_levels')) {
    if (msg('key_track.old_destination_levels')) out.push('key_track.old_destination_levels (not with the new list)');
    for (const n of LEVELS13) need(`key_track.${n}`);
  } else for (const [, n] of KEYTRACK_OLD) need(`key_track.old_destination_levels.${n}`);
  if (msg('pitch_wheel')) need('pitch_wheel.semitones');
  // FX1: type and distortion type; the values of the other algorithm may be left out (the unit sets 0, mix 1 for the
  // decimator), else the old parameter 1 / 2 stands in
  need('fx1.type');
  need('fx1.distortion_type');
  const decimator = on('fx1.type') && get(d, 'fx1.type') === 1;
  if (on('fx1.type')) {
    if (!decimator) { need('fx1.input_distortions_gain', ['fx1.input_param1']); need('fx1.input_mix', ['fx1.input_param2']); }
    else { need('fx1.input_decimator_rate', ['fx1.input_param1']); need('fx1.input_decimator_bit', ['fx1.input_param2']); }
  }
  for (const [tag, n] of FX2) if (tag <= 14) need(`fx2.${n}`);
  need('fx3.input_delay_left_time', ['fx3.input_delay_left_time_old', 'fx3.sync_type']);
  need('fx3.input_delay_right_time', ['fx3.input_delay_right_time_old', 'fx3.sync_type']);
  need('fx3.input_ping_pong_time', ['fx3.input_ping_pong_time_old', 'fx3.sync_type']);
  for (const n of ['input_delay_damp', 'input_ping_pong_damp', 'input_heavy_reverb_damp']) need(`fx3.${n}`, ['fx3.input_damp']);
  for (const n of ['input_delay_feed', 'input_ping_pong_feed', 'input_heavy_reverb_pre', 'input_heavy_reverb_size', 'input_heavy_reverb_feed', 'input_mix', 'type']) need(`fx3.${n}`);
  need('sequencer.input_divisions', ['sequencer.input_divisions_old']);
  for (const n of ['input_probability', 'input_swing', 'bpm', 'input_octave', 'input_semitone', 'input_gate', 'input_velocity']) need(`sequencer.${n}`);
  if (count(d, 'sequencer.note_settings') !== STEPS) out.push(`sequencer.note_settings (${STEPS} needed)`);
  else for (let k = 0; k < STEPS; k++) for (const [, n] of NOTE) need(`sequencer.note_settings[${k}].${n}`);
  need('sequencer.step_count', ['sequencer.input_step_count']);
  for (const n of ['input_glide', 'input_filter_key_track', 'input_vco_levels']) need(`settings.${n}`);
  need('settings.input_ffm', ['fx1.input_ffm']);
  for (const n of ['input_resonance', 'input_waveform', 'input_offset']) need(`vcos.${n}`);
  for (const n of ['input_cutoff', 'input_envelope_level']) need(`vcf.${n}`);
  need('legato');
  return out;
}
/** The preset with every current field present (absent ones at their defaults), 32 steps and notes, and the fields
 *  of older firmware left out (their values carried into the current fields where those were absent): as the unit
 *  writes its own presets, so its import takes it. */
export function complete(src) {
  const d = Uint8Array.from(src);
  const carry = (newKey, oldKey) => { if (!has(d, newKey) && has(d, oldKey)) set(d, newKey, get(d, oldKey)); };
  if (d[MESSAGES.get('key_track.old_destination_levels')] && !d[MESSAGES.get('key_track.destination_levels')]) {
    const map = { wave_level: 'vco_wave', cut_level: 'vcf_lp_cut', res_level: 'vcf_lp_res', eg_level: 'vcf_eg_lvl', fx1_level: 'fx1_mix',
      ffm_level: 'vcf_ffm_lvl', fx2_level: 'fx2_mix', delay_level: 'fx3_par1', fx3_level: 'fx3_mix' };
    for (const [o, n] of Object.entries(map)) carry(`key_track.destination_levels.${n}`, `key_track.old_destination_levels.${o}`);
  }
  for (const [key, f] of FIELDS) {
    if (/\[\d+\]/.test(key)) continue;
    if (isOld(key)) { if (f.present != null) d[f.present] = 0; continue; }
    if (f.present != null && !d[f.present]) { d[f.present] = 1; markParents(d, key); }
  }
  d[MESSAGES.get('key_track.old_destination_levels')] = 0;
  for (const r of REPEATED.keys()) setCount(d, r, STEPS);
  for (let k = 0; k < STEPS; k++) for (const [, n] of NOTE) set(d, `sequencer.note_settings[${k}].${n}`, get(d, `sequencer.note_settings[${k}].${n}`));
  return d;
}

// ------------------------------------------------------------------ protobuf
function varint(out, v) {
  let x = BigInt.asUintN(64, BigInt(v)); // a negative int32: ten bytes, as protobuf does
  do { let b = Number(x & 0x7fn); x >>= 7n; if (x) b |= 0x80; out.push(b); } while (x);
}
const tagOut = (out, tag, wire) => varint(out, (tag << 3) | wire);
function readVarint(b, st, end) {
  let x = 0n, s = 0n, c;
  do {
    if (st.i >= end) throw new Error('Typhon preset: the data ends inside a number.');
    c = b[st.i++]; x |= BigInt(c & 0x7f) << s; s += 7n;
    if (s > 70n) throw new Error('Typhon preset: a number is too long.');
  } while (c & 0x80);
  return x;
}
const sorted = (fields) => [...fields].sort((a, b) => a[0] - b[0]);

/** The protobuf payload of a preset in the fixed layout. */
export function encodePayload(d) {
  const dv = view(d);
  const encode = (fields, prefix) => {
    const out = [];
    for (const [tag, name, type, extra] of sorted(fields)) {
      const key = prefix + name;
      if (type === 'm') {
        if (!d[MESSAGES.get(key)]) continue;
        const inner = encode(extra, key + '.');
        tagOut(out, tag, 2); varint(out, inner.length); out.push(...inner);
        continue;
      }
      if (type === 'rf') {
        const n = d[REPEATED.get(key).count];
        if (!n) continue;
        tagOut(out, tag, 2); varint(out, n * 4); // nanopb packs repeated scalars
        for (let k = 0; k < n; k++) { const o = FIELDS.get(`${key}[${k}]`).offset; out.push(d[o], d[o + 1], d[o + 2], d[o + 3]); }
        continue;
      }
      if (type === 'rm') {
        const n = d[REPEATED.get(key).count];
        for (let k = 0; k < n; k++) {
          const inner = encode(extra, `${key}[${k}].`);
          tagOut(out, tag, 2); varint(out, inner.length); out.push(...inner);
        }
        continue;
      }
      const f = FIELDS.get(key);
      if (f.present != null && !d[f.present]) continue;
      if (type === 's') {
        const s = readName(d, f.offset);
        tagOut(out, tag, 2); varint(out, s.length); for (const ch of s) out.push(ch.charCodeAt(0));
      } else if (type === 'f') {
        tagOut(out, tag, 5); out.push(d[f.offset], d[f.offset + 1], d[f.offset + 2], d[f.offset + 3]);
      } else {
        tagOut(out, tag, 0);
        const v = dv.getInt32(f.offset, true);
        varint(out, type === 'i' ? v : v >>> 0);
      }
    }
    return out;
  };
  return Uint8Array.from(encode(PRESET, ''));
}

/** The fixed layout of a protobuf payload. Unknown fields are skipped, as the unit does. */
export function decodePayload(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const d = emptyModel(0);
  const dv = view(d);
  const decode = (fields, prefix, st, end) => {
    const byTag = new Map(fields.map((f) => [f[0], f]));
    while (st.i < end) {
      const key0 = Number(readVarint(b, st, end));
      const tag = key0 >>> 3, wire = key0 & 7;
      const spec = byTag.get(tag);
      const len = () => {
        const n = Number(readVarint(b, st, end));
        if (st.i + n > end) throw new Error('Typhon preset: a field runs past the end of the data.');
        return n;
      };
      if (!spec) { skip(b, wire, st, end, len); continue; }
      const [, name, type, extra] = spec;
      const key = prefix + name;
      if (type === 'm' || type === 'rm' || type === 's' || (type === 'rf' && wire === 2)) {
        if (wire !== 2) throw new Error(`Typhon preset: ${key} has the wrong wire type.`);
        const n = len(), stop = st.i + n;
        if (type === 'm') { d[MESSAGES.get(key)] = 1; decode(extra, key + '.', st, stop); }
        else if (type === 'rm') {
          const c = REPEATED.get(key).count;
          if (d[c] >= MAX_REPEATED) throw new Error(`Typhon preset: more than ${MAX_REPEATED} ${name}.`);
          decode(extra, `${key}[${d[c]}].`, st, stop); d[c]++;
        } else if (type === 's') {
          if (n > NAME_SIZE - 1) throw new Error('Typhon preset: the name is too long.');
          const f = FIELDS.get(key);
          d.fill(0, f.offset, f.offset + NAME_SIZE);
          d.set(b.subarray(st.i, stop), f.offset); d[f.present] = 1;
        } else { // packed floats
          if (n % 4) throw new Error(`Typhon preset: ${key} is not a list of floats.`);
          const c = REPEATED.get(key).count;
          for (let p = st.i; p < stop; p += 4) {
            if (d[c] >= MAX_REPEATED) throw new Error(`Typhon preset: more than ${MAX_REPEATED} ${name}.`);
            d.set(b.subarray(p, p + 4), FIELDS.get(`${key}[${d[c]}]`).offset); d[c]++;
          }
        }
        st.i = stop;
        continue;
      }
      if (type === 'rf') { // one unpacked float
        if (wire !== 5) throw new Error(`Typhon preset: ${key} has the wrong wire type.`);
        if (st.i + 4 > end) throw new Error('Typhon preset: the data ends inside a number.');
        const c = REPEATED.get(key).count;
        if (d[c] >= MAX_REPEATED) throw new Error(`Typhon preset: more than ${MAX_REPEATED} ${name}.`);
        d.set(b.subarray(st.i, st.i + 4), FIELDS.get(`${key}[${d[c]}]`).offset); d[c]++; st.i += 4;
        continue;
      }
      const f = FIELDS.get(key);
      if (type === 'f') {
        if (wire !== 5) throw new Error(`Typhon preset: ${key} has the wrong wire type.`);
        if (st.i + 4 > end) throw new Error('Typhon preset: the data ends inside a number.');
        d.set(b.subarray(st.i, st.i + 4), f.offset); st.i += 4;
      } else {
        if (wire !== 0) throw new Error(`Typhon preset: ${key} has the wrong wire type.`);
        const v = readVarint(b, st, end);
        dv.setInt32(f.offset, Number(BigInt.asIntN(32, v)), true);
      }
      if (f.present != null) d[f.present] = 1;
    }
  };
  decode(PRESET, '', { i: 0 }, b.length);
  return d;
}
function skip(b, wire, st, end, len) {
  switch (wire) {
    case 0: readVarint(b, st, end); return;
    case 1: st.i += 8; break;
    case 2: st.i += len(); return;
    case 5: st.i += 4; break;
    default: throw new Error(`Typhon preset: unknown wire type ${wire}.`);
  }
  if (st.i > end) throw new Error('Typhon preset: a field runs past the end of the data.');
}

// ------------------------------------------------------------------ the SysEx frame
export const HEADER = [0xf0, 0x00, 0x21, 0x35, 0x00, 0x04];
export const CMD = { request: 0x08, nack: 0x09, export: 0x0a, import: 0x0b, imported: 0x0c, importFailed: 0x0d };
const isHeader = (d) => d && d.length >= 8 && HEADER.every((v, k) => d[k] === v) && d[d.length - 1] === 0xf7;
/** A preset message (from the unit or to it). */
export const isFrame = (d) => isHeader(d) && (d[6] === CMD.export || d[6] === CMD.import) && (d.length - 8) % 2 === 0;
/** A one-byte reply (08 nacked / import succeeded / failed): its command byte, else null. */
export const replyOf = (d) => (isHeader(d) && d.length === 8 ? d[6] : null);
/** The request for slot 0-255. */
export const requestFrame = (slot) => [...HEADER, CMD.request, slot & 15, (slot >> 4) & 15, (slot >> 8) & 15, (slot >> 12) & 15, 0xf7];
/** {cmd, data (the fixed layout), payload} of a preset message. */
export function decodeFrame(d) {
  if (!isFrame(d)) throw new Error('Not a Typhon preset message.');
  const n = (d.length - 8) / 2;
  const payload = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const lo = d[7 + 2 * k], hi = d[8 + 2 * k];
    if (lo > 15 || hi > 15) throw new Error('Typhon preset: a data byte is not a nibble.');
    payload[k] = lo | (hi << 4);
  }
  return { cmd: d[6], payload, data: decodePayload(payload) };
}
/** A preset message for the fixed layout (cmd 0B sends it to the unit, which stores it in the slot of its id). */
export function encodeFrame(data, cmd = CMD.import) {
  const p = encodePayload(data);
  const out = new Uint8Array(8 + 2 * p.length);
  out.set(HEADER); out[6] = cmd;
  for (let k = 0; k < p.length; k++) { out[7 + 2 * k] = p[k] & 15; out[8 + 2 * k] = p[k] >> 4; }
  out[out.length - 1] = 0xf7;
  return out;
}
export const slotOf = (d) => get(d, 'id');
/** The slot (id, field 1) of a preset message without decoding the rest; null when it does not start with it. */
export function frameSlot(raw) {
  if (!isFrame(raw)) return null;
  const byte = (k) => (7 + 2 * k + 1 < raw.length - 1 ? raw[7 + 2 * k] | (raw[8 + 2 * k] << 4) : null);
  if (byte(0) !== 0x08) return null;
  let v = 0;
  for (let k = 1, s = 0; k < 6; k++, s += 7) {
    const b = byte(k);
    if (b == null) return null;
    v |= (b & 0x7f) << s;
    if (!(b & 0x80)) return v >>> 0;
  }
  return null;
}
