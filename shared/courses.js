// Course + hole definitions. Pure data, shared by server (pars, names) and client (terrain, visuals).
// Units are meters. Each hole's tee is the first point of `path`, the green center is the last.
//
// Hole fields:
//   par, name, path [[x,z],...], fw (fairway width), green [rx, rz], pin [dx,dz] (offset from green center)
//   teeH / greenH (elevation), bunkers [[x,z,rx,rz,rotDeg]], water [[x,z,rx,rz,rotDeg]], hills [[x,z,radius,height]]
//   trees [[x,z,scale]] (hand placed, in play), tilt [sx, sz] green slope
// Mini golf holes: width (lane width), circles [[x,z,r]] extra playable area, ramps [[x,z,r,h]],
//   obstacles: bumper / spinner / mover / windmill / portal

export const COURSES = [
  {
    id: 'tropical',
    name: 'Coral Cove',
    subtitle: 'Tropical Island',
    desc: 'Turquoise lagoons, white beaches and swaying palms. Mind the ocean breeze.',
    kind: 'golf',
    seed: 1101,
    style: 'island',
    waterLevel: 0,
    unlockLevel: 1,
    ambient: 'ocean',
    sky: { top: '#2b86e3', horizon: '#c9ecff', sunDir: [0.45, 0.62, -0.35], sun: '#fff4d6', sunI: 3.0, hemiSky: '#cfefff', hemiGround: '#6f8f4f', hemiI: 1.1, fog: '#bfe3f2', fogD: 0.0011, stars: false },
    water: { shallow: '#3fd6d0', deep: '#0b6fa8' },
    colors: { fairway: '#63c94a', fairway2: '#58bb40', rough: '#3f9a30', deep: '#e9dcae', green: '#7ee05a', green2: '#76d653', tee: '#6dd24f', sand: '#f2e4b8', beach: '#f4e7c0', rock: '#8a8274', snow: '#ffffff' },
    trees: ['palm', 'palm', 'bush'],
    treeDensity: 0.7,
    decor: ['rock', 'flowerRed', 'bush'],
    holes: [
      { name: 'Welcome Lagoon', par: 4, path: [[0, 0], [0, 150], [22, 290]], fw: 34, green: [15, 13], pin: [3, 2], teeH: 5, greenH: 3,
        bunkers: [[40, 280, 7, 5, 20], [6, 305, 6, 4, -30], [-18, 205, 8, 5, 10]], water: [[-34, 120, 16, 34, 10]], hills: [[50, 120, 40, 5]] },
      { name: 'Palm Corridor', par: 3, path: [[0, 0], [8, 150]], fw: 0, green: [14, 12], pin: [-3, 2], teeH: 9, greenH: 3,
        water: [[3, 82, 30, 24, 0]], bunkers: [[24, 145, 6, 5, 30], [-12, 160, 7, 4, -20]] },
      { name: 'Reef Dogleg', par: 5, path: [[0, 0], [0, 210], [-70, 340], [-95, 465]], fw: 32, green: [16, 13], pin: [4, -3], teeH: 6, greenH: 4,
        water: [[-58, 250, 24, 30, 30]], bunkers: [[22, 225, 9, 6, 0], [-110, 450, 7, 5, 0], [-78, 480, 6, 4, 0]], trees: [[-30, 300, 1.2], [-40, 312, 1.1]] },
      { name: 'Volcano View', par: 4, path: [[0, 0], [-25, 170], [0, 325]], fw: 30, green: [14, 14], pin: [-2, 4], teeH: 3, greenH: 8,
        hills: [[42, 170, 55, 14], [-70, 260, 40, 9]], bunkers: [[-3, 190, 10, 5, 70], [16, 320, 5, 6, 0], [-16, 330, 5, 6, 0]] },
      { name: 'Beach Break', par: 3, path: [[0, 0], [-28, 138]], fw: 0, green: [13, 11], pin: [2, 1], teeH: 7, greenH: 2,
        bunkers: [[-10, 100, 18, 9, 20], [-45, 135, 8, 10, 0], [-14, 152, 6, 4, 0]], water: [[30, 110, 20, 40, 0]] },
      { name: 'Coconut Grove', par: 4, path: [[0, 0], [-12, 175], [8, 335]], fw: 32, green: [15, 13], pin: [2, 2], teeH: 5, greenH: 4,
        bunkers: [[-34, 190, 8, 6, 0], [24, 325, 6, 5, 0]], trees: [[18, 150, 1.2], [26, 162, 1.1]], hills: [[-60, 260, 40, 6]] },
      { name: 'Shipwreck', par: 3, path: [[0, 0], [10, 155]], fw: 0, green: [14, 12], pin: [-2, 2], teeH: 8, greenH: 3,
        water: [[4, 88, 28, 20, 10]], bunkers: [[-12, 160, 6, 5, 0], [26, 150, 5, 5, 0]] },
      { name: 'Treasure Hunt', par: 5, path: [[0, 0], [20, 210], [-20, 360], [0, 480]], fw: 32, green: [16, 13], pin: [3, -2], teeH: 6, greenH: 4,
        bunkers: [[44, 220, 9, 6, 0], [-44, 360, 8, 6, 0], [18, 490, 6, 5, 0]], water: [[-50, 270, 18, 30, 20]] },
      { name: 'Sunset Finish', par: 4, path: [[0, 0], [15, 185], [0, 355]], fw: 32, green: [15, 12], pin: [0, 3], teeH: 6, greenH: 3,
        water: [[6, 318, 24, 9, 0]], bunkers: [[38, 200, 9, 6, 0], [-18, 365, 6, 5, 0]] },
    ],
  },
  {
    id: 'mountain',
    name: 'Alpine Peaks',
    subtitle: 'Mountain Resort',
    desc: 'Dramatic drops, pine forests and snowy summits. Elevation is everything.',
    kind: 'golf',
    seed: 2203,
    style: 'mountain',
    waterLevel: 0,
    unlockLevel: 1,
    ambient: 'wind',
    sky: { top: '#3c78c9', horizon: '#dbe8f2', sunDir: [-0.4, 0.55, -0.5], sun: '#fff8ea', sunI: 2.8, hemiSky: '#d9e8ff', hemiGround: '#53613d', hemiI: 1.0, fog: '#cfdbe6', fogD: 0.0009, stars: false },
    water: { shallow: '#6ab7c9', deep: '#1d5a7a' },
    colors: { fairway: '#5aae3c', fairway2: '#509f35', rough: '#3d7f2a', deep: '#4f6b33', green: '#6fcb4c', green2: '#67c046', tee: '#62b844', sand: '#e6d8b0', beach: '#a69b85', rock: '#7d7a76', snow: '#f4f7fb' },
    trees: ['pine', 'pine', 'pine', 'bush'],
    treeDensity: 1.25,
    decor: ['rock', 'rock', 'flowerPurple'],
    holes: [
      { name: 'Glacier Drop', par: 4, path: [[0, 0], [10, 170], [-12, 320]], fw: 30, green: [15, 13], pin: [3, 2], teeH: 38, greenH: 6,
        bunkers: [[22, 300, 7, 5, 0], [-30, 315, 6, 6, 0]], water: [[-30, 210, 14, 24, 0]] },
      { name: 'Pine Valley', par: 4, path: [[0, 0], [0, 195], [80, 300]], fw: 30, green: [14, 13], pin: [-3, 2], teeH: 10, greenH: 14,
        bunkers: [[-20, 215, 10, 6, 0], [92, 285, 6, 5, 0]], trees: [[30, 175, 1.3], [40, 190, 1.2], [26, 200, 1.1]] },
      { name: 'Summit Shot', par: 3, path: [[0, 0], [0, 165]], fw: 0, green: [14, 12], pin: [2, 3], teeH: 2, greenH: 20,
        water: [[0, 72, 45, 6, 5]], bunkers: [[-16, 160, 6, 5, 0], [15, 152, 5, 5, 0]] },
      { name: 'Avalanche', par: 5, path: [[0, 0], [-20, 200], [30, 360], [18, 490]], fw: 30, green: [15, 14], pin: [0, 4], teeH: 30, greenH: 10,
        water: [[10, 300, 60, 6, 30]], bunkers: [[-40, 230, 9, 6, 0], [35, 470, 7, 5, 0], [0, 505, 6, 4, 0]], hills: [[-60, 350, 50, 12]] },
      { name: "Eagle's Nest", par: 3, path: [[0, 0], [20, 182]], fw: 0, green: [15, 13], pin: [-3, -2], teeH: 36, greenH: 4,
        bunkers: [[38, 170, 6, 8, 0], [4, 196, 7, 4, 0]], water: [[-20, 110, 20, 22, 0]] },
      { name: 'Cable Car', par: 4, path: [[0, 0], [15, 170], [0, 330]], fw: 30, green: [15, 13], pin: [-2, 2], teeH: 22, greenH: 8,
        bunkers: [[38, 185, 9, 6, 0], [-20, 320, 6, 6, 0]], trees: [[-24, 150, 1.3], [-32, 165, 1.2]] },
      { name: 'Frozen Lake', par: 3, path: [[0, 0], [-8, 160]], fw: 0, green: [14, 12], pin: [2, 1], teeH: 14, greenH: 4,
        water: [[-4, 95, 30, 24, 0]], bunkers: [[10, 168, 6, 4, 0], [-22, 156, 5, 5, 0]] },
      { name: 'Ski Jump', par: 5, path: [[0, 0], [0, 220], [-50, 360], [-40, 485]], fw: 30, green: [15, 14], pin: [0, 3], teeH: 40, greenH: 6,
        bunkers: [[-24, 240, 9, 6, 0], [-70, 370, 8, 6, 0], [-22, 475, 6, 5, 0]], hills: [[40, 300, 45, 12]] },
      { name: 'Base Camp', par: 4, path: [[0, 0], [0, 180], [-10, 345]], fw: 32, green: [16, 13], pin: [2, 0], teeH: 12, greenH: 9,
        water: [[0, 255, 70, 7, -8]], bunkers: [[24, 160, 8, 6, 0], [-28, 340, 6, 6, 0], [8, 362, 6, 4, 0]] },
    ],
  },
  {
    id: 'desert',
    name: 'Mirage Mesa',
    subtitle: 'Desert Canyon',
    desc: 'Red rock mesas, cacti and an island-green oasis. Miss the fairway and you are in the dunes.',
    kind: 'golf',
    seed: 3307,
    style: 'desert',
    waterLevel: 0,
    unlockLevel: 2,
    ambient: 'desert',
    sky: { top: '#2f7fd6', horizon: '#f6dcb8', sunDir: [0.3, 0.7, 0.4], sun: '#fff0d0', sunI: 3.2, hemiSky: '#ffe9c9', hemiGround: '#a26b3d', hemiI: 1.0, fog: '#f0d5b0', fogD: 0.0010, stars: false },
    water: { shallow: '#43c4c0', deep: '#11708f' },
    colors: { fairway: '#7cbf45', fairway2: '#71b03d', rough: '#a9a050', deep: '#ddb27a', green: '#86d457', green2: '#7dca51', tee: '#7bc04a', sand: '#f0d8a4', beach: '#e0b98a', rock: '#b0623b', snow: '#ffffff' },
    trees: ['cactus', 'cactus', 'shrub'],
    treeDensity: 0.55,
    decor: ['rock', 'rock', 'skull', 'shrub'],
    holes: [
      { name: 'Dune Drive', par: 4, path: [[0, 0], [10, 170], [-5, 330]], fw: 30, green: [15, 13], pin: [0, 3], teeH: 8, greenH: 5,
        bunkers: [[-20, 180, 10, 7, 0], [28, 210, 8, 6, 0], [16, 330, 6, 5, 0]] },
      { name: 'The Oasis', par: 3, path: [[0, 0], [0, 150]], fw: 0, green: [13, 12], pin: [2, -1], teeH: 6, greenH: 4,
        water: [[0, 148, 30, 28, 0]], trees: [[-22, 178, 1.0]] },
      { name: 'Canyon Run', par: 5, path: [[0, 0], [0, 230], [40, 370], [40, 480]], fw: 28, green: [15, 13], pin: [-3, 3], teeH: 4, greenH: 10,
        bunkers: [[-16, 260, 8, 9, 0], [60, 360, 8, 6, 0], [24, 495, 6, 5, 0]], hills: [[-60, 120, 45, 14], [80, 250, 45, 16]], water: [[25, 300, 12, 18, 30]] },
      { name: 'Cactus Alley', par: 4, path: [[0, 0], [-10, 180], [10, 315]], fw: 26, green: [14, 12], pin: [2, 1], teeH: 5, greenH: 6,
        trees: [[-4, 140, 1.2], [12, 225, 1.0], [-20, 240, 1.1]], bunkers: [[28, 300, 7, 7, 0]] },
      { name: 'Sidewinder', par: 4, path: [[0, 0], [30, 120], [-20, 240], [10, 345]], fw: 28, green: [14, 13], pin: [-2, 2], teeH: 9, greenH: 4,
        bunkers: [[48, 140, 9, 7, 0], [-40, 230, 9, 6, 0], [-6, 352, 5, 5, 0]], water: [[-12, 300, 10, 12, 0]] },
      { name: 'Tumbleweed', par: 4, path: [[0, 0], [-15, 175], [5, 330]], fw: 28, green: [15, 13], pin: [2, 2], teeH: 6, greenH: 5,
        bunkers: [[12, 190, 10, 8, 0], [-30, 210, 8, 6, 0], [22, 330, 6, 5, 0]], trees: [[-30, 280, 1.1]] },
      { name: 'Rattlesnake', par: 3, path: [[0, 0], [12, 150]], fw: 0, green: [14, 12], pin: [-2, -1], teeH: 9, greenH: 4,
        bunkers: [[6, 110, 16, 8, 10], [28, 158, 6, 5, 0], [-6, 166, 6, 4, 0]] },
      { name: 'Gold Rush', par: 5, path: [[0, 0], [10, 220], [60, 350], [55, 475]], fw: 28, green: [15, 13], pin: [3, 2], teeH: 5, greenH: 7,
        bunkers: [[-14, 240, 9, 8, 0], [84, 340, 8, 6, 0], [36, 470, 6, 6, 0]], hills: [[-50, 330, 45, 14]] },
      { name: 'Mirage', par: 4, path: [[0, 0], [0, 200], [20, 360]], fw: 30, green: [15, 13], pin: [3, 2], teeH: 7, greenH: 4,
        water: [[-30, 250, 18, 70, 10]], bunkers: [[30, 165, 9, 7, 0], [40, 350, 6, 6, 0]] },
    ],
  },
  {
    id: 'country',
    name: 'Meadowbrook',
    subtitle: 'English Countryside',
    desc: 'Classic parkland golf among old oaks, babbling brooks and rolling green hills.',
    kind: 'golf',
    seed: 4409,
    style: 'country',
    waterLevel: 0,
    unlockLevel: 1,
    ambient: 'birds',
    sky: { top: '#4a8fe0', horizon: '#dceefa', sunDir: [0.5, 0.6, 0.3], sun: '#fff6e0', sunI: 2.9, hemiSky: '#dff0ff', hemiGround: '#4b6b30', hemiI: 1.1, fog: '#d4e6ee', fogD: 0.0012, stars: false },
    water: { shallow: '#5fa9b3', deep: '#1f5a6b' },
    colors: { fairway: '#5fba3e', fairway2: '#54aa36', rough: '#3e8a2b', deep: '#3b7428', green: '#73d050', green2: '#6bc44a', tee: '#62b843', sand: '#eedfb3', beach: '#9a8f6e', rock: '#8c8a83', snow: '#ffffff' },
    trees: ['oak', 'oak', 'birch', 'bush'],
    treeDensity: 1.1,
    decor: ['flowerYellow', 'flowerRed', 'bush', 'rock', 'fence'],
    holes: [
      { name: 'First Tee', par: 4, path: [[0, 0], [5, 170], [0, 330]], fw: 32, green: [15, 13], pin: [-2, 2], teeH: 4, greenH: 6,
        bunkers: [[-24, 190, 9, 6, 0], [24, 318, 6, 5, 0], [-18, 336, 6, 5, 0]] },
      { name: 'Millpond', par: 3, path: [[0, 0], [-10, 160]], fw: 0, green: [14, 12], pin: [3, 1], teeH: 6, greenH: 4,
        water: [[-4, 112, 26, 22, 0]], bunkers: [[10, 172, 6, 4, 0]] },
      { name: 'Hedgerow', par: 5, path: [[0, 0], [0, 220], [-60, 350], [-60, 480]], fw: 30, green: [15, 13], pin: [2, 3], teeH: 5, greenH: 8,
        bunkers: [[24, 235, 9, 7, 0], [-84, 360, 8, 6, 0], [-44, 470, 6, 5, 0]], trees: [[-22, 280, 1.4], [-30, 268, 1.3]] },
      { name: 'Old Oak', par: 4, path: [[0, 0], [0, 165], [-15, 325]], fw: 32, green: [15, 14], pin: [0, 2], teeH: 4, greenH: 5,
        trees: [[-6, 240, 1.8]], bunkers: [[-34, 310, 7, 6, 0], [12, 336, 6, 5, 0]] },
      { name: 'Brookside', par: 4, path: [[0, 0], [20, 180], [10, 340]], fw: 30, green: [14, 13], pin: [3, -2], teeH: 7, greenH: 4,
        water: [[15, 240, 70, 6, -10]], bunkers: [[36, 160, 8, 7, 0], [-8, 330, 6, 6, 0]] },
      { name: 'Windmill Lane', par: 4, path: [[0, 0], [10, 170], [-5, 335]], fw: 32, green: [15, 13], pin: [2, 2], teeH: 5, greenH: 6,
        bunkers: [[-20, 185, 9, 6, 0], [16, 345, 6, 5, 0]], trees: [[30, 220, 1.3]] },
      { name: 'Duck Pond', par: 3, path: [[0, 0], [5, 150]], fw: 0, green: [14, 12], pin: [-2, 2], teeH: 5, greenH: 4,
        water: [[-20, 130, 14, 18, 0]], bunkers: [[16, 160, 6, 5, 0], [-4, 168, 6, 4, 0]] },
      { name: 'Long Meadow', par: 5, path: [[0, 0], [-10, 220], [30, 360], [25, 490]], fw: 32, green: [16, 13], pin: [0, 3], teeH: 4, greenH: 6,
        bunkers: [[-34, 235, 9, 7, 0], [50, 350, 8, 6, 0], [8, 500, 6, 5, 0]], water: [[45, 270, 70, 6, -20]] },
      { name: 'Clubhouse', par: 4, path: [[0, 0], [-15, 175], [0, 350]], fw: 32, green: [16, 13], pin: [-3, 2], teeH: 5, greenH: 7,
        bunkers: [[10, 190, 8, 7, 0], [20, 340, 6, 7, 0], [-20, 345, 6, 7, 0]], water: [[-48, 230, 16, 30, 0]] },
    ],
  },
  {
    id: 'night',
    name: 'Moonlight Links',
    subtitle: 'Night Course',
    desc: 'Floodlit fairways under a starry sky. Fireflies, glowing flags and neon ball trails.',
    kind: 'golf',
    seed: 5501,
    style: 'night',
    waterLevel: 0,
    unlockLevel: 3,
    ambient: 'night',
    sky: { top: '#050a1f', horizon: '#1b2a52', sunDir: [-0.35, 0.6, -0.55], sun: '#a9c2ff', sunI: 1.4, hemiSky: '#4a62a8', hemiGround: '#121a24', hemiI: 0.6, fog: '#101a33', fogD: 0.0016, stars: true },
    water: { shallow: '#1b4f7a', deep: '#06182e' },
    colors: { fairway: '#3f9a3a', fairway2: '#378c33', rough: '#2b6e2a', deep: '#22561f', green: '#52b84a', green2: '#4bad44', tee: '#44a23e', sand: '#cfc29e', beach: '#6e6a5b', rock: '#6d6f78', snow: '#ffffff' },
    trees: ['pine', 'oak', 'lamp'],
    treeDensity: 0.9,
    decor: ['rock', 'bush', 'firefly'],
    holes: [
      { name: 'First Light', par: 4, path: [[0, 0], [0, 165], [15, 320]], fw: 32, green: [15, 13], pin: [0, 2], teeH: 5, greenH: 6,
        bunkers: [[26, 180, 8, 6, 0], [0, 335, 7, 4, 0]] },
      { name: 'Starlit Pond', par: 3, path: [[0, 0], [12, 145]], fw: 0, green: [14, 12], pin: [-2, 1], teeH: 6, greenH: 4,
        water: [[6, 80, 22, 28, 0]], bunkers: [[28, 150, 5, 6, 0]] },
      { name: 'Comet Tail', par: 5, path: [[0, 0], [10, 200], [-30, 350], [-25, 470]], fw: 30, green: [15, 14], pin: [2, 2], teeH: 7, greenH: 5,
        bunkers: [[-15, 220, 9, 7, 0], [-48, 455, 6, 6, 0], [-5, 480, 6, 5, 0]], water: [[30, 330, 16, 30, 0]] },
      { name: 'Owl Hollow', par: 4, path: [[0, 0], [-20, 160], [-60, 300]], fw: 30, green: [14, 13], pin: [3, 0], teeH: 10, greenH: 3,
        trees: [[-40, 190, 1.4], [-48, 205, 1.2]], bunkers: [[-80, 290, 6, 6, 0], [-46, 310, 6, 5, 0]] },
      { name: 'Midnight Ridge', par: 3, path: [[0, 0], [0, 175]], fw: 0, green: [15, 13], pin: [3, 3], teeH: 3, greenH: 12,
        bunkers: [[-16, 165, 6, 6, 0], [16, 182, 6, 5, 0], [0, 150, 10, 4, 0]] },
      { name: 'Lantern Walk', par: 4, path: [[0, 0], [-10, 170], [5, 330]], fw: 30, green: [15, 13], pin: [2, -2], teeH: 6, greenH: 5,
        bunkers: [[18, 180, 8, 6, 0], [-16, 335, 6, 5, 0]], trees: [[-34, 220, 1.3], [-40, 234, 1.2]] },
      { name: 'Firefly Bay', par: 3, path: [[0, 0], [-10, 150]], fw: 0, green: [14, 12], pin: [2, 1], teeH: 7, greenH: 3,
        water: [[-4, 85, 26, 24, 0]], bunkers: [[10, 158, 6, 5, 0]] },
      { name: 'Milky Way', par: 5, path: [[0, 0], [15, 210], [-25, 360], [-20, 480]], fw: 30, green: [15, 14], pin: [-2, 3], teeH: 5, greenH: 6,
        bunkers: [[36, 225, 9, 6, 0], [-44, 370, 8, 6, 0], [-4, 488, 6, 5, 0]], water: [[-45, 260, 16, 26, 10]] },
      { name: 'Moon River', par: 4, path: [[0, 0], [0, 190], [20, 350]], fw: 32, green: [15, 13], pin: [-3, 2], teeH: 6, greenH: 4,
        water: [[10, 255, 70, 7, 6]], bunkers: [[30, 175, 8, 6, 0], [36, 345, 6, 6, 0]] },
    ],
  },
  {
    id: 'mini',
    name: 'Crazy Putt Park',
    subtitle: 'Mini Golf',
    desc: 'Windmills, spinners, bumpers and portals. Putter only, chaos guaranteed.',
    kind: 'mini',
    seed: 6607,
    style: 'mini',
    waterLevel: -5,
    unlockLevel: 1,
    ambient: 'park',
    sky: { top: '#3f8be6', horizon: '#ffe3f2', sunDir: [0.4, 0.75, 0.35], sun: '#fff6e8', sunI: 2.8, hemiSky: '#f5f0ff', hemiGround: '#5a7a3a', hemiI: 1.2, fog: '#e7e4f6', fogD: 0.004, stars: false },
    water: { shallow: '#4fc3f7', deep: '#1565c0' },
    colors: { carpet: '#2fb85a', carpet2: '#29a852', wall: '#ffffff', ground: '#6abf4b', rock: '#888888', fairway: '#2fb85a', rough: '#6abf4b', green: '#34c862', sand: '#f2e2b0', tee: '#2fb85a', deep: '#6abf4b', beach: '#ccc', snow: '#fff', fairway2: '#29a852', green2: '#30bb5c' },
    wallColors: ['#ff4f81', '#ffb020', '#3fa9ff', '#a35bff', '#20c997'],
    trees: ['bush'],
    treeDensity: 0,
    decor: ['flowerRed', 'flowerYellow', 'bush'],
    holes: [
      { name: 'Warm Up', par: 2, path: [[0, 0], [0, 14]], width: 3.2, pin: [0, 0],
        obstacles: [{ type: 'bumper', x: -0.6, z: 7, r: 0.35 }, { type: 'bumper', x: 0.8, z: 9.5, r: 0.35 }] },
      { name: 'Dogleg Dash', par: 2, path: [[0, 0], [0, 10], [8, 13]], width: 3.0, pin: [0, 0],
        circles: [[0, 10, 2.2]], obstacles: [{ type: 'bumper', x: 1.6, z: 10.2, r: 0.4 }] },
      { name: 'The Windmill', par: 3, path: [[0, 0], [0, 18]], width: 3.4, pin: [0, 0],
        obstacles: [{ type: 'windmill', x: 0, z: 9, speed: 1.4 }] },
      { name: 'Spin Cycle', par: 3, path: [[0, 0], [0, 16]], width: 3.0, circles: [[0, 8, 3.4]], pin: [0, 0],
        obstacles: [{ type: 'spinner', x: 0, z: 8, len: 3.0, speed: 1.6 }] },
      { name: 'Volcano', par: 2, path: [[0, 0], [0, 12]], width: 3.6, circles: [[0, 12, 3.0]], pin: [0, 0], greenR: 3.0,
        ramps: [[0, 6, 1.6, 0.45]], obstacles: [{ type: 'bumper', x: -1.4, z: 9.5, r: 0.3 }, { type: 'bumper', x: 1.4, z: 9.5, r: 0.3 }] },
      { name: 'Rush Hour', par: 3, path: [[0, 0], [0, 20]], width: 3.4, pin: [0, 0],
        obstacles: [{ type: 'mover', x: 0, z: 6, w: 1.2, d: 0.5, axis: [1, 0], amp: 1.1, speed: 1.6 }, { type: 'mover', x: 0, z: 10.5, w: 1.2, d: 0.5, axis: [1, 0], amp: 1.1, speed: -2.1, phase: 1 }, { type: 'mover', x: 0, z: 15, w: 1.2, d: 0.5, axis: [1, 0], amp: 1.1, speed: 2.5 }] },
      { name: 'Wormhole', par: 2, path: [[0, 0], [0, 9]], width: 3.2, circles: [[9, 14, 2.6]], pin: [0, 0], greenAt: [9, 14],
        obstacles: [{ type: 'portal', a: [0, 8.2], b: [9, 11.8], dir: [0, 1], r: 0.6 }] },
      { name: 'Zig Zag', par: 3, path: [[0, 0], [0, 7], [5, 11], [0, 15], [0, 20]], width: 2.8, pin: [0, 0],
        circles: [[0, 7, 1.6], [5, 11, 1.6], [0, 15, 1.6]], ramps: [[2.5, 9, 1.4, 0.25]] },
      { name: 'Pinball Wizard', par: 3, path: [[0, 0], [0, 18]], width: 5.0, circles: [[0, 18, 2.8]], pin: [0, 0], greenR: 2.8,
        obstacles: [{ type: 'bumper', x: -1.2, z: 6, r: 0.4 }, { type: 'bumper', x: 1.2, z: 6, r: 0.4 }, { type: 'bumper', x: 0, z: 9, r: 0.45 }, { type: 'bumper', x: -1.6, z: 12, r: 0.35 }, { type: 'bumper', x: 1.6, z: 12, r: 0.35 }, { type: 'spinner', x: 0, z: 14.5, len: 2.2, speed: -2.2 }] },
    ],
  },
];

