// Tell the unit a change of many settings at once: a step of undo, redo or compare, a paste (views/editor.js), a part
// copied to others (views/multi.js). The way a change on the page goes, never into a memory of the unit.

import { changeMessages } from './generator.js';
import { auditionRefusal } from './sendto.js';

export const UNDO_LIMIT = 24; // more changed settings than this go as the whole sound, where that send stores nothing

/** The functions of object obj on device context g. send(out, key): how the page sends (objects.js sendOut). */
export function teller(g, obj, send) {
  /** True when a change goes to the unit as it is made (and so a step of undo, redo or compare does). */
  const goes = () => !!obj.liveLink?.(g) || (!obj.notLive && !!g.connected && !(g.cannot && !g.can(obj.needs)));
  /** May undo and compare send the whole of d? Only a sound, and only where that send stores nothing in the unit and
   *  asks nothing (sendto.js auditionRefusal: sendAll.memory, sendAll.question, def.sendQuestion). */
  const wholeOk = (d) => { try { return !!obj.sendAll?.build && !auditionRefusal(g, obj, d) && (!g.cannot || g.can(obj.sendAll.needs ?? obj.needs)); } catch { return false; } };
  /**
   * Tell the unit the change from `from` to `to` (a step of undo, redo or compare) the way a change on the page goes:
   * each setting that differs as its own message, through the same queue and pauses (generator.js changeMessages).
   * More than UNDO_LIMIT settings, or a change the single messages do not carry, go as the whole sound where wholeOk
   * allows it. Nothing is sent while changes wait for a send (notLive; some definitions say it by the unit's state:
   * live changes off) and without a connection: then the change is in the editor only. Where neither way carries
   * the whole change, the single messages there are go, and the state line says that something was not sent.
   * A setting that the definition holds back (its sender gives nothing: a new algorithm on a unit that stops at
   * one) is not sent here either: no message is made up for it, the whole sound goes only by the rule above, and
   * when it is one that changes what other settings are (relayout), the settings after it stay back with it.
   * Each sender is called once and what it gave is sent, or the whole sound in its place: a sender may keep what it
   * sent (changeMessages report).
   * Returns 'params' | 'whole' | 'part' | false.
   */
  function tell(from, to) {
    const link = obj.liveLink?.(g); // (a live link: single settings only, by the definition)
    if (link) return link.step(from, to);
    if (!goes()) return false;
    const rep = {};
    let list = null;
    try { list = changeMessages(obj, from, to, g.ctx, { report: rep }); } catch { list = null; }
    if (list && rep.complete && (list.length <= UNDO_LIMIT || !wholeOk(to))) { for (const c of list) send(c.out, `${obj.key}:${c.key}`); return 'params'; }
    if (wholeOk(to)) { send(obj.sendAll.build(to, g.ctx)); return 'whole'; }
    for (const c of list || []) send(c.out, `${obj.key}:${c.key}`);
    return list?.length ? 'part' : false;
  }
  return { goes, wholeOk, tell };
}
