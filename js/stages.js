/**
 * Stage definitions, Vehicle Garage upgrades, and Vehicle Encyclopedia (のりものずかん)
 * for まるが丘のぼうけん 〜 マリオワンダー風アップグレード版 〜
 *
 * Design guarantees:
 *  - Every single normal platform climb is <= 2.0 tiles (Poko max single jump = 2.89 tiles -> ZERO unreachable ledges!)
 *  - Every warp pipe has a real paired destination pipe (down-in -> up-out Mario pipe animation!)
 *  - Rich Mario Wonder mechanics: Wonder Flower -> Wonder Transformation -> Wonder Seed,
 *    Moving Platforms (horizontal & vertical), Crumble Blocks, Bouncy Mushrooms,
 *    Winged Hopping Kurikoro, Fast Kurikoro, Gimmick Treasure Chests, and Goal Pole Finale!
 */

export const TILE = 80;
export const GROUND = 8; // Top of ground is row 8 (y = 640px in 1280x720 world)

export const GARAGE_PARTS = [
  {
    id: 'tires',
    name: 'ぽこカー',
    partLabel: 'タイヤ',
    price: 5,
    vehicleId: 'car',
    vehicleSprite: 'veh_car',
    mora: ['ぽ', 'こ', 'カー'],
    partSprite: 'part_tires',
    abilityShort: 'ぶつかりアタック！',
    abilityVoice: 'てきを どーんと ふきとばせるよ',
    soundKind: 'car',
    x: 605,
  },
  {
    id: 'magnet',
    name: 'パトカー',
    partLabel: 'じしゃく',
    price: 8,
    vehicleId: 'police',
    vehicleSprite: 'veh_police',
    mora: ['パ', 'ト', 'カー'],
    partSprite: 'part_magnet',
    abilityShort: 'コインすいよせ！',
    abilityVoice: 'コインが ぴゅーんと あつまるよ',
    soundKind: 'police',
    x: 775,
  },
  {
    id: 'spring',
    name: 'しょうぼうしゃ',
    partLabel: 'バネはしご',
    price: 12,
    vehicleId: 'fire',
    vehicleSprite: 'veh_fire',
    mora: ['しょ', 'う', 'ぼ', 'う', 'しゃ'],
    partSprite: 'part_spring',
    abilityShort: '2だんジャンプ！',
    abilityVoice: 'そらで もういっかい ジャンプできるよ',
    soundKind: 'fire',
    x: 945,
  },
  {
    id: 'wing',
    name: 'しんかんせん',
    partLabel: 'ウイング',
    price: 16,
    vehicleId: 'shinkansen',
    vehicleSprite: 'veh_shinkansen',
    mora: ['し', 'ん', 'か', 'ん', 'せ', 'ん'],
    partSprite: 'part_wing',
    abilityShort: 'そらをとぶ！',
    abilityVoice: 'ジャンプボタンを ながおしで そらをとぶよ',
    soundKind: 'shinkansen',
    x: 1115,
  },
];

export const ZUKAN_CARDS = [
  { id: 'police', name: 'パトカー', mora: ['パ', 'ト', 'カー'], speech: 'パトカー！ ウーウー！', sprite: 'zukan_police', soundKind: 'police', color: '#3b82f6', stage: 1 },
  { id: 'fire', name: 'しょうぼうしゃ', mora: ['しょ', 'う', 'ぼ', 'う', 'しゃ'], speech: 'しょうぼうしゃ！ カンカン！', sprite: 'zukan_fire', soundKind: 'fire', color: '#ef4444', stage: 1 },
  { id: 'ambulance', name: 'きゅうきゅうしゃ', mora: ['きゅ', 'う', 'きゅ', 'う', 'しゃ'], speech: 'きゅうきゅうしゃ！ ピーポー！', sprite: 'zukan_ambulance', soundKind: 'ambulance', color: '#f97316', stage: 1 },
  { id: 'excavator', name: 'しょべるかー', mora: ['しょ', 'べ', 'る', 'かー'], speech: 'しょべるかー！ ガガガー！', sprite: 'zukan_excavator', soundKind: 'excavator', color: '#eab308', stage: 2 },
  { id: 'dump', name: 'だんぷかー', mora: ['だ', 'ん', 'ぷ', 'かー'], speech: 'だんぷかー！ ブロロロー！', sprite: 'zukan_dump', soundKind: 'dump', color: '#10b981', stage: 2 },
  { id: 'shinkansen', name: 'しんかんせん', mora: ['し', 'ん', 'か', 'ん', 'せ', 'ん'], speech: 'しんかんせん！ シューン！', sprite: 'zukan_shinkansen', soundKind: 'shinkansen', color: '#06b6d4', stage: 2 },
];

