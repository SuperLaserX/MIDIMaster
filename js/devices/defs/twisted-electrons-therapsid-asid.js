// ASID on the TherapSID: SID tunes played from the computer, register by register, as firmware 4.0 takes them
// (src/asid.cpp, include/asid.h, src/midi.cpp, src/ui_pots.cpp; tag V4.0), and the remix it allows while they play.
// The tunes come from our own player (sid-player.js); docs/devices/twisted-electrons-therapsid.md "ASID".
//
// The messages (asid.cpp asidProcessMessage; 2D is the ASID ID):
//   F0 2D 4C F7          Start. After a stop the remix comes back (the last registers, the Width overrides).
//   F0 2D 4D F7          Stop: every voice of both chips silenced (control registers 0); the remix is kept.
//   F0 2D 4E <frame> F7  SID 1's registers. The first frame puts the unit in ASID mode ("AS"); a long press of
//                        RESET leaves it. While no 50 / 51 / 60 message came for 2 s, SID 1's go to SID 2 as well.
//   F0 2D 50 <frame> F7  SID 2's registers (SID 1 is no longer copied for the next 2 s).
//   F0 2D 51 <frame> F7  SID 3's: only on a three-chip build, not the MKI.
//   F0 2D 4F ... F7      text for a display: ignored.
//   F0 2D 60 ... F7      FM (OPL) registers for an ARM2SID in SID+FM mode: not sent here.
// A frame: 4 mask bytes of 7 slots each (bit 0 first), 4 bytes with those slots' bit 7, then a data byte (7 bits) for
// each slot set, in slot order. Slots 0-21 carry the registers in SLOT_REGS; 22-24 the control registers (04, 0B, 12),
// 25-27 the same again: a second write in one frame (a gate off and on). The unit writes them in slot order.
// The unit retunes every pitch (-26 cents: a PAL C64 tune on its 1 MHz chips), drops the cutoff's low bits (15) and
// applies its remix (its panel, and the knob CCs below).
import { FILTER_MODES } from './twisted-electrons-therapsid-data.js';

export const ASID = 0x2d;
export const START = 0x4c, STOP = 0x4d, SID1 = 0x4e, DISPLAY = 0x4f, SID2 = 0x50, SID3 = 0x51, FM = 0x60;

/** The register each slot of a frame carries (asid.cpp ASIDtoSIDregs). */
export const SLOT_REGS = [
  0x00, 0x01, 0x02, 0x03, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0c, 0x0d, 0x0e, 0x0f,
  0x10, 0x11, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x04, 0x0b, 0x12, 0x04, 0x0b, 0x12,
];
export const CONTROL = [0x04, 0x0b, 0x12];
const PITCH = [[0x00, 0x01], [0x07, 0x08], [0x0e, 0x0f]];
export const CUTOFF_LO = 0x15; // taken and dropped (regConfig has no function for it)

/** The messages the firmware takes, for the doc and the tests: [command, name, what the unit does]. */
export const MESSAGES = [
  [START, 'Start', 'After a stop: the last registers and the Width overrides back on the chips (the remix is kept)'],
  [STOP, 'Stop', 'Every voice of both chips silenced (control registers 0); the remix is kept'],
  [SID1, 'SID 1 registers', 'The first one puts the unit in ASID mode ("AS"); copied to SID 2 while no SID 2 message came for 2 s'],
  [DISPLAY, 'Display text', 'Ignored'],
  [SID2, 'SID 2 registers', 'SID 2 only; SID 1 is not copied to SID 2 for the next 2 s'],
  [SID3, 'SID 3 registers', 'A three-chip build only (not the MKI)'],
  [FM, 'FM (OPL) registers', 'ARM2SID in SID+FM mode (on SID 2\'s socket); not sent by this page'],
];

export const startMsg = () => [0xf0, ASID, START, 0xf7];
export const stopMsg = () => [0xf0, ASID, STOP, 0xf7];

