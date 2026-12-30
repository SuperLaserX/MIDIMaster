// TC-Helicon units of 2010 and after: the values without a control, by their SysEx numbers. Each of them was proven in two parts (docs/devices/tchelicon-*.md, "No
// control"): set in the unit's own program in emulation, where neither core got it, and searched for in the whole program. A new one here needs that proof first.
import test from 'node:test';
import assert from 'node:assert/strict';

/** Editor: numbers of the preset, numbers of the setup. */
const NONE = {
  'tchelicon-voicelive2': ['198 955 1008-1014', '855 950 952 1000'],
  'tchelicon-voicelive-rack': ['200 975 977 1047-1055', '875 972-974 1022 1056-1064'],
  'tchelicon-voicelive-touch': ['201 898 962 964', '858 891 961 983-984'],
  'tchelicon-voicelive-touch2': ['170 936-944', '732 740 778-779 785 1021-1022 1090-1099'],
  'tchelicon-voicelive-play': ['636-644', '460 505-506 632-634'],
  'tchelicon-voicelive-play-gtx': ['799-805', '1 3 46 53 57 64 193-195 202-204 268 279 310 316 319 326 337 356 361 570 579 619-620 734 736 738 740 742 744 746 748 766 768 770 776-777 785-795'],
  'tchelicon-play-acoustic': ['44-45 74-75 217 867-875 877 879 881 883 885 887 889 891 893 895 897 901 907 909 911 913', '46-47 52-53 58-59 67 76-77 82-83 88-89 218-221 229-232 294 301 306 338 340 348 352 362 384 388 392 396 400 412 417 420 627 636 676-677 686 688 690 692 694 696 698 700 702 810-815 852 854 856 878 880 882 884 886 888 890 892 894 896 898 900 902 904 906 908 910 912 914 941-946'],
  'tchelicon-play-electric': ['653 835-841', '1 48 64 70 81 226-227 234-235 288 299 330 336 339 346 361 378 383 592 601 642-643 654 763 765 769 788 790 792 794 806 808 810 812 814 831 858-859'],
  'tchelicon-singthing': ['685-693', '525 531 571-572 681-683'],
  'tchelicon-voicetone-create-xt': ['176-182', '138 140-141 152 184-189'],
  'tchelicon-voicetone-correct-xt': ['', '6-9'],
  'tchelicon-voicetone-harmony-gxt': ['', '13 16 20-23'],
  'tchelicon-voicetone-synth': ['', '10 14-16'],
  'tchelicon-perform-v': ['611-619', '148 435-436 449 452-455 469-470 472-475 585 590-595 603-609'],
  'tchelicon-perform-vk': ['90 10520-10528', '370 405-408 411 414-417 431-434 479 10529-10537'],
  'tchelicon-perform-ve': ['384 405', '262-263 265 278-281 284 287-290 298-301 340 10520-10530'],
  'tchelicon-perform-vg': ['653-661', '71-72 167 171 484-485 498 501-504 519 521-524 528 551 558 564 569 633 638-643'],
};
const pack = (l) => { const o = []; for (const n of l) { const q = o.at(-1); if (q && q[1] === n - 1) q[1] = n; else o.push([n, n]); } return o.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(' '); };

for (const [file, [preset, setup]] of Object.entries(NONE)) {
  test(`${file}: only proven values have no control`, async () => {
    const { M: { u, P } } = await import(`../js/devices/defs/${file}.js`), of = (rows, l) => pack((l ?? []).map((i) => rows[i][0]).sort((a, b) => a - b));
    assert.equal(of(u.PRESET, P.KEPT), preset); assert.equal(of(u.SETUP, P.SETUP_KEPT), setup);
  });
}