function makeGrid(width, height) {
  return Array.from({ length: height }, () => Array(width).fill('.'));
}

function fillGround(grid, fromX, toX) {
  for (let x = fromX; x < toX; x++) {
    for (let y = GROUND; y < grid.length; y++) {
      grid[y][x] = '#';
    }
  }
}

function carve(grid, x0, x1) {
  for (let x = x0; x <= x1; x++) {
    for (let y = GROUND; y < grid.length; y++) {
      grid[y][x] = '.';
    }
  }
}

function solidBox(grid, x, y, w, h, ch = '#') {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      if (yy >= 0 && yy < grid.length && xx >= 0 && xx < grid[0].length) {
        grid[yy][xx] = ch;
      }
    }
  }
}

/**
 * Stage 1: りんごのおか (Mario Wonder Edition!)
 *  - Opening stepped platforms + Key-carrying Fast Kurikoro -> Police Chest
 *  - Real Paired Secret Pipes (x=36 <-> x=151 arrival pipe; x=166 exit pipe <-> x=41 return pipe)
 *  - Crumble Block canyon + Apple hill + Bouncy Mushroom & Stairway to High Road 3-Switch Fire Chest
 *  - WONDER FLOWER ("ふわっとスター・ワンダー！"): starry aurora, low-gravity jumps, sky lifts,
 *    bouncy mushrooms, rhythm hopping Kurikoro -> WONDER SEED + Sky Ambulance Chest!
 *  - Classic Stepping-Stone Staircase -> Golden Goal Pole -> Flower House Fireworks!
 */