/** A register frame: cmd (SID1 / SID2), slots: Map(slot -> value 0-255). */
export function frameMsg(cmd, slots) {
  const mask = [0, 0, 0, 0], msb = [0, 0, 0, 0], data = [];
  for (let s = 0; s < 28; s++) {
    const v = slots.get(s);
    if (v === undefined) continue;
    const i = (s / 7) | 0, bit = 1 << (s % 7);
    mask[i] |= bit;
    if (v & 0x80) msb[i] |= bit;
    data.push(v & 0x7f);
  }
  return [0xf0, ASID, cmd, ...mask, ...msb, ...data, 0xf7];
}

/** A register frame read as the firmware reads it: { cmd, writes: [[slot, reg, value]...] in its order }, or null. */
export function readFrame(msg) {
  const m = Array.from(msg);
  if (m[0] !== 0xf0 || m[1] !== ASID || m[m.length - 1] !== 0xf7 || ![SID1, SID2, SID3].includes(m[2])) return null;
  if (m.length - 2 < 9) return null; // asidProcessMessage: at least the ID, the command, 4 masks and 4 bit-7 bytes
  const writes = [];
  let at = 11;
  for (let s = 0; s < 28; s++) {
    const i = (s / 7) | 0, bit = 1 << (s % 7);
    if (!(m[3 + i] & bit)) continue;
    writes.push([s, SLOT_REGS[s], m[at++] | (m[7 + i] & bit ? 0x80 : 0)]);
  }
  return { cmd: m[2], writes };
}

/** An ASID message in words (MIDI monitors), or null. */
export function describeAsid(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== ASID) return null;
  const m = MESSAGES.find(([c]) => c === raw[2]);
  if (!m) return `ASID message ${raw[2]?.toString(16).toUpperCase()}`;
  const f = readFrame(raw);
  return f ? `ASID ${m[1]} (${f.writes.length})` : `ASID ${m[1]}`;
}

// ------------------------------------------------------------------ the remix of the panel's buttons, done in the page
// The unit's own remix buttons (asid.cpp runControl, calculateFilterRoute, updateFilterMode) cannot be pressed over
// MIDI: the page does the same to the registers before they go.
export const WAVES = [
  ['tune', 'As the tune'], ['RECT', 'Pulse'], ['TRI', 'Tri'], ['SAW', 'Saw'],
  ['RT', 'Pulse + Tri'], ['TS', 'Tri + Saw'], ['RS', 'Pulse + Saw'], ['RTS', 'Pulse + Tri + Saw'], ['NOISE_ONLY', 'Noise only'],
];
const WAVE_BITS = { RECT: 0x40, TRI: 0x10, SAW: 0x20, RT: 0x50, TS: 0x30, RS: 0x60, RTS: 0x70, NOISE_ONLY: 0x00 };
export const OVERRIDES = [['tune', 'As the tune'], ['on', 'On'], ['off', 'Off']];
// FILTER MODE in ASID steps LP, LP+BP, BP, BP+HP, HP, notch, LP+BP+HP, off (asidSetNextFilterMode; preset.h FilterMode)
export const FILTER_STEPS = [0, 5, 1, 6, 2, 3, 7, 4];
const FILTER_BITS = [0x10, 0x20, 0x40, 0x50, 0x00, 0x30, 0x60, 0x70]; // by FilterMode (sid.h LOWPASS 10, BANDPASS 20, HIGHPASS 40)
export const FILTER_CHOICES = [['tune', 'As the tune'], ...FILTER_STEPS.map((m) => [m, FILTER_MODES.find(([v]) => v === m)[1]])];

export const voiceRemix = () => ({ mute: false, wave: 'tune', sync: 'tune', ring: 'tune', filter: 'tune' });
export const chipRemix = () => ({ voices: [voiceRemix(), voiceRemix(), voiceRemix()], filterMode: 'tune' });
/** The page's remix: per chip of the tune (SID 1-3), and clean (everything as the tune, the remix kept). */
export const newRemix = () => ({ clean: false, chips: [chipRemix(), chipRemix(), chipRemix()] });

