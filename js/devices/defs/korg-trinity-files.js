// Korg Trinity disk files: .PCG (programs, Solo or MOSS programs, combinations, drum kits, global settings) and .SNG (songs).
//
// PCG: "KORG;", at 24 where the list of contents ends (counted from 0: 80), at 32 the contents [id, count, bytes]: 0 programs,
// 1 Solo, 2 combinations, 3 drum kits, 4 global, 5 MOSS; FFFF: not there. Sounds stand bank by bank behind the bank's number.

import { downloadBlob } from '../../core/ui/dom.js';
import * as X from './korg-trinity-codec.js';
import * as S from './korg-trinity-song.js';

const PARTS = { 0: 'program', 1: 'solo', 2: 'combi', 3: 'kit', 4: 'global', 5: 'moss' };
const { M, FN, SIZE, COUNT } = X;

export function readPcg(b) {
  if (!b || b.length < 80 || String.fromCharCode(...b.slice(0, 5)) !== 'KORG;' || b[5] !== 0) return null;
  const w = (at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
  const items = [];
  let at = w(24, 4);
  if (at < 40 || at > 200) return null;
  for (let e = 32; e + 8 <= w(24, 4); e += 8) {
    const object = PARTS[w(e, 2)];
    const size = w(e + 4, 4);
    if (!object || !size) continue;
    if (at + size > b.length) return null;
    const end = at + size;
    if (object === 'global') items.push({ object, bank: 0, n: 0, data: b.slice(at, at + SIZE.global) });
    else if (object === 'kit') for (let n = 0, p = at + 2; p + SIZE.kit <= end; n++, p += SIZE.kit) items.push({ object, bank: 0, n, data: b.slice(p, p + SIZE.kit) });
    else {
      const bankSize = 2 + COUNT * SIZE[object];
      for (let p = at; p < end; p += bankSize) {
        const bank = object === 'program' || object === 'combi' ? w(p, 2) : X.OPTION_BANK;
        for (let n = 0; n < COUNT && p + 2 + (n + 1) * SIZE[object] <= end; n++) items.push({ object, bank, n, data: b.slice(p + 2 + n * SIZE[object], p + 2 + (n + 1) * SIZE[object]) });
      }
    }
    at = end;
  }
  return items.length ? items : null;
}

const WORD = { program: 'program', solo: 'Solo program', moss: 'MOSS program', combi: 'combination', kit: 'drum kit', global: 'global settings', song: 'song' };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const itemLabel = (it) => (it.object === 'global' ? 'Global settings' : it.object === 'song' ? S.songName(it.n) : it.object === 'kit' ? `Kit ${X.kitName(it.n)}` : `${it.object === 'combi' ? 'Combination' : 'Program'} ${it.object === 'moss' ? 'M' : it.object === 'solo' ? 'S' : X.BANKS[it.bank]}${String(it.n).padStart(3, '0')}`);
const nameOf = (it) => (it.object === 'global' ? '' : X.text(it.data, 0, 16));
const contents = (items) => ['program', 'solo', 'moss', 'combi', 'kit', 'song'].map((o) => [items.filter((i) => i.object === o).length, WORD[o]]).filter(([n]) => n).map(([n, w]) => plural(n, w)).concat(items.some((i) => i.object === 'global') ? ['global settings'] : []).join(', ');
const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
const stem = (name, or) => String(name || '').replace(/\.[^.]*$/, '') || or;
const message = (ch, it) => ({ program: () => M.programs(ch, it.bank, it.n, it.data), solo: () => M.voices(ch, 'solo', it.n, it.data), moss: () => M.voices(ch, 'moss', it.n, it.data), combi: () => M.combis(ch, it.bank, it.n, it.data), kit: () => M.kit(ch, it.n, it.data), global: () => M.global(ch, it.data) })[it.object]();

/** who: the unit's name; memory: { read(api), write(api, songs) } of the sequencer. */
export function trinityFiles(who, memory) {
  const answer = (raw) => [FN.ok, FN.error, FN.format].includes(X.parse(raw)?.fn);
  async function choose(api, items, title) {
    const f = items.length === 1 ? { i: '0' } : await api.form(title, [{ key: 'i', label: 'Item', type: 'select', value: '0', options: items.map((it, i) => ({ value: String(i), label: `${itemLabel(it)} ${nameOf(it)}`.trim() })) }], 'Open');
    return f ? items[Number(f.i)] : null;
  }
  function open(api, it) {
    api.g.setObjectData(it.object, Uint8Array.from(it.object === 'song' ? it.data.slice(0, SIZE.song) : it.data));
    api.toast(`${itemLabel(it)} ${nameOf(it)} is in the editor. Nothing was sent.`, 'info', 6000);
    api.g.nav?.(it.object);
  }
  async function send(api, items, label) {
    const kinds = ['program', 'solo', 'moss', 'combi', 'kit', 'global'].filter((o) => items.some((i) => i.object === o));
    const f = kinds.length === 1 ? { what: kinds[0] } : await api.form(`Send ${label}`, [{ key: 'what', label: 'What', type: 'select', value: 'all', options: [{ value: 'all', label: `All: ${contents(items)}` }, ...kinds.map((o) => ({ value: o, label: contents(items.filter((i) => i.object === o)) }))] }], 'Send');
    if (!f) return;
    const some = items.filter((i) => f.what === 'all' || i.object === f.what);
    if (!(await api.confirm(`Send ${label}`, `This stores ${contents(some)} in the ${who}, in place of what is there. Memory Protect must be off.`, 'Send'))) return;
    let refused = 0;
    try {
      for (const [i, it] of some.entries()) {
        api.g.setBusy?.(1, `Sending to the ${who} ${i + 1}/${some.length}`);
        let r = null;
        try { r = await api.g.client.request(message((api.ctx?.deviceId ?? 0) & 15, it), { match: (_m, raw) => answer(raw), timeout: 8000 }); } catch { /* no answer: counted */ }
        if (X.parse(Uint8Array.from(r?.raw ?? []))?.fn !== FN.ok) { refused++; if (refused > 5 && refused > i) { api.toast(`The ${who} refuses or does not answer; stopped after ${i + 1}.`, 'warn', 8000); return; } }
      }
    } finally { api.g.setBusy?.(0); }
    api.toast(refused ? `${refused} of ${some.length} were refused or not answered.` : `Stored ${contents(some)}.`, refused ? 'warn' : 'good', 6000);
  }
  const pcg = {
    kind: 'korg-pcg', label: `${who} PCG`, accept: '.pcg,.PCG', ext: '.pcg',
    identify: (b, name) => { const items = readPcg(bytesOf(b)); return items ? { name: stem(name, 'PCG'), notes: `${who} PCG: ${contents(items)}` } : null; },
    actions: [
      { label: 'Open...', title: 'One of its programs, combinations or drum kits into its page', run: async (api, e) => { const items = readPcg(bytesOf(e.bytes)); if (!items) { api.toast(`Not a ${who} PCG.`, 'warn'); return; } const it = await choose(api, items, `Open from ${e.name}`); if (it) open(api, it); } },
      { label: `Send to the ${who}...`, title: `Store its contents in the ${who}`, needs: 'reply', run: async (api, e) => { const items = readPcg(bytesOf(e.bytes)); if (items) await send(api, items, e.name || 'the file'); } },
    ],
    patches: (b) => (readPcg(bytesOf(b)) || []).filter((it) => it.object !== 'global').map((it) => ({ object: it.object, name: nameOf(it), data: it.data, tags: [] })),
  };
  const songsOf = (list) => list.map((s) => ({ object: 'song', ...s }));
  const sng = {
    kind: 'korg-sng', label: `${who} SNG`, accept: '.sng,.SNG', ext: '.sng',
    identify: (b, name) => { const songs = S.readSng(bytesOf(b)); return songs ? { name: stem(name, 'SNG'), notes: `${who} SNG: ${plural(songs.length, 'song')} (${songs.slice(0, 4).map((s) => S.songText(s.data)).join(', ')}${songs.length > 4 ? ', ...' : ''})` } : null; },
    actions: [
      { label: 'Open...', title: 'The settings of one of its songs into the Song page; the events stay in the file', run: async (api, e) => { const songs = S.readSng(bytesOf(e.bytes)); if (!songs?.length) { api.toast(songs ? 'The file has no songs.' : `Not a ${who} SNG.`, 'warn'); return; } const it = await choose(api, songsOf(songs), `Open from ${e.name}`); if (it) open(api, it); } },
      {
        label: `Send to the ${who}...`, title: `Its songs in place of all songs in the ${who}`, needs: 'reply',
        run: async (api, e) => { const songs = S.readSng(bytesOf(e.bytes)); if (!songs) return; if (await api.confirm(`Send ${e.name}`, `This replaces all songs in the ${who} with this file's ${plural(songs.length, 'song')}. Protect Song must be off.`, 'Send')) { await memory.write(api, songs); api.toast(`Sent ${plural(songs.length, 'song')}.`, 'good', 6000); } },
      },
    ],
    patches: () => [],
  };
  const saveSng = { label: 'Save .SNG...', title: `Read all songs and save them as a ${who} .SNG file`, needs: 'reply', run: async (api) => { downloadBlob(S.writeSng(await memory.read(api)), `${who.toUpperCase()}.SNG`); } };
  const readFile = (_file, b) => { const items = (readPcg(bytesOf(b)) || []).filter((it) => it.object !== 'global'); return items.length ? items.map((it) => ({ object: it.object, data: it.data, name: nameOf(it), label: itemLabel(it) })) : null; };
  return { files: [pcg, sng], saveSng, readFile };
}
