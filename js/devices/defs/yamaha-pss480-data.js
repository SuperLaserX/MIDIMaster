// Yamaha PSS-480 / PSS-580 / PSS-680: names of the preset voices 00-99, and a check number of each (PSS-480, then PSS-680) to recognise a
// preset in a user memory. The names are printed on the panel, not in the program. They
// were put to the numbers by the sound itself, with the list of Portasound JS by Matt Montag, and compared with a photo of the panel as far as it can be read.
export const PRESETS = [
  'Synth Brass', 'Jazz Organ', 'Pipe Organ 1', 'Piano 1', 'Harpsichord 1', 'Electric Piano 1', 'Celesta', 'Vibraphone', 'Marimba 1', 'Steel Drum 1',
  'Violin 1', 'Cello', 'Jazz Guitar', 'Rock Guitar 1', 'Wood Bass 1', 'Trumpet', 'Trombone', 'Horn', 'Soprano Sax', 'Clarinet',
  'Flute', 'Oboe', 'Harmonica', 'Whistle', 'Music Box', 'Honky-Tonk Piano', 'Toy Piano', 'Transistor Organ', 'Tremolo Organ', 'Small Church Organ',
  'Funky Clavi', 'Accordion', 'Glockenspiel', 'Hawaiian Guitar', 'Banjo', 'Bowed Bass', 'Acoustic Guitar', 'Harp', 'Picked Bass', 'Slap Bass',
  'Ukulele', 'Strings', 'Alpenhorn', 'Bagpipe', 'Mute Trumpet', 'Tenor Sax', 'Jug', 'Pan Flute', 'Ice Block', 'Reed Organ',
  'Electronic Organ', 'Pipe Organ 2', 'Piano 2', 'Harpsichord 2', 'Electric Piano 2', 'Glass Celesta', 'Bandoneon', 'Street Organ', 'Synth Bass', 'Marimba 2',
  'Steel Drum 2', 'Chimes', 'Tubular Bells', 'Hand Bell', 'Carillon', 'Synth Tom', 'Timpani', 'Violin 2', 'Rock Guitar 2', 'Tremolo Guitar',
  'Rock Guitar 3', 'Pedal Steel Guitar', '12-String Guitar', 'Classic Guitar', 'Mandolin', 'Sitar', 'Koto', 'Shamisen', 'Jamisen', 'Mute Bass',
  'Electric Bass', 'Wood Bass 2', 'Electric Trumpet', 'Wow Trumpet', 'Tuba', 'Alto Sax', 'Bass Clarinet', 'Bassoon', 'Recorder', 'Ocarina',
  'Piccolo', 'Samba Whistle', 'Brass Ensemble', 'Woodwind Ensemble', 'Human Voice 1', 'Human Voice 2', 'Human Chorus', 'Kazoo', 'Musical Saw', 'Sine Wave',
];
export const PRESET_HASH = [
  "1jeaeu09rd7eg", "1ybc7f21ot1afe", "lpg1175fhiqb", "1j078of54e5an", "pn9wo615xzdqu", "6nfakx1vdv0fx", "n92tms11yqni8", "18n6fnm1l3qx16", "1yeq0aobivhdg", "ddreli1jecaaa", "aqd1ok1oqmguc", "7dr29o18db5ak", "18q0sqd3z6c5n", "9clul413wcepg",
  "1gwnflu9j8egq", "10k7g60tfpv6m", "q57goe1kz4cdk", "1uk3l3s11cqkv4", "1hdowin1y2g717", "1bfwai91j4wlf7", "1jo9n7o1q3s6c8", "b7y2971kil96d", "supf35osdmkp", "1t1iu7u1trtqzq", "1ekedsm1yaegw0", "6pk2yn1jh8thd", "gkdu6nzbt8tn", "14l834y1ul144",
  "70md8f1lvjdgt", "1umjoxyezvu3u", "1gji7uw1mpw8ye", "sn79423bbnh2", "3jah971z0nh57", "1ftb4101utn8bq", "11fh2db1drcjln", "5pwhb21wd7dbu", "jgh86qwuxjzy", "1f9j4xd1j58gp", "skqc1mz2ihti", "oghkre1vjqd28", "1sscf4s1br25ya", "1ae1g31vo5zo7",
  "l356cvu12yal", "14lu8tyjcwhfm", "xf8dxtbegvkz", "qib69p12g13wz", "19hn89vjfam13", "1t7u3yq1649lmw", "12x9wza1lmdo7e", "1w0ark61mtkm5u", "538v16179g70s", "1hwz7izduwdvn", "cwtjwo1k0uo6c", "ljizws1djxqfq", "176heds4pn69y", "12b3lhy1d22500",
  "f1vk17pr8amn", "1juadkzf2stjt", "1egauua18lwz3w", "oon9p71mfw66h", "1zplr5dkf9bb", "qbbqewd3v9qs", "livvxigyfm2w", "12g75vo1na8vjk", "1r9kzec1beln7a", "1wjrjker3anwe", "11xju0w1exw29s", "mlpkxzs0n7kl", "wai4xxk8pq23", "1p1byuq1hoovh0",
  "s4is3f15w3jin", "1hq5xh41ptpwqs", "elvo1h1nnaykf", "191ixhazilmvm", "1f2j9hb1kyiurx", "1twlnsdr65ysj", "wshsvi1ehv0pg", "140bl4d1431jnh", "5wnmjx17am3sx", "1un5znm1gz64hc", "96unox7oz49r", "s4bc396aoyo7", "1jn5edm197dcgm", "8clbac13waqi2",
  "r17h7aw4tjbk", "1aicgtbx9uvpv", "us5kp21dpbmak", "9iofv8a6l81a", "1k259ag11i83ck", "c82kgog4d61m", "9wwps7k6twyr", "xax2ax195x0ft", "j0c7iah9ydgg", "prwf3gl3z16", "t0n6067lrufe", "mn8uin6t4521", "13d7tg3d7o8i7", "1jlbhfk1bhg23y",
  "9idtn3vw2c9p", "117hy6v18tfhyl", "1jeaeu09rd7eg", "1ybc7f21ot1afe", "lpg1175fhiqb", "ii9c7t6zbmmb", "pn9wo615xzdqu", "6nfakx1vdv0fx", "n92tms11yqni8", "18n6fnm1l3qx16", "1yeq0aobivhdg", "ddreli1jecaaa", "aqd1ok1oqmguc", "7dr29o18db5ak",
  "18q0sqd3z6c5n", "9clul413wcepg", "1gwnflu9j8egq", "10k7g60tfpv6m", "q57goe1kz4cdk", "1uk3l3s11cqkv4", "1hdowin1y2g717", "1bfwai91j4wlf7", "1jo9n7o1q3s6c8", "b7y2971kil96d", "supf35osdmkp", "1t1iu7u1trtqzq", "1ekedsm1yaegw0", "6pk2yn1jh8thd",
  "gkdu6nzbt8tn", "14l834y1ul144", "70md8f1lvjdgt", "1umjoxyezvu3u", "1gji7uw1mpw8ye", "sn79423bbnh2", "3jah971z0nh57", "1ftb4101utn8bq", "11fh2db1drcjln", "5pwhb21wd7dbu", "jgh86qwuxjzy", "1f9j4xd1j58gp", "skqc1mz2ihti", "oghkre1vjqd28",
  "1sscf4s1br25ya", "1ae1g31vo5zo7", "l356cvu12yal", "14lu8tyjcwhfm", "xf8dxtbegvkz", "qib69p12g13wz", "19hn89vjfam13", "1t7u3yq1649lmw", "12x9wza1lmdo7e", "1w0ark61mtkm5u", "538v16179g70s", "1hwz7izduwdvn", "1fzcd121oz8hwq", "ljizws1djxqfq",
  "176heds4pn69y", "12b3lhy1d22500", "f1vk17pr8amn", "1juadkzf2stjt", "1egauua18lwz3w", "oon9p71mfw66h", "1zplr5dkf9bb", "qbbqewd3v9qs", "livvxigyfm2w", "12g75vo1na8vjk", "1r9kzec1beln7a", "1wjrjker3anwe", "11xju0w1exw29s", "mlpkxzs0n7kl",
  "wai4xxk8pq23", "1p1byuq1hoovh0", "s4is3f15w3jin", "1hq5xh41ptpwqs", "elvo1h1nnaykf", "191ixhazilmvm", "1f2j9hb1kyiurx", "1twlnsdr65ysj", "wshsvi1ehv0pg", "140bl4d1431jnh", "5wnmjx17am3sx", "1un5znm1gz64hc", "96unox7oz49r", "s4bc396aoyo7",
  "1jn5edm197dcgm", "8clbac13waqi2", "r17h7aw4tjbk", "1aicgtbx9uvpv", "us5kp21dpbmak", "9iofv8a6l81a", "1k259ag11i83ck", "c82kgog4d61m", "9wwps7k6twyr", "xax2ax195x0ft", "j0c7iah9ydgg", "prwf3gl3z16", "t0n6067lrufe", "mn8uin6t4521",
  "13d7tg3d7o8i7", "1jlbhfk1bhg23y", "9idtn3vw2c9p", "117hy6v18tfhyl",
];