/** A voice's control register as the unit's runControl leaves it (mute, waveform, sync, ring). */
export function remixControl(v, val) {
  if (v.mute) return 0;
  // only while the tune plays pulse, triangle or saw; noise always passes
  if ((val & 0x70) && v.wave !== 'tune') val = (val & 0x8f) | WAVE_BITS[v.wave];
  if (v.sync === 'on') val |= 0x02; else if (v.sync === 'off') val &= ~0x02;
  if (v.ring === 'on') val |= 0x04; else if (v.ring === 'off') val &= ~0x04;
  return val & 0xff;
}
/** Register 17 (resonance and the voices through the filter) as calculateFilterRoute leaves it. */
export function remixRoute(c, val) {
  for (let v = 0; v < 3; v++) {
    if (c.voices[v].filter === 'on') val |= 1 << v;
    else if (c.voices[v].filter === 'off') val &= ~(1 << v);
  }
  return val & 0xff;
}
/** Register 18 (filter type and volume) as updateFilterMode leaves it. */
export function remixFilterMode(c, val) {
  if (c.filterMode === 'tune' || c.filterMode == null) return val;
  return (val & 0x8f) | FILTER_BITS[c.filterMode];
}
export const isRemixed = (c) => c.filterMode !== 'tune' || c.voices.some((v) => v.mute || v.wave !== 'tune' || v.sync !== 'tune' || v.ring !== 'tune' || v.filter !== 'tune');

/** An NTSC tune's pitches for the unit, which tunes as a PAL C64 does (its pitch sums are for a faster clock). */
export const NTSC_SCALE = 1022727 / 985248;
export function scalePitch(p, f) {
  let q = Math.round(p * f);
  while (q > 0xffff) q >>= 1; // as the unit does: an octave down while above the top
  return q;
}

// ------------------------------------------------------------------ the frames
/**
 * Register writes made into frames: per chip of the tune (0-2; the route says which two the unit plays), the registers
 * sent only when they change (after the retune and the page's remix), a control register's first and last change in
 * one frame in its two slots.
 */
export const TUNE_CHIPS = 3;
export class AsidEncoder {
  constructor({ remix = newRemix(), pitchScale = 1 } = {}) {
    this.remix = remix;
    this.pitchScale = pitchScale;
    this.regs = Array.from({ length: TUNE_CHIPS }, () => new Uint8Array(25));
    this.sent = Array.from({ length: TUNE_CHIPS }, () => new Int16Array(25).fill(-1));
    this.writes = Array.from({ length: TUNE_CHIPS }, () => [[], [], []]);
  }
  write(chip, reg, val) {
    if (chip >= TUNE_CHIPS || reg > 0x18) return;
    this.regs[chip][reg] = val;
    const v = CONTROL.indexOf(reg);
    if (v >= 0) this.writes[chip][v].push(val);
  }
  /** Every register goes again at the next flush (the unit's copy is not known). */
  invalidate(chip) { for (const c of chip == null ? [0, 1, 2] : [chip]) this.sent[c].fill(-1); }
  /** A chip that is not played: its control writes are not kept (its registers still follow the tune). */
  drop(chip) { this.writes[chip] = [[], [], []]; }
  controlOut(chip, v, val) { return this.remix.clean ? val : remixControl(this.remix.chips[chip].voices[v], val); }
  /** The registers the unit should hold now: the tune's, retuned and remixed. */
  wanted(chip) {
    const r = Array.from(this.regs[chip]);
    if (this.pitchScale !== 1) {
      for (const [lo, hi] of PITCH) { const p = scalePitch((r[hi] << 8) | r[lo], this.pitchScale); r[lo] = p & 0xff; r[hi] = p >> 8; }
    }
    if (this.remix.clean) return r;
    const c = this.remix.chips[chip];
    for (let v = 0; v < 3; v++) r[CONTROL[v]] = remixControl(c.voices[v], r[CONTROL[v]]);
    r[0x17] = remixRoute(c, r[0x17]);
    r[0x18] = remixFilterMode(c, r[0x18]);
    return r;
  }
  /** What changed on a chip of the tune since the last flush, as frame slots (Map slot -> value), or null. */
  flush(chip) {
    const want = this.wanted(chip), sent = this.sent[chip], slots = new Map();
    for (let s = 0; s < 22; s++) {
      const reg = SLOT_REGS[s];
      if (reg === CUTOFF_LO) continue;
      if (want[reg] !== sent[reg]) { slots.set(s, want[reg]); sent[reg] = want[reg]; }
    }
    for (let v = 0; v < 3; v++) {
      const reg = CONTROL[v];
      let cur = sent[reg];
      const steps = [];
      for (const x of [...this.writes[chip][v].map((w) => this.controlOut(chip, v, w)), want[reg]]) if (x !== cur) { steps.push(x); cur = x; }
      this.writes[chip][v] = [];
      if (steps.length === 1) slots.set(22 + v, steps[0]);
      else if (steps.length > 1) {
        const last = steps[steps.length - 1];
        const first = steps[0] === last ? steps[steps.length - 2] : steps[0];
        slots.set(22 + v, first); slots.set(25 + v, last);
      }
      sent[reg] = want[reg];
    }
    return slots.size ? slots : null;
  }
}

