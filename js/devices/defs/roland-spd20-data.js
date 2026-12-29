// The 700 instruments of the Roland SPD-20 in the order of their numbers, from its owner's manual (pages 88-92): [letter, group, names].
export const LISTS = [
  ['b', 'Bass drum', 'Dry Kick|Dry Medium Kick|Dry Hard Kick|Meat Kick|Pillow Kick|Jazz Kick 1|Jazz Kick 2|Maple Kick|Real Kick|Vintage Kick 1|Vintage Kick 2|26" Deep Kick|'
    + 'Medium Kick|Oyster Kick|Open Kick|Big Low Kick|Wood Beater Kick|Deep Kick|Room Kick 1|Room Kick 2|Reverb Kick|Deep Reverb Kick|Mondo Kick|'
    + 'Mondo Deep Kick|Mondo Reverb Kick|Solid Kick|Reverb Solid Kick|House Kick|Dance Kick|Deep Dance Kick|Rap Kick 1|Rap Kick 2|Plastic Kick 1|'
    + 'Plastic Kick 2|Gabba Kick|Jungle Kick|Electronic Kick 1|Electronic Kick 2|TR-808 Kick 1|TR-808 Kick 2|TR-808 Kick 3|808 Electronic Kick|'
    + '808 Boom Kick 1|808 Boom Kick 2|TR-909 Kick 1|TR-909 Kick 2|TR-909 Kick 3|909 Hard Kick|TR-606 Distortion Kick|CR-78 Kick'],
  ['S', 'Snare drum', 'Piccolo Snare Soft|Piccolo Snare Hard|Piccolo Snare Rim Shot|Beech Snare Soft|Beech Snare Hard|Beech Snare Rim Shot|Acoustic Snare Soft|'
    + 'Acoustic Snare Hard|Acoustic Snare Rim Shot|Steel Snare Soft|Steel Snare Hard|Steel Snare Rim Shot|Loose Snare Soft|Loose Snare Hard|'
    + 'Loose Snare Rim Shot|Medium Snare 1 Soft|Medium Snare 1 Hard|Medium Snare 1 Rim Shot|Medium Snare 2 Soft|Medium Snare 2 Hard|Medium Snare 2 Rim Shot|'
    + 'Concert Snare Soft|Concert Snare Hard|Concert Snare Rim Shot|Concert Snare Roll|Concert Snare Buzz|Roll Snare|Brass Snare Soft|Brass Snare Hard|'
    + 'Ring Snare Soft|Ring Snare Hard|High Piccolo Snare|Medium Fat Snare|TD-7 Acoustic Snare|Real Snare|L.A. Snare|L.A. Fat Snare|Fat Snare|'
    + 'Brush Roll Snare 1|Brush Roll Snare 2|Brush Swish Snare|Brush Slap Snare 1|Brush Slap Snare 2|Brush Slap Snare 3|Brush Slap Snare 4|Rock Snare|'
    + 'Rocker Snare|Rockin\' Snare|Rock Light Snare|Rock Rim Shot Snare|Rock Splatter Snare|Light Snare|Big Shot Snare|Hyper Snare|Splatter Snare|'
    + 'Super Light Snare|Super Whack Snare|Cracker Snare|Cruddy Snare|Dopin\' Snare|House Snare|House Dopin\' Snare|Reggae Snare 1|Reggae Snare 2|Swing Snare|'
    + '90\'s Snare|Digital Snare|FX Snare|Rage Snare|Jungle Tiny Snare|Jungle Rim Snare|Electronic Snare 1|Electronic Snare 2|TR-808 Snare 1|TR-808 Snare 2|'
    + 'TR-909 Snare|TR-707 Snare|TR-606 Snare|CR-78 Snare|Ambient Cross Stick|Hall Cross Stick|Analog Cross Stick|Ragga Cross Stick|TR-808 Cross Stick|'
    + 'TR-909 Cross Stick|CR-78 Cross Stick'],
  ['t', 'Tom-tom', 'Big Tom 1 Soft|Big Tom 1 Hard|Big Tom 2 Soft|Big Tom 2 Hard|Studio Tom 1 Soft|Studio Tom 1 Hard|Studio Tom 2 Soft|Studio Tom 2 Hard|Jazz Tom 1 Soft|'
    + 'Jazz Tom 1 Hard|Jazz Tom 2 Soft|Jazz Tom 2 Hard|Vintage Tom 1 Soft|Vintage Tom 1 Hard|Vintage Tom 2 Soft|Vintage Tom 2 Hard|Double Head Tom 1|'
    + 'Double Head Tom 2|Fusion Tom 1|Fusion Tom 2|Real Tom 1|Real Tom 2|Birch Tom 1|Birch Tom 2|Bowl Tom 1|Bowl Tom 2|Room Tom 1|Room Tom 2|Acoustic Tom 1|'
    + 'Acoustic Tom 2|Rock Tom 1|Rock Tom 2|Brush Slap Tom 1|Brush Slap Tom 2|Electronic Tom|2-Tone Electronic Tom|Bright Electronic Tom|TR-808 Tom|'
    + 'TR-909 Tom|909 Whack Tom'],
  ['h', 'Hi-hat cymbal', 'Pop Closed Hi-Hat Inner|Pop Closed Hi-Hat Outer|Pop Open Hi-Hat Inner|Pop Open Hi-Hat Outer|Pop Pedal Hi-Hat|Real Closed Hi-Hat Inner|'
    + 'Real Closed Hi-Hat Outer|Real Open Hi-Hat Inner|Real Open Hi-Hat Outer|Real Pedal Hi-Hat|Brush Closed Hi-Hat|Brush Open Hi-Hat|'
    + 'Pure Closed Hi-Hat Inner|Pure Closed Hi-Hat Outer|Pure Half Open Hi-Hat|Pure Open Hi-Hat|Heavy Closed Hi-Hat|Heavy Open Hi-Hat|Medium Closed Hi-Hat|'
    + 'Medium Open Hi-Hat|Tambourine Closed Hi-Hat|Tambourine Open Hi-Hat|Wheel Closed Hi-Hat|Wheel Open Hi-Hat|Wheel Pedal Hi-Hat|'
    + 'TR-808 Closed Hi-Hat Inner|TR-808 Closed Hi-Hat Outer|TR-808 Open Hi-Hat Inner|TR-808 Open Hi-Hat Outer|TR-909 Closed Hi-Hat|TR-909 Open Hi-Hat|'
    + 'CR-78 Closed Hi-Hat|CR-78 Open Hi-Hat'],
  ['H', 'Hi-hat for pedal control', 'Pop Hi-Hat Inner|Pop Hi-Hat Outer|Real Hi-Hat Inner|Real Hi-Hat Outer|Brush Hi-Hat|Pure Hi-Hat Inner|Pure Hi-Hat Outer|Heavy Hi-Hat|Medium Hi-Hat|'
    + 'Wheel Hi-Hat|TR-808 Hi-Hat Inner|TR-808 Hi-Hat Outer|TR-909 Hi-Hat|CR-78 Hi-Hat|Chenchen Hi-Hat|Shekere Hi-Hat|Hand Cymbal Hi-Hat'],
  ['C', 'Crash/ride cymbal', 'Crash Cymbal 1|Crash Cymbal 2|Quick Crash Cymbal|Crash Cymbal Soft|Chinese Cymbal 1|Chinese Cymbal 2|Chinese Cymbal 3|Sizzle Chinese Cymbal|'
    + 'Splash Cymbal 1|Splash Cymbal 2|Pgy Crash Cymbal 1|Pgy Crash Cymbal 2|Pgy Chinese Cymbal|Pgy Splash Cymbal|Ride Cymbal 1|Ride Bell Cymbal 1|'
    + 'Ride Cymbal 2|Ride Bell Cymbal 2|Ride Cymbal 3|Ride Bell Cymbal 3|Sizzle Ride Cymbal 1|Sizzle Ride Bell Cymbal 1|Sizzle Ride Cymbal 2|'
    + 'Sizzle Ride Bell Cymbal 2|Sizzle Ride Cymbal 3|Sizzle Ride Bell Cymbal 3|Pgy Ride Cymbal 1|Pgy Ride Cymbal 2|Brush Crash Cymbal|'
    + 'Brush Sizzle Crash Cymbal|Brush Ride Cymbal|Brush Sizzle Ride Cymbal|Hand Cymbals|Mallet Cymbal|TR-808 Cymbal|TR-606 Cymbal'],
  ['L', 'Latin percussion', 'R-8 Bongo High|R-8 Bongo Low|Bongo High|Bongo Low 1|Bongo Low 2|R-8 Conga High Mute|R-8 Conga High Open|R-8 Conga Low Open|Conga High Mute|'
    + 'Conga High Slap|Conga High Open|Conga Low Open 1|Conga Low Open 2|Cowbell 1|Cowbell 2|Cowbell 3|Cowbell 4|Cowbell 5|Claves 1|Claves 2|Guiro Short|'
    + 'Guiro Long|Maracas|Shaker 1|Shaker 2|Shaker 3|Tambourine 1|Tambourine 2|Timbale High|Timbale High Rim Shot|Timbale Low|Timbale Paila|Vibra Slap|'
    + 'Agogo 1 High|Agogo 1 Low|Agogo 2 High|Agogo 2 Low|Agogo 3|Cabasa|TD-10 Cuica Mute 1|TD-10 Cuica Mute 2|TD-10 Cuica Open|Cuica Mute 1|Cuica Mute 2|'
    + 'Cuica Open|Pandeiro 1 Mute|Pandeiro 1 Slap|Pandeiro 1 Open|Pandeiro 2 Mute|Pandeiro 2 Slap|Pandeiro 2 Open|Pandeiro 3|R-8 Surdo Rim|R-8 Surdo Mute|'
    + 'R-8 Surdo Open|Surdo Mute|Surdo Open|Tamborim 1 Mute|Tamborim 1 Slap|Tamborim 1 Open|Tamborim 2 Open|TD-10 Samba Whistle Short|'
    + 'TD-10 Samba Whistle Long|Samba Whistle Short|Samba Whistle Long|Caxixi|Berimbau Mute|Berimbau Open|Berimbau Up|Berimbau Down|Caixa Mute|'
    + 'Caixa Open Soft|Caixa Open Hard|Caixa Roll|Rain Stick|Samba Bateria|Samba Loop|Shaker Loop'],
  ['i', 'Indian percussion', 'Sarna Bell|Baya 1 Slide|Baya 1 Gin|Baya 1 Ka|Baya 1 Ge|Baya 2 Ge|Tabla 1 Na|Tabla 1 Tin|Tabla 1 Tun|Tabla 1 Ti|Tabla 2 Te|Tabla 2 Na 1|Tabla 2 Na 2|'
    + 'Tabla 2 Tun|Pot Drum 1 Low|Pot Drum 1 High|Pot Drum 1 Accent|Pot Drum 2 Mute|Pot Drum 2 Long|Pot Drum 2 Short|Dholak Ga|Dholak Ta|Dholak Tun|'
    + 'Dholak Na|Madal Da|Madal Din|Madal Ta|Khole|Dhol 1|Dhol 2|Dhol 3|Dhol 4|Tabla Baya Loop'],
  ['F', 'African, Middle Eastern, Australian, other', 'Shekere|Djembe 1 Center|Djembe 1 Rim|Djembe 2|Djembe 3|Djembe 4|Talking Drum 1 Down|Talking Drum 1 Up|Talking Drum 2|Afro Drum Open 1|'
    + 'Afro Drum Open 2|Afro Drum Flam|Afro Drum Rattle|Metal Castanets|Bell Tree|Sagat Closed|Sagat Open|Darbuka 1 Dom|Darbuka 1 Tak|Darbuka 2|Doira Dun|'
    + 'Doira Tik|Doholla Dom|Doholla Sak|Doholla Tak|Doholla Roll|Doholla Stop|Rek Dom|Rek Tek|Rek Open|Rek Trill|Bendir|Dawul|Clapstick|Boomerang|'
    + 'Bloom Bell|Afro Loop'],
  ['J', 'Japanese, Korean, Chinese, Southeast Asian', 'Biwa|Atarigane|Hyoshigi|Ohkawa|Tsuzumi 1 High|Tsuzumi 1 Low|Tsuzumi 2|Shime Taiko 1|Shime Taiko 2|Matsuri Taiko|Matsuri Taiko Rim|Taiko 1|Taiko 2|'
    + 'Taiko Rim|Matsuri|Yyoo Dude|Buk|Buk Rim|Jang-Gu|Jing Mute|Jing Soft|Jing Hard|Gengari Mute|Gengari Soft|Gengari Hard|Ban Gu 1|Ban Gu 2|Ban Gu 3|'
    + 'Gu Roll|Gu High|Tang Gu Mute|Tang Gu|Hu Yin Luo Mute|Hu Yin Luo|Nao Bo|Xiao Bo|Small Tam-Tam|Large Tam-Tam|Large Gong|Small Gong|Tiny Gong|Bend Gong|'
    + 'Finger Cymbal|Rama Cymbal|Chenchen Closed|Chenchen Open|Bali Cymbal Closed|Bali Cymbal Open|Thai Gong|Jaws Harp Open|Jaws Harp Wow'],
  ['o', 'Orchestral percussion', 'Sleigh Bell|Tree Chimes|Triangle Mute|Triangle Open|Castanets|Castanets with Hall Ambience|Wood Block|Slapstick|Concert Bass Drum Mute|'
    + 'Concert Bass Drum Open|Timpani 1 Soft|Timpani 1 Hard|Timpani 2|Timpani Bend|Church Bell|Percussion Hit 1|Percussion Hit 2|Percussion Hit 3|'
    + 'Orchestra Hit Major 1|Orchestra Hit Major 2|Orchestra Hit Diminish 1|Orchestra Hit Diminish 2|Orchestra Hit 1|Orchestra Hit 2'],
  ['M', 'Melodic percussion and instruments', 'Glockenspiel|Vibraphone|Xylophone|Marimba 1|Marimba 2|Bass Marimba|Celesta|Tubular Bells 1|Tubular Bells 2|Steel Drum 1|Steel Drum 2|Sitar|'
    + 'Sitar Gliss|Santoor Upper|Santoor Lower|Tambura|Tambura Drone|Hammer Dulcimer Upper|Hammer Dulcimer Lower|Kalimba|Log Drum|Balaphone|Afro Zither|'
    + 'Yang Qin|Bonang|Gender|Saron|Angklung|Gamelan 1|Gamelan 2|Glass|Iron Hammer|Bamboo|Drip|Synth Strings 1|Synth Strings 2|Brass Hit 1 Short|'
    + 'Brass Hit 1 Long|Brass Hit 2 Short|Brass Hit 2 Long|Brass Hit 3 Short|Brass Hit 3 Long|Brass Fall|Choir Soprano|Choir Alto|Choir Bass|Choir Unison 1|'
    + 'Choir Unison 2|Choir 5th 1|Choir 5th 2|Choir 4th 1|Choir 4th 2|Acoustic Bass|Fingered Bass|Picked Bass|Slap Bass|Funky Bass|TB-303 Bass|SH-101 Bass'],
  ['A', 'Analog percussion', 'DR-55 Claves|CR-78 Cowbell|CR-78 Metallic Beat|CR-78 Guiro|CR-78 Tambourine|CR-78 Maracas|CR-78 Bongo|CR-78 Claves|TR-707 Cowbell|TR-727 Agogo|'
    + 'TR-808 Conga|TR-808 Claves|TR-808 Maracas|TR-808 Cowbell|TR-808 Hand Clap|TR-909 Hand Clap'],
  ['d', 'Dance sounds', 'Hand Clap 1|Hand Clap 2|Little Clap|Hip Clap|Afro Clap|Scratch Push|Scratch Pull|Scratch Stereo|DR-550 Scratch Push|DR-550 Scratch Pull|'
    + 'Scratch Bass Drum Push|Scratch Bass Drum Pull|Scratch Snare|Jungle Hat|Jungle Cymbal|Dance Shaker|Tape Rewind|Vinyl Stop|High-Q 1|High-Q 2|'
    + 'Beam High-Q|Air Blip|Techno Snap|Organ Chord|Distortion Guitar|Auh Voice|Techno Chord|Techno Scene|Synth Hit|Distortion Hit|Thin Beef|Techno Hit|'
    + 'Tao Hit|Philly Hit|Analog Bird|Retro UFO|Metal Sweep|Bounce|Distortion Swish|PCM Press|Jungle Roll Kick|Jungle Roll Snare|Techno Loop'],
  ['E', 'Sound effects', 'Burt|Boing 1|Boing 2|Onkey|Tom Noise|Lazer|Feedback Wave|Atmosphere|Bend Synth|Toy Gun|Eddy|R-8 Spark|Rattle|Anvil|Chop|Metal 1|Metal 2|'
    + 'Metal Cross Stick|Crash 1|Crash 2|Explosion|Shot 1|Shot 2|Shot 3|Shot 4|Stick Hit|Noise Accent 1|Noise Accent 2|Noise Accent 3|Noise Accent 4|'
    + 'Random Noise 1|Random Noise 2|Random Noise 3|Random Noise 4|Slide|Uut?|Drop|Emergency|Woody 1|Woody 2|Monster Drum|Can Drum|Wah Guitar Down 1|'
    + 'Wah Guitar Up 1|Wah Guitar Down 2|Wah Guitar Up 2'],
  ['n', 'Natural sounds, human voice', 'Telephone 1|Telephone 2|Doorbell|Dog Bark|Bird|Car Door|Car Stop|Horn|Punch|Glass Crash|Door Close|Metallic Lid|Machine Gun|Pistol|Siren|'
    + 'Drum Major Whistle|Afro Feet|Afro Stomp|Thunder|Stream|Snaps|Human Whistle|Oww!|Woa!|Ooh!|Chiki!|Hey!|Ou!|Ou! Up|Scream|Voice Loop'],
  ['r', 'Ambience, reversed sounds', 'Kick Ambience|Snare Ambience|Tom Ambience|Concert Ambience|Reverse Bend Gong|Reverse Analog Bird|Reverse Laser|Reverse Boing|Reverse Bend Synth|'
    + 'Reverse High-Q|Reverse Beat|Reverse Sitar Gliss|Reverse Yyoo Dude|Reverse Ambience|Reverse Clap|Reverse Cymbal|Reverse Kick|Reverse Shot|'
    + 'Reverse Snare|Reverse Tom'],
];
