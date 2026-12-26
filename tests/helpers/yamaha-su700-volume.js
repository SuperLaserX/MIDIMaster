// A disk for the SU700 tests, made here: one song with samples of every kind, notes, recorded values and scenes.
import assert from 'node:assert/strict';
import { openImage } from '../../js/core/disk/image.js';
import * as F from '../../js/devices/defs/yamaha-su700-files.js';
import * as W from '../../js/devices/defs/yamaha-su700-work.js';

export function tone(n, { hz = 441, ch = 1, bits = 16, rate = 44100 } = {}) {
  const top = bits === 8 ? 90 : 12000;
  return { channels: Array.from({ length: ch }, (_, c) => (bits === 8 ? Int8Array : Int16Array).from({ length: n }, (_x, i) => Math.round(top * Math.sin((i * 2 * Math.PI * hz * (c + 1)) / rate)))), bits, rate, start: 0, end: n - 5, name: 'TONE', sides: null };
}
export function sameSample(a, b) {
  assert.deepEqual([a.bits, a.rate, a.start, a.end, a.name, a.channels.length], [b.bits, b.rate, b.start, b.end, b.name, b.channels.length]);
  a.channels.forEach((x, i) => assert.equal(Buffer.compare(Buffer.from(x.buffer, x.byteOffset, x.byteLength), Buffer.from(b.channels[i].buffer, b.channels[i].byteOffset, b.channels[i].byteLength)), 0, 'the sound'));
}
export function volume(name = 'SONG03') {
  const ws = W.newWork(), item = W.newSong(2);
  item.name = name; W.putSong(ws, item);
  W.putSample(ws, item, 0, { ...tone(88200), name: 'BEAT' });
  W.putSample(ws, item, 8, { ...tone(9000), name: 'KICK' });
  W.putSample(ws, item, 9, { ...tone(20000, { hz: 500, bits: 8, rate: 22050 }), name: 'LOFI' });
  W.putSample(ws, item, 24, { ...tone(30000, { hz: 300, ch: 2 }), name: 'STR+1' });
  W.setTempo(item, 133.7);
  W.setNotes(item, W.notesList(item, 8), [{ at: 0, long: 200, velocity: 100 }, { at: 1024, long: 3000, velocity: 50 }, { at: 2048, long: 200, velocity: 127 }]);
  W.setNotes(item, W.notesList(item, 24), [{ at: 512, long: 2000, velocity: 90 }]);
  const list = W.controlList(item, 8);
  W.setEvents(item, list, [...list.events, { pos: 4, tick: 0, fn: F.FN.mute, value: 1 }, { pos: 8, tick: 0, fn: F.FN.mute, value: 0 }]);
  F.set(item.song.tracks[8], F.T.receive, 4);
  W.copyScene(item, 0, 0); W.copyScene(item, 0, 3);
  W.setValue(item, 3, 8, 'pitch', -20); W.setValue(item, 0, 8, 'level', 77);
  return ws;
}
/** The files of floppy images: [{ name, bytes }]. */
export async function filesOf(images) {
  const out = [];
  for (const b of images) { const { volume: v } = await openImage(new Blob([b]), { name: 'SU700.img' }); for (const e of await v.list()) out.push({ name: e.shortName ?? e.name, bytes: Uint8Array.from(await v.fileSource(e).read(0, e.size)) }); }
  return out;
}