/** Control registers 0: the chip's three voices silent. */
export const silence = () => new Map([[22, 0], [23, 0], [24, 0]]);

// ------------------------------------------------------------------ which chip plays
// The unit has two SIDs. A one-SID tune: on both (the unit's own copy), or on one. A tune made for two or three SIDs
// (PSID / RSID v3: a second SID address, v4: a third): two of its chips, each on one of the unit's (4E and 50).
export const ROUTES = [
  ['both', 'Both SIDs', 'SID 1 plays the tune and the unit copies it to SID 2'],
  ['sid1', 'SID 1 only', 'SID 2 stays silent'],
  ['sid2', 'SID 2 only', 'The tune on SID 2; SID 1 stays silent'],
];
// 'a+b': the tune's chip a (0-2) on the unit's SID 1, chip b on its SID 2; '-': that SID silent
export const ROUTES_2 = [
  ['0+1', 'SID 1 + SID 2', 'The tune\'s SID 1 on the unit\'s SID 1, its SID 2 on the unit\'s SID 2'],
  ['0+-', 'Its SID 1 only', 'The tune\'s SID 1 alone, on the unit\'s SID 1'],
  ['-+1', 'Its SID 2 only', 'The tune\'s SID 2 alone, on the unit\'s SID 2'],
];
export const ROUTES_3 = [
  ['0+1', 'SID 1 + SID 2', 'The tune\'s SID 3 is left out'],
  ['0+2', 'SID 1 + SID 3', 'The tune\'s SID 2 is left out; its SID 3 on the unit\'s SID 2'],
  ['1+2', 'SID 2 + SID 3', 'The tune\'s SID 1 is left out; its SID 2 on the unit\'s SID 1, its SID 3 on the unit\'s SID 2'],
];
/** How many SIDs a tune (parseSid) is made for: 1-3. */
export const chipsOf = (tune) => (tune?.sid3 ? 3 : tune?.sid2 ? 2 : 1);
/** The choices for a tune made for `chips` SIDs, and the first one. */
export const routesFor = (chips) => (chips >= 3 ? ROUTES_3 : chips === 2 ? ROUTES_2 : ROUTES);
export const defaultRoute = (chips) => routesFor(chips)[0][0];
/**
 * route, chips (the tune's SIDs; true / false: two / one) -> { targets: [[tune chip, command]...], prime: messages
 * first, keepalive: an empty SID 2 frame needed at least every second (else the unit copies SID 1 to SID 2 again
 * 2 s after the last SID 2 message), resend: every register again once the unit copies SID 1 to SID 2 }.
 */