export function buildStage1() {
  const W = 196;
  const H = 11;
  const g = makeGrid(W, H);
  fillGround(g, 0, W);

  // Gaps / pits (all safely crossed by jump, crumble blocks, or moving platforms)
  for (const [a, b] of [
    [27, 29],
    [55, 61],
    [88, 91],
    [104, 114],
    [122, 132],
    [160, 163],
  ]) {
    carve(g, a, b);
  }

  // Zone 1: Stepped rhythm platforms (every climb strictly <= 2 tiles!)
  solidBox(g, 7, 6, 4, 1, '#');   // 8 -> 6 (2 tiles!)
  solidBox(g, 12, 4, 3, 1, '#');  // 6 -> 4 (2 tiles!)

  // Zone 2: Real paired Ground Entry Pipe (x=36) & Return Arrival Pipe (x=41)
  solidBox(g, 36, 6, 2, 2, 'P');
  solidBox(g, 41, 6, 2, 2, 'P');

  // Bump blocks at y=5 (snappy, effortless headbutt from y=8!)
  g[5][45] = 'K';
  g[5][47] = 'K';

  // Apple Hill (8 -> 6 = 2 tiles!)
  solidBox(g, 49, 6, 4, 2, '#');

  // Zone 3: Staircase (y=7..4) + High Road (y=2, 2-tile jump from y=4 OR bounce mushroom at x=64!)
  for (let i = 0; i < 4; i++) {
    solidBox(g, 66 + i, GROUND - 1 - i, 1, 1 + i, '#'); // x=66(7),67(6),68(5),69(4)
  }
  solidBox(g, 70, 4, 2, 4, '#');  // landing terrace at y=4
  solidBox(g, 72, 2, 13, 1, '#'); // High Road at y=2 (4 -> 2 = 2 tiles!)
  g[5][78] = 'K';                 // Lower route bonus block

  // Zone 4: Wonder Canyon elevated platforms (ALL <= 2 tiles step from ground or previous platform!)
  solidBox(g, 115, 6, 6, 1, '#'); // 8 -> 6 (2 tiles!)
  solidBox(g, 134, 6, 5, 1, '#'); // 8 -> 6 (2 tiles! Fixed old unreachable y=5!)
  solidBox(g, 140, 4, 6, 1, '#'); // 6 -> 4 (2 tiles!) -> holds Wonder Seed!
  solidBox(g, 146, 2, 3, 1, '#'); // Sky Bonus Island at y=2 (reachable via Wonder low-gravity OR Spring/Wing!)

  // Zone 5: Secret bonus room. Walls and a solid floor keep it from dropping
  // into the wonder canyon or the goal stairs. The only way out is the return pipe.
  solidBox(g, 149, 0, 1, 5, '#');
  solidBox(g, 170, 0, 1, 5, '#');
  solidBox(g, 150, 4, 20, 1, '#'); // 150..169, no hole down to the course
  solidBox(g, 151, 2, 2, 2, 'P');
  solidBox(g, 166, 2, 2, 2, 'P');

  // Zone 6: Classic Mario Goal Pole Stepping-Stone Staircase (x=172..177) + solid base
  for (let i = 0; i < 5; i++) {
    solidBox(g, 172 + i, GROUND - 1 - i, 1, 1 + i, '#'); // 172(7)..176(3)
  }
  solidBox(g, 177, 3, 2, 5, '#'); // Two-tile lip. Pole sits 3.5 tiles past this lip.

  const coins = [
    [8, 5], [9, 5],
    [13, 3],
    [28, 4.5],
    [45, 3.8], [47, 3.8],
    [57, 5], [59, 5],
    [89.5, 4.5],
    // Wonder Sky Coin Arcs!
    [107, 4], [109, 3], [111, 4],
    [117, 4], [119, 4],
    [125, 3.5], [127.5, 2.5], [130, 3.5],
    [136, 4.5],
    // Secret Bonus Room coins!
    [155, 2.8], [158, 2.0], [160, 2.0], [163, 2.8],
    // Goal staircase celebratory arc!
    [179, 2.2],
  ];

  const chests = [
    {
      id: 'police',
      x: 23,
      y: 7,
      lockType: 'key_enemy',
      keyEnemyIdx: 0,
    },
    {
      id: 'fire',
      x: 83,
      y: 1,
      lockType: 'switches',
      switches: [
        { x: 73.5, y: 1 },
        { x: 77, y: 1 },
        { x: 80, y: 1 },
      ],
    },
    {
      id: 'ambulance',
      x: 147,
      y: 1,
      lockType: 'sky_upgrade',
      hintSign: { x: 141, y: 3, icon: 'part_spring' },
    },
  ];

  const enemies = [
    { x: 18.5, y: 7, patrolMin: 15, patrolMax: 21.5, dropsCoin: true, carriesKeyFor: 'police', kind: 'fast' },
    { x: 32, y: 7, patrolMin: 30.2, patrolMax: 35.0, dropsCoin: false, kind: 'hop' },
    { x: 51, y: 5, patrolMin: 49.4, patrolMax: 52.6, dropsCoin: true, kind: 'walk' },
    { x: 76, y: 7, patrolMin: 72.2, patrolMax: 81, dropsCoin: false, kind: 'fast' },
    { x: 84, y: 7, patrolMin: 81.5, patrolMax: 86.5, dropsCoin: false, kind: 'hop' },
    { x: 118, y: 5, patrolMin: 115.4, patrolMax: 120.4, dropsCoin: true, kind: 'hop' },
    { x: 136, y: 5, patrolMin: 134.4, patrolMax: 138.4, dropsCoin: false, kind: 'hop' },
    { x: 156, y: 7, patrolMin: 151, patrolMax: 159.2, dropsCoin: false, kind: 'fast' },
    { x: 163.5, y: 3, patrolMin: 161.5, patrolMax: 165.2, dropsCoin: true, kind: 'walk' }, // Secret room guard!
  ];

  const movingPlatforms = [
    { x: 88.2, y: 6.5, w: 2.6, rangeX: 1.8, rangeY: 0, speed: 1.6, phase: 0 },
    { x: 105.5, y: 6.8, w: 2.8, rangeX: 2.8, rangeY: 0, speed: 1.5, phase: 0.4 },
    { x: 110.5, y: 4.5, w: 2.5, rangeX: 0, rangeY: 1.4, speed: 1.7, phase: 1.1, wonderOnly: true },
    { x: 124.2, y: 6.5, w: 3.0, rangeX: 3.0, rangeY: 0, speed: 1.6, phase: 0.9 },
    { x: 127.0, y: 4.2, w: 2.5, rangeX: 2.0, rangeY: 0.6, speed: 1.8, phase: 0, wonderOnly: true },
    { x: 157.5, y: 2.8, w: 2.4, rangeX: 1.8, rangeY: 0, speed: 1.8, phase: 0.2 }, // Secret room sky lift!
  ];

  const crumbleBlocks = [
    { x: 23, y: 6 }, // First crumble sits over safe ground, not the pit.
    { x: 56, y: 7 },
    { x: 58, y: 7 },
    { x: 60, y: 7 },
    { x: 161, y: 7 },
    { x: 162, y: 7 },
  ];

  const springs = [
    { x: 64.2, y: 7 },
    { x: 102.5, y: 7 },
    { x: 117.5, y: 5 },
    { x: 136.5, y: 5 },
    { x: 167.5, y: 7 },
  ];

  const bells = [];

  // Paired pipes: every enterable pipe emerges smoothly UP out of a real visible destination pipe!
  const pipes = [
    { x: 36, y: 6, w: 2, h: 2, enterable: true, destPipeX: 151, destPipeY: 2, label: 'ひみつ' },
    { x: 41, y: 6, w: 2, h: 2, enterable: false, label: 'でぐち' },
    { x: 151, y: 2, w: 2, h: 2, enterable: false, label: 'いりぐち' },
    { x: 166, y: 2, w: 2, h: 2, enterable: true, destPipeX: 41, destPipeY: 6, label: 'もどる' },
  ];

  const bumpBlocks = [
    { x: 45, y: 5, coinsLeft: 2 },
    { x: 47, y: 5, coinsLeft: 1 },
    { x: 78, y: 5, coinsLeft: 2 },
  ];

  return {
    id: 1,
    title: 'コース 1',
    subtitle: 'りんごのおか',
    deliveryItem: 'apple',
    deliveryWord: 'りんご',
    wonderTitle: 'ふわっとスター・ワンダー！',
    wonderKind: 'star_float',
    wonderFlower: { x: 99, y: 6.5 },
    wonderSeed: { x: 143, y: 2.8 },
    width: W,
    height: H,
    grid: g,
    spawn: { x: 2.5, y: 7 },
    checkpoint: { x: 95, y: 7 },
    pickup: { x: 51, y: 5, kind: 'apple' },
    goal: { poleX: 182.5, poleTopY: 2.2, houseX: 188.5, houseY: 7, signX: 170.5, signY: 7 },
    coins,
    chests,
    enemies,
    movingPlatforms,
    crumbleBlocks,
    springs,
    bells,
    pipes,
    bumpBlocks,
    slides: [],
    bushes: [4, 15, 34, 44, 53, 62, 86, 97, 134, 153, 169],
  };
}

