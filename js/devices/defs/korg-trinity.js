// Korg Trinity series (OS 2.41 and 3.11), with the Solo (bank S) and MOSS (bank M) options. The modules shared with the TR-Rack:
// korg-trinity-*.js; docs/devices/korg-trinity.md.

import { trinityDef } from './korg-trinity-objects.js';
import * as X from './korg-trinity-codec.js';
import * as P from './korg-trinity-params.js';
import * as S from './korg-trinity-song.js';
import { VOICES } from './korg-trinity-voice.js';
import { translators } from './korg-trinity-translate.js';
import { voiceTranslators } from './korg-trinity-voice-translate.js';
import { soloFromProphecy } from './korg-prophecy-translate.js';
import { trinityFiles } from './korg-trinity-files.js';

const { M, FN, SIZE } = X;
const NAME = 'Trinity';
const pages = { ...S.TRINITY_PAGES, SONG: S.SONG_PARAMS, initSong: S.initSong };
const T = translators(pages);
const L = P.LAYOUT.song;
const statusOf = new Map(S.SONG_PARAMS.filter((p) => p.label === 'Status').map((p) => [p.part, p]));

function build({ unit, ch, ask, sound, partTable, step, programObj, combiObj, kitObj, globalObj }) {
  // ---------------------------------------------------------------- Solo and MOSS programs
  const voice = (kind, word, letter, about) => {
    const V = VOICES[kind];
    const to = voiceTranslators(kind, kind === 'solo' ? { ...T, whole: (c, ...a) => soloFromProphecy(c) ?? T.whole(c, ...a) } : T);
    return sound(kind, {
      page: `${word} program`, label: `${word} program`, icon: '◇', params: V.params, sections: V.sections, init: V.init, banks: [[X.OPTION_BANK, `Bank ${letter}`]],
      one: kind === 'solo' ? FN.program : FN.moss, many: FN.programs, req: M.programsReq, write: (c, _b, n, d) => M.voices(c, kind, n, d),
      more: { autoLoad: false, fetchOnOpen: false, note: about, emptySection: V.emptySection, toCommon: to.toCommon, fromCommon: to.fromCommon, generator: { exclude: ['Category', 'Master'] } },
    });
  };
  const soloObj = voice('solo', 'Solo', 'S', 'Needs the Solo option (OS 2). Changes play at once; Store keeps them.');
  const mossObj = voice('moss', 'MOSS', 'M', 'Needs the MOSS option (OS 3). Changes play at once; Store keeps them.');

  // ---------------------------------------------------------------- songs: the sequencer's memory travels whole
  unit.song = 0;
  const memory = {
    async read(api) {
      const songs = S.readMemory(await ask(api, M.multiReq(ch(api.ctx)), (m) => m.fn === FN.multi, 240000));
      if (!songs) throw new Error(`The ${NAME}'s songs could not be read.`);
      return songs;
    },
    async write(api, songs) {
      const bytes = M.multi(ch(api.ctx), S.writeMemory(songs));
      const r = await api.g.client.request(bytes, { match: (_m, raw) => [FN.ok, FN.error, FN.format].includes(X.parse(raw)?.fn), timeout: 20000 + bytes.length });
      const m = X.parse(Uint8Array.from(r.raw ?? r));
      if (m.fn !== FN.ok) throw new Error(m.fn === FN.error && !m.body[0] ? 'Not stored: Protect Song is on (GLOBAL, page 2).' : `The ${NAME} did not take the songs.`);
    },
  };
  const { files, saveSng, readFile } = trinityFiles(NAME, memory);
  const settings = (songs, n, toast) => {
    const s = songs.find((x) => x.n === n);
    if (!s) toast?.(`${S.songName(n)} is empty: a new song is shown.`, 'info', 5000);
    return s ? s.data.slice(0, SIZE.song) : S.initSong();
  };
  const songObj = {
    key: 'song', page: 'Songs', icon: '♫', label: 'Song', size: SIZE.song, cols: 3, params: S.SONG_PARAMS, init: S.initSong, namesFrom: ['program', 'solo', 'moss'], notLive: true,
    sections: [...P.partSections(L), { key: 'audio', label: 'Audio tracks' }, { key: 'names', label: 'Track names' }],
    multi: partTable(L, (i, d) => [0, 2].includes(statusOf.get(i).get(d))),
    target: { label: 'Song', title: 'The song this page shows', options: () => Array.from({ length: S.SONGS }, (_, n) => [n, S.songName(n)]), value: () => unit.song, set: (v) => { unit.song = Number(v); } },
    note: 'The settings of a song. Changes are not sent as you make them: Store in the Trinity reads all songs, changes this one and sends them back. Its events stay.',
    name: S.songText, setName: (d, n) => X.putText(d, 0, 16, n), nameField: S.SONG_NAMES,
    fetch: async (api) => settings(await memory.read(api), unit.song, api.toast),
    receive: () => null,
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); const s = m?.fn === FN.multi && S.readMemory(m.data)?.[0]; if (s) return s.data.slice(0, SIZE.song); } return null; },
    toSyx: (d, ctx) => M.multi(ch(ctx), S.writeMemory([{ n: unit.song, data: S.withSettings(S.newSong(), d) }])),
    actions: [
      {
        label: 'Store in the Trinity...', title: 'These settings into a song; the other songs and all events stay', needs: 'reply', sends: true,
        run: async (api) => {
          const f = await api.form('Store the song settings', [{ key: 'n', label: 'Song', type: 'select', value: String(unit.song), options: Array.from({ length: S.SONGS }, (_, n) => ({ value: String(n), label: S.songName(n) })) }], 'Store');
          if (!f) return;
          const n = Number(f.n);
          const page = Uint8Array.from(api.data);
          const songs = await memory.read(api); // a failed read ends here: nothing is written
          const was = songs.find((s) => s.n === n);
          const data = S.withSettings(was?.data ?? S.newSong(), page);
          await memory.write(api, [...songs.filter((s) => s.n !== n), { n, data }]);
          unit.song = n;
          api.toast(`Stored in ${S.songName(n)}${was ? '; its events stay' : ''}.`, 'good', 5000);
          return true;
        },
      },
      saveSng,
    ],
    slots: {
      label: 'Songs', banks: [[0, 'Songs']], count: S.SONGS, slotLabel: (_b, i) => S.songName(i), name: S.songText, writable: () => false,
      fetchName: async (api, _b, i) => { const s = (await memory.read(api)).find((x) => x.n === i); return s ? S.songText(s.data) : ''; },
      scanBank: async (api, _b, onName) => { const songs = await memory.read(api); for (let i = 0; i < S.SONGS; i++) { const s = songs.find((x) => x.n === i); onName(i, s ? S.songText(s.data) : ''); } },
      fetch: async (api, _b, i) => { unit.song = i; return settings(await memory.read(api), i, api.toast); },
    },
    toCommon: T.multiToCommon, fromCommon: T.multiFromCommon,
  };

  // ---------------------------------------------------------------- dumps: what an option adds is left out where it is missing
  const absent = { silentOk: true, end: (raw) => X.parse(raw)?.fn === FN.error };
  const bank = (word, req, fn, s) => X.BANKS.map((b, i) => step(`${word}s ${b}`, `${word}s, bank ${b}`, (c) => req(c, i), fn, s, i > 1 ? absent : {}));
  const dump = [
    step('Global settings', 'Global settings', M.globalReq, FN.global, 0.5), step('Drum kits', 'Drum kits', (c) => M.kitReq(c), FN.kit, 13),
    ...bank('Program', M.programsReq, FN.programs, 21), step('Programs S/M', 'Solo or MOSS programs', (c) => M.programsReq(c, X.OPTION_BANK), FN.programs, 25, absent),
    ...bank('Combination', M.combisReq, FN.combis, 19), step('Songs', 'Songs', M.multiReq, FN.multi, 25, { timeout: 240000 }),
  ];
  const requests = [
    { label: 'Current program', bytes: (ctx) => M.programReq(ch(ctx)) }, { label: 'Current combination', bytes: (ctx) => M.combiReq(ch(ctx)) }, { label: 'All songs', bytes: (ctx) => M.multiReq(ch(ctx)) },
    { label: 'Global settings', bytes: (ctx) => M.globalReq(ch(ctx)) }, { label: 'All drum kits', bytes: (ctx) => M.kitReq(ch(ctx)) }, { label: 'All data', bytes: (ctx) => M.allReq(ch(ctx)) }, { label: 'Mode', bytes: (ctx) => M.modeReq(ch(ctx)) },
  ];
  return {
    objects: [programObj, soloObj, mossObj, combiObj, songObj, kitObj, globalObj], dump, requests, files, readFile, _memory: memory,
    texts: { [FN.multiReq]: () => 'request all songs', [FN.multi]: (m) => `songs (${S.readMemory(m.data)?.length ?? 0})` },
  };
}

export default trinityDef({
  name: NAME, pages, translate: T, build,
  globalPage: { params: P.TRINITY_GLOBAL_PARAMS, note: 'MIDI channel, clock, MIDI filter and the protect switches are set on the Trinity only.' },
  unitSetup: [
    { name: 'Enable Exclusive', value: 'checked', where: 'GLOBAL, page 2', need: 'everything this editor reads and sends.', required: true },
    { name: 'Enable Program Change, Enable Bank Change', value: 'checked', where: 'GLOBAL, page 2', need: 'Solo and MOSS programs: the editor selects one before it edits it.' },
    { name: 'Protect: Program, Combination, Song', value: 'not checked', where: 'GLOBAL, page 2', need: 'Store.' },
  ],
  coverage: 'Edits programs, Solo and MOSS programs, combinations, song settings, drum kits, user scales, category names and pedals. Reads and stores all banks. Opens and sends .PCG and .SNG disk files. Checked with its own OS in an emulator, not on hardware.',
});