export function routeOf(route, chips = 1) {
  const n = chips === true ? 2 : chips === false ? 1 : chips;
  const empty = () => frameMsg(SID2, new Map());
  if (n >= 2 && !routesFor(n).some(([k]) => k === route)) route = { both: '0+1', sid1: '0+-', sid2: '-+1' }[route] || defaultRoute(n);
  if (route === 'sid1') {
    // the first message may put the unit in ASID mode (which copies SID 1 to SID 2 until a SID 2 message): one more
    return { targets: [[0, SID1]], prime: [empty(), frameMsg(SID2, silence())], keepalive: true, resend: false };
  }
  if (route === 'sid2') return { targets: [[0, SID2]], prime: [empty(), empty(), frameMsg(SID1, silence())], keepalive: false, resend: false };
  if (n === 1) return { targets: [[0, SID1]], prime: [], keepalive: false, resend: true };
  const [a, b] = route.split('+').map((x) => (x === '-' ? -1 : Number(x)));
  const targets = [];
  if (a >= 0) targets.push([a, SID1]);
  if (b >= 0) targets.push([b, SID2]);
  const prime = a < 0 ? [empty(), empty(), frameMsg(SID1, silence())] : b < 0 ? [empty(), frameMsg(SID2, silence())] : [];
  return { targets, prime, keepalive: a >= 0, resend: false };
}

// ------------------------------------------------------------------ the stream
export const MIDI_BYTES_PER_MS = 3.125; // 31250 baud: the unit's MIDI input (USB comes in at the same rate)

/**
 * A tune's frames sent as ASID with Web MIDI timestamps, a look-ahead in front of now.
 * opts: { player (sid-player.js createPlayer), send(bytes, at), now() (ms), lookahead() (ms), route, remix,
 *         twoSids, pitchScale, lead (ms before the first frame), bytesPerMs, slack (ms), keepalive (ms),
 *         resendAfter (ms), onError(err) }
 * A frame goes when it is due, or as soon as the line is free; when the line is more than `slack` behind, a frame's
 * changes wait for the next one (merged).
 */