/**
 * Stage 2: すべりざかのおか (Mario Wonder Edition!)
 *  - 3 Linked Star Blocks -> Excavator Chest (snappy y=5 height!)
 *  - Stepped Melon Hill + Crumble Bridge + Bouncy Mushroom launch
 *  - WONDER FLOWER + Rainbow Slide Roller Coaster + 3 Slide Rings -> Dump Chest + WONDER SEED!
 *  - Vertical Elevator + Sky Moving Platforms + Shinkansen Sky Chest
 *  - Classic Stepping-Stone Staircase -> Golden Goal Pole -> Flower House Fireworks!
 */
export function buildStage2() {
  const W = 176;
  const H = 11;
  const g = makeGrid(W, H);
  fillGround(g, 0, W);

  for (const [a, b] of [
    [24, 27],
    [44, 49],
    [108, 113],
    [120, 126],
  ]) {
    carve(g, a, b);
  }

  // 3 linked star blocks at y=5 (crisp, joyful headbutt!) for the Excavator Chest puzzle!
  g[5][13] = 'K';
  g[5][15] = 'K';
  g[5][17] = 'K';

  // Melon stepped hills (every climb strictly <= 2 tiles!)
  solidBox(g, 31, 6, 4, 1, '#');  // 8 -> 6 (2 tiles!)
  solidBox(g, 37, 4, 4, 1, '#');  // 6 -> 4 (2 tiles!)

  // Summit stairs leading up to Rainbow Slide
  for (let i = 0; i < 5; i++) {
    solidBox(g, 53 + i, GROUND - 1 - i, 1, 1 + i, '#');
  }
  solidBox(g, 58, 3, 11, 5, '#');

  // Descending slide hill
  solidBox(g, 69, 4, 6, 4, '#');
  solidBox(g, 75, 5, 6, 3, '#');
  solidBox(g, 81, 6, 6, 2, '#');
  solidBox(g, 87, 7, 7, 1, '#');

  // Late elevated platforms (reached via Vertical Moving Elevator at x=110 — ZERO unreachable ledges!)
  solidBox(g, 114, 4, 5, 1, '#'); // Reached smoothly from vertical elevator!
  solidBox(g, 129, 2, 4, 1, '#'); // High Shinkansen Sky Island (reached via Spring at x=117 OR Wing/Spring upgrade!)

  // Goal Pole stepping-stone staircase (x=148..153)
  for (let i = 0; i < 5; i++) {
    solidBox(g, 148 + i, GROUND - 1 - i, 1, 1 + i, '#');
  }
  solidBox(g, 153, 3, 2, 5, '#');

  const coins = [
    [8, 6], [9.5, 5.5],
    [25.5, 5],
    [32.5, 5], [38.5, 2.5],
    [46.5, 5],
    [72, 2.5], [77, 3.6], [84.6, 4.15], [87, 5.7], [92, 6.3],
    [122, 3], [124.5, 2.5],
    [155, 2.2],
  ];

  const chests = [
    {
      id: 'excavator',
      x: 20,
      y: 7,
      lockType: 'blocks',
      blockCoords: [
        { x: 13, y: 5 },
        { x: 15, y: 5 },
        { x: 17, y: 5 },
      ],
    },
    {
      id: 'dump',
      x: 96,
      y: 7,
      lockType: 'switches',
      switches: [
        { x: 74, y: 3.1 },
        { x: 82, y: 4.6 },
        { x: 90, y: 6.1 },
      ],
    },
    {
      id: 'shinkansen',
      x: 130.5,
      y: 1,
      lockType: 'sky_upgrade',
      hintSign: { x: 115.5, y: 3, icon: 'part_wing' },
    },
  ];

  const enemies = [
    { x: 16, y: 7, patrolMin: 12.5, patrolMax: 18.8, dropsCoin: true, kind: 'hop' },
    { x: 33, y: 7, patrolMin: 29, patrolMax: 39, dropsCoin: false, kind: 'fast' },
    { x: 79, y: 4, patrolMin: 76, patrolMax: 80, dropsCoin: false, kind: 'walk' },
    { x: 89, y: 6, patrolMin: 87.5, patrolMax: 92, dropsCoin: false, kind: 'walk' },
    { x: 102, y: 7, patrolMin: 100.5, patrolMax: 104, dropsCoin: true, kind: 'walk' },
    { x: 136, y: 7, patrolMin: 130, patrolMax: 140, dropsCoin: false, kind: 'fast' },
    { x: 143, y: 7, patrolMin: 140.5, patrolMax: 146.5, dropsCoin: true, kind: 'hop' },
  ];

  const movingPlatforms = [
    { x: 24.5, y: 6.8, w: 2.4, rangeX: 1.4, rangeY: 0, speed: 1.6, phase: 0 },
    { x: 109.6, y: 5.8, w: 2.8, rangeX: 0, rangeY: 1.8, speed: 1.45, phase: 0.3 }, // Vertical elevator!
    { x: 121.5, y: 6.8, w: 2.8, rangeX: 2.2, rangeY: 0, speed: 1.7, phase: 0.7 },
    { x: 123.0, y: 3.4, w: 2.5, rangeX: 2.2, rangeY: 0, speed: 1.6, phase: 0, wonderOnly: false }, // Sky stepping lift!
  ];

  const crumbleBlocks = [
    { x: 45, y: 7 },
    { x: 47, y: 7 },
    { x: 48, y: 7 },
  ];

  const springs = [
    { x: 42.2, y: 7 },
    { x: 98.5, y: 7 },
    { x: 117.5, y: 3 },
  ];

  const bells = [
    { x: 63, y: 2, kind: 'slide', triggerMinX: 60.5, triggerMaxX: 68.5 },
  ];

  const slides = [
    { x0: 68.5, y0: 3.0, x1: 94.5, y1: 8.0 },
  ];

  const bumpBlocks = [
    { x: 13, y: 5, coinsLeft: 1, linkedChestId: 'excavator' },
    { x: 15, y: 5, coinsLeft: 1, linkedChestId: 'excavator' },
    { x: 17, y: 5, coinsLeft: 1, linkedChestId: 'excavator' },
  ];

  return {
    id: 2,
    title: 'コース 2',
    subtitle: 'すべりざかのおか',
    deliveryItem: 'strawberry',
    deliveryWord: 'いちご',
    wonderTitle: 'レインボー・ターボワンダー！',
    wonderKind: 'turbo_slide',
    wonderFlower: { x: 60, y: 2.0 },
    wonderSeed: { x: 100.5, y: 4.5 },
    width: W,
    height: H,
    grid: g,
    spawn: { x: 2.5, y: 7 },
    checkpoint: { x: 105, y: 7 },
    pickup: { x: 38.5, y: 3, kind: 'strawberry' },
    goal: { poleX: 158.5, poleTopY: 2.2, houseX: 164.5, houseY: 7, signX: 146.5, signY: 7 },
    coins,
    chests,
    enemies,
    movingPlatforms,
    crumbleBlocks,
    springs,
    bells,
    pipes: [],
    bumpBlocks,
    slides,
    bushes: [4, 11, 29, 41, 51, 99, 132, 145],
  };
}