export const COURSE_MAP = Object.fromEntries(COURSES.map((c) => [c.id, c]));
export const GOLF_COURSE_IDS = COURSES.filter((c) => c.kind === 'golf').map((c) => c.id);

export function getHole(courseId, holeIndex) {
  const c = COURSE_MAP[courseId];
  return c ? c.holes[holeIndex] : null;
}

/** Build the list of holes to play for a given set of match settings. */
export function buildSchedule(settings) {
  const holesOpt = settings.holes || 'front';
  if (settings.mode === 'tournament') {
    const per = holesOpt === 'short' ? 1 : holesOpt === 'full' ? 3 : 2;
    const out = [];
    for (const id of GOLF_COURSE_IDS) {
      for (let i = 0; i < per; i++) out.push({ courseId: id, hole: i });
    }
    return out;
  }
  const course = COURSE_MAP[settings.courseId] || COURSES[0];
  let count = course.holes.length;
  if (holesOpt === 'short') count = Math.min(3, count);
  else if (holesOpt === 'front') count = Math.min(course.kind === 'mini' ? 9 : 6, count); // (full = all 9)
  if (settings.mode === 'practice' && typeof settings.startHole === 'number') {
    const s = Math.max(0, Math.min(course.holes.length - 1, settings.startHole));
    return course.holes.slice(s, s + (holesOpt === 'short' ? 1 : course.holes.length)).map((_, i) => ({ courseId: course.id, hole: s + i }));
  }
  return Array.from({ length: count }, (_, i) => ({ courseId: course.id, hole: i }));
}

export function maxStrokesFor(par, mode) {
  if (mode === 'practice') return 20;
  return par + 5;
}