export class AsidStream {
  constructor(opts) {
    this.o = { now: () => performance.now(), lookahead: () => 200, route: 'both', lead: 60, bytesPerMs: MIDI_BYTES_PER_MS, slack: 5, keepalive: 1000, resendAfter: 2100, ...opts };
    this.player = opts.player;
    this.chips = opts.chips ?? (opts.twoSids ? 2 : 1);
    this.enc = new AsidEncoder({ remix: opts.remix, pitchScale: opts.pitchScale ?? 1 });
    this.msPerCycle = 1000 / this.player.clock;
    this.running = false;
    this.route = this.o.route;
    this.pendingRoute = null;
    this.frames = 0; this.merged = 0; this.bytes = 0;
    this.recent = []; // [at, bytes] of the last messages (the rate shown)
    this.firstAt = null;
    this.error = null;
  }
  get remix() { return this.enc.remix; }
  start() {
    const t0 = this.o.now() + this.o.lead;
    Object.assign(this, { t0, line: t0, next: t0, running: true, last50: -Infinity, resendAt: null });
    this.emit(startMsg(), t0);
    this.applyRoute(this.route, t0);
    this.pump();
  }
  setRoute(route) { if (route !== this.route) { this.route = route; if (this.running) this.pendingRoute = route; } }
  applyRoute(route, t) {
    this.r = routeOf(route, this.chips);
    for (const m of this.r.prime) this.emit(m, t);
    this.enc.invalidate();
    this.resendAt = this.r.resend ? t + this.o.resendAfter : null;
  }
  /** Schedule the frames due within the look-ahead. Returns how many. */
  pump() {
    if (!this.running) return 0;
    const until = this.o.now() + this.o.lookahead();
    let n = 0;
    while (this.running && this.next <= until) {
      let fr;
      try { fr = this.player.next(); } catch (err) { this.error = err; this.stop(); this.o.onError?.(err); break; }
      const t = this.t0 + fr.at * this.msPerCycle;
      for (const [c, r, v] of fr.writes) this.enc.write(c, r, v);
      this.flushAt(t);
      this.next = this.t0 + (fr.at + fr.period) * this.msPerCycle;
      this.frames++; n++;
    }
    return n;
  }
  flushAt(t) {
    if (this.pendingRoute) { const r = this.pendingRoute; this.pendingRoute = null; this.applyRoute(r, t); }
    if (this.resendAt != null && t >= this.resendAt) { this.enc.invalidate(); this.resendAt = null; }
    if (this.line > t + this.o.slack) { this.merged++; return; } // the line is behind: these changes go with a later frame
    for (const [chip, cmd] of this.r.targets) {
      const slots = this.enc.flush(chip);
      if (!slots) continue;
      this.emit(frameMsg(cmd, slots), t);
      if (this.firstAt == null) this.firstAt = this.lastAt;
    }
    for (let c = 0; c < TUNE_CHIPS; c++) if (!this.r.targets.some(([x]) => x === c)) this.enc.drop(c);
    if (this.r.keepalive && t - this.last50 >= this.o.keepalive) this.emit(frameMsg(SID2, new Map()), t);
  }
  emit(msg, t) {
    const at = Math.max(t, this.line);
    this.o.send(msg, at);
    this.line = at + msg.length / this.o.bytesPerMs;
    if (msg[2] === SID2) this.last50 = at;
    this.bytes += msg.length;
    this.recent.push([at, msg.length]);
    if (this.recent.length > 600) this.recent.splice(0, 300);
    this.lastAt = at;
  }
  /** Stop: the Stop message after what is already scheduled. Returns when it goes. */
  stop() {
    if (!this.running) return this.stoppedAt ?? this.o.now();
    this.running = false;
    this.stoppedAt = Math.max(this.o.now(), this.line);
    this.o.send(stopMsg(), this.stoppedAt);
    return this.stoppedAt;
  }
  /** Milliseconds played so far (0 before the first frame sounds). */
  position(now = this.o.now()) { return Math.max(0, Math.min(now, this.running ? now : this.stoppedAt) - this.t0); }
  /** Bytes a second over the last second (what the MIDI line carries; 3125 at most). */
  rate(now = this.o.now()) { let n = 0; for (const [at, len] of this.recent) if (at > now - 1000 && at <= now) n += len; return n; }
}

// ------------------------------------------------------------------ the unit's knobs over MIDI while ASID plays
// midi.cpp HandleControlChange: CC 1-36 on the master or a voice channel move a pot (value << 3); in ASID mode
// ui_pots.cpp movedPotAsid turns it into a remix of both chips (or the one PRESET UP / DOWN picked: A1, A2).
// Sent before the unit is in ASID mode they would move the preset's knobs instead: only while the page plays.
export const potOf = (v) => (v & 0x7f) << 3;
export const widthOf = (v) => Math.max(30, potOf(v) << 1); // asidUpdateWidth: 12-bit pulse width, at least 30
export function octaveOf(v) { const p = potOf(v); return p < 20 ? -2 : p < 341 ? -1 : p < 682 ? 0 : p < 1003 ? 1 : 2; }
export const fineOf = (v) => (potOf(v) >> 4) + 978; // a factor / 1024; 1009 (FINETUNE_0_CENTS) is the centre
export const FINE_CENTRE = 1009;
export const loresOf = (v) => (potOf(v) >> 5) - 16; // an offset on a 4-bit value (attack ... release, resonance)
export const cutoffOf = (v) => potOf(v) >> 1; // FO: + (this - 256) on the cutoff's top 8 bits; FS: x (this >> 1) / 128
const signed = (n) => (n > 0 ? `+${n}` : String(n));
export const cents = (fine) => Math.round(1200 * Math.log2(fine / FINE_CENTRE));

