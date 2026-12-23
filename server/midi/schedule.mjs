// The queue of one MIDI output: messages go out when they are due, in the order of their times (equal times: in the
// order they came), as Web MIDI's send(data, timestamp) does. A message that is due goes before one that waits.
//
// Timers wake a little early and the last moments are waited out awake, so a clock or a stream stays even: on Windows
// a timer can be late by up to 16 ms, so the time it wakes early grows when it is seen to be late.

const MAX_ITEMS = 50000;

export class MidiSchedule {
  constructor({ now, send, setTimer = setTimeout, clearTimer = clearTimeout, soon = setImmediate }) {
    Object.assign(this, { now, send, setTimer, clearTimer, soon });
    this.items = [];
    this.timer = null;
    this.spinning = false;
    this.early = 1.5; // ms
  }

  /** {data, at (ms, 0: now), tag} */
  push(item) {
    if (this.items.length >= MAX_ITEMS) throw new Error('too many messages are waiting');
    const at = item.at || 0;
    let i = this.items.length;
    while (i > 0 && (this.items[i - 1].at || 0) > at) i--;
    this.items.splice(i, 0, item);
    if (i === 0) this.run();
  }

  /** Drop what waits (only what came with `tag`, when given). */
  clear(tag) { this.items = tag === undefined ? [] : this.items.filter((x) => x.tag !== tag); }

  run() {
    this.clearTimer(this.timer);
    this.timer = null;
    while (this.items.length) {
      const left = (this.items[0].at || 0) - this.now();
      if (left <= 0.02) { this.send(this.items.shift()); continue; }
      if (left <= this.early) {
        if (!this.spinning) { this.spinning = true; this.soon(() => { this.spinning = false; this.run(); }); }
        return;
      }
      const wake = this.now() + left - this.early;
      this.timer = this.setTimer(() => {
        const late = this.now() - wake;
        this.early = late > this.early ? Math.min(16, late + 0.5) : Math.max(1.5, this.early * 0.98);
        this.run();
      }, left - this.early);
      return;
    }
  }
}
