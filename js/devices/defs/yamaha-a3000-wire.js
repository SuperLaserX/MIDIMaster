// Yamaha A3000 (version 2): its messages and the records in them. Read from its OS 2.00 and checked by running that OS in an emulator Made for the A3000 by the module of its family.
import { make } from './yamaha-aseries-wire.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { bulks, joiner, parseAll, BLOCK, ID, MAX_LINKS, MAX_MEMBERS, NAME, OL, PG, PROGRAMS, SB, SIZE, SP, SQ, SY, TAGS, TAG_OF, WD, YAMAHA, addLink, addMember, ask, asked, bulk, clean, dropLink, dropMember, emptyLink, goodSize, key, knob, link, linkAt, linkCount, links, memberAt, memberCount, members, nameOf, p16, p32, parse, parseSetting, pick, protect, putText, s8, setName, setObject, setText, setUnit, sizedProgram, text, typeOf, u16, u32 } = make(A3000);