/** The knobs, per voice (cc: one per voice) or for the chip, with their centre CC value and the unit's reading. */
export const VOICE_KNOBS = [
  { key: 'width', label: 'Width', cc: [2, 10, 18], centre: 64, hold: true, format: (v) => `${((widthOf(v) * 100) / 4096).toFixed(1)}%`,
    title: 'The pulse width, replacing the tune\'s (0.7-49.6%) until a short press of RESET on the unit' },
  { key: 'tune', label: 'Tune', cc: [3, 11, 19], centre: 64, format: (v) => (octaveOf(v) ? `${signed(octaveOf(v))} oct` : '0'),
    title: 'Octaves up or down (-2 to +2); noise is not transposed' },
  { key: 'fine', label: 'Fine', cc: [4, 12, 20], centre: 62, format: (v) => `${signed(cents(fineOf(v)))} ct`,
    title: 'Fine tune, about ±54 cents (62 is the centre)' },
  { key: 'attack', label: 'Attack', cc: [6, 14, 22], centre: 64, format: (v) => signed(loresOf(v)), title: 'Added to the tune\'s attack (0-15)' },
  { key: 'decay', label: 'Decay', cc: [7, 15, 23], centre: 64, format: (v) => signed(loresOf(v)), title: 'Added to the tune\'s decay (0-15)' },
  { key: 'sustain', label: 'Sustain', cc: [8, 16, 24], centre: 64, format: (v) => signed(loresOf(v)), title: 'Added to the tune\'s sustain (0-15)' },
  { key: 'release', label: 'Release', cc: [9, 17, 25], centre: 64, format: (v) => signed(loresOf(v)), title: 'Added to the tune\'s release (0-15)' },
];
export const CHIP_KNOBS = [
  { key: 'cutoff', label: 'Cutoff', cc: 59, centre: 64,
    format: (v, mode = 'FO') => (mode === 'FS' ? `${Math.round(((cutoffOf(v) >> 1) * 100) / 128)}%` : signed(cutoffOf(v) - 256)),
    title: 'FO: added to the cutoff (its top 8 bits); FS: the cutoff scaled 0-198%. ARP MODE on the unit switches FO / FS' },
  { key: 'reso', label: 'Resonance', cc: 33, centre: 64, format: (v) => signed(loresOf(v)), title: 'Added to the resonance (0-15)' },
];
/** A knob's control change on `channel` (0-15). */
export const knobCC = (channel, cc, v) => [0xb0 | (channel & 15), cc, v & 0x7f];
/** The knobs at their centre (Width has none: it stays until RESET). */
export const centreKnobs = () => Object.fromEntries([
  ...VOICE_KNOBS.flatMap((k) => k.cc.map((_, i) => [`${k.key}${i}`, k.centre])),
  ...CHIP_KNOBS.map((k) => [k.key, k.centre]),
]);

/** The display texts while ASID plays (asid.cpp and ui_buttons.cpp), for the page's notes. */
export const DISPLAY_TEXTS = [
  ['AS', 'ASID mode: the remix acts on both chips (AF: SID+FM on an ARM2SID)'],
  ['A1 / A2', 'PRESET DOWN / UP picked chip 1 or 2 for the remix'],
  ['AC', 'Clean (LFO SQUARE): the tune as it is, the remix kept'],
  ['FO / FS', 'Cutoff offset or scaling (ARP MODE)'],
  ['nC / uC', 'Filter calibration off or on (LFO TRI)'],
  ['SH', 'Shift (LFO NOISE held): a button or knob restores its part'],
  ['Dots', 'Left: SID 1 remixed; right: SID 2'],
];
