// The Kurzweil PC3's objects and messages: kurzweil-vast-model.js as the PC3 has it.
import { vastModel } from './kurzweil-vast-model.js';

export const {
  HEAD, NAME, nameOf, setName, idOf, lengthOf, label, put16, s16, hexBytes, T, P, S, C, G, STEPS, REST, SIZE, u16, s8, layersOf, layerAt, isKb3, zonesOf, zoneAt, readInfo,
  infoForm, infoBytes, infoOf, setInfo, ARP, boxAt, boxesOf, isPattern, stepsOf, readObject, objectForm, slotId, slotOf, MODEL, encode, unpack, IO, build, LIVE, isOwn,
  parse, parseSegment, parameter, commandOf, ioOf, vpsOf, takeZone,
} = vastModel();
