// Safe ground checkpoints only. An entry never grants a grip, motion, a story
// flag or a changed object. Scripts then drive the unmodified production build.
import assert from 'node:assert/strict'
import { Adventure } from '../src/game/adventure.ts'
import { Basin } from '../src/world/landmarks.ts'
import { spawn } from '../src/game/motion.ts'
import { location } from '../src/game/route.ts'
import { isSnapshot } from '../src/game/storage.ts'
import { inventory, centre } from '../src/world/inventory.ts'

export const land = new Basin()
export const plan = inventory(land)
export const areas = [
  'tips',
  'drift',
  'heavy',
  'bough',
  'fir',
  'chain',
  'ford',
  'stone',
  'fence',
  'apple',
  'farm',
  'bench',
  'arch',
  'gravel',
  'fern',
  'dry',
  'step',
  'bend',
  'ash',
  'pile',
  'alder',
  'limb',
  'crown',
  'high',
  'bank',
  'ladder',
  'rubble',
  'shelf',
  'fruit',
  'chimney',
  'archroot',
  'field',
  'footing',
]
export const cases = new Map(
  [
    [
      'ladder',
      'Orchard farmhouse',
      'ladder/-30387/-113570',
      -28.35408,
      -115.83274,
      -2.35619,
      0.027,
      'release',
      false,
    ],
    ['rubble', 'Old culvert', 'rubble/-1715/-154780', -1.71528, -151.58043, 0, -0.18013, 'carry', true],
    [
      'shelf',
      'The nursery',
      'shelf/-18627/-126000/-18627/-120270',
      -20.22682,
      -119.61882,
      0.5236,
      -0.72807,
      'pullup',
      false,
    ],
    ['fruit', 'The nursery', 'orchard/-38627/-99200/0', -37.48122, -95.9334, 0, 0.373, 'pullup', true],
    [
      'chimney',
      'Orchard farmhouse',
      'chimney/-31347/-114270/-31347/-113810',
      -32.44682,
      -112.07494,
      0.5236,
      0.35685,
      'climb',
      false,
    ],
    [
      'archroot',
      'Old redwood hollow',
      'buttress/-1388/-529060/-1388/-529060',
      -1.38823,
      -525.86,
      0,
      0.35118,
      'climb',
      true,
    ],
    [
      'bank',
      'Alder shallows',
      'bank/-1133/-500730',
      -4.27289289391061,
      -500.7300000000008,
      Math.PI / 2,
      -0.225,
      'pullup',
      false,
    ],
    ['field', 'Rain meadow', 'field/5556/5281', 5.55562, 8.61131, 0, -0.36124, 'carry', true],
    ['footing', 'Rain meadow', 'field/-16288/-6340', -17.95302, -3.4561, 0.5236, -0.38669, 'pullup', false],
    ['tips', 'Rain meadow', 'fork/3170/-35720', 2.38994, -33.8257, 0, 0.27161, 'break', false],
    ['drift', 'Rain meadow', 'drift/2420/-32300', 2.2265, -36.74626, -2.61799, -0.50724, 'drag', true],
    ['heavy', 'Rain meadow', 'limb/-10628/22357', -10.61375, 25.87241, 0, -0.68401, 'heavy', false],
    ['light', 'Rain meadow', 'limb/-10188/22377', -10.17226, 25.91289, 0, -0.68575, 'carry', false],
    ['bough', 'Rain meadow', 'fork/6050/-5510', 8.12183, -1.1818, 0, 0.13439, 'pullup', false],
    ['fir', 'The windfall', 'stem/31280/-79493', 31.27962, -75.8429, 0, 0.17906, 'release', true],
    ['twigs', 'The windfall', 'fork/23760/-60250', 24.88255, -55.77694, 0, 0.08596, 'break', false],
    ['log', 'The windfall', 'limb/26530/-85310', 26.5527, -81.76956, 0, -0.43933, 'heavy', false],
    ['ford', 'Orchard ditch', 'step/10024/-112375', 10.02368, -109.04528, 0, -0.39908, 'pullup', false],
    ['stone', 'Orchard ditch', 'cobble/14306/-98837', 14.30623, -102.16656, 3.14159, -0.51281, 'drag', true],
    ['ditch', 'Orchard ditch', 'stem/12074/-137503', 12.07375, -133.85324, 0, 0.28256, 'climb', false],
    ['fence', 'The nursery', 'post/-33327/-109900', -33.3268, -106.9, 0, -0.25, 'collapse', false],
    ['rail', 'The nursery', 'rail/-11137/-128350/44', -12.76041, -130.015, 2.0944, -0.55569, 'break', false],
    [
      'apple',
      'The nursery',
      'apple/-13877/-99661/-13877/-99661',
      -13.87682,
      -96.33104,
      0,
      -0.144,
      'release',
      true,
    ],
    [
      'farm',
      'Orchard farmhouse',
      'siding/-31027/-119000/-22227/-119000',
      -25.14682,
      -120.36,
      3.141592653589793,
      0.49,
      'climb',
      false,
    ],
    [
      'bench',
      'Orchard farmhouse',
      'ledge/-24587/-113450/-22827/-113450',
      -26.80802,
      -113.45,
      1.5708,
      -0.21581,
      'pullup',
      false,
    ],
    [
      'arch',
      'Old culvert',
      'arch/-500/-162630/5600/-162630',
      2.55019,
      -166.8,
      3.141592653589793,
      0.31,
      'climb',
      false,
    ],
    ['gravel', 'Old culvert', 'cobble/3199/-154896', 3.19881, -151.56573, 0, -0.43816, 'drag', true],
    ['post', 'Old culvert', 'post/4315/-159110', 7.19905, -160.775, -2.0944, 0.13285, 'collapse', false],
    ['fern', 'Fern wood', 'stem/16752/-210072', 16.75239, -206.42209, 0, 0.11033, 'climb', false],
    ['dry', 'Fern wood', 'fork/33150/-252181', 35.47922, -253.02174, -1.5708, 0.23083, 'break', true],
    ['roll', 'Fern wood', 'limb/27543/-232699', 27.52315, -229.1602, 0, -0.56974, 'drag', false],
    ['step', 'Reed bend', 'step/-3183/-318375', -3.18349, -315.04528, 0, -0.50546, 'pullup', true],
    ['bend', 'Reed bend', 'limb/36378/-266452', 33.09582, -266.12954, 1.5708, -0.30283, 'carry', true],
    ['pebble', 'Reed bend', 'cobble/263/-306604', 0.26324, -303.27408, 0, -0.19905, 'carry', false],
    ['ash', 'Ash clearing', 'stem/-5257/-390428', -7.08215, -387.26657, 0.5236, 0.27277, 'release', false],
    ['snag', 'Ash clearing', 'fork/-1823/-405599', -3.9229, -403.26408, 0, 0.34219, 'break', false],
    ['pile', 'Ash clearing', 'limb/-2755/-369957', -2.75751, -366.44512, 0, -0.4753, 'heavy', true],
    ['alder', 'Alder shallows', 'stem/997/-485573', 0.99705, -481.92326, 0, 0.34198, 'climb', true],
    ['limb', 'Alder shallows', 'limb/3283/-476660', 3.30589, -473.05186, 0, -0.44484, 'carry', false],
    [
      'rounded',
      'Alder shallows',
      'cobble/-767/-467420',
      -3.65045,
      -465.75503,
      1.0472,
      -0.15601,
      'drag',
      false,
    ],
    ['crown', 'Old redwood hollow', 'stem/1572/-533820', -1.58923, -531.995, 1.0472, 0.52934, 'climb', false],
    ['high', 'Old redwood hollow', 'fork/8507/-591051', 6.97528, -589.55067, 0.5236, 0.61843, 'break', true],
    ['beam', 'Old redwood hollow', 'limb/-6276/-559627', -6.32599, -556.07097, 0, -0.43942, 'heavy', false],
    [
      'chain',
      'The windfall',
      'limb/13392/-45534',
      9.892155,
      -45.53431,
      1.5707963267948966,
      -0.168347,
      'chain',
      false,
    ],
  ].map(([key, region, id, x, z, yaw, pitch, action, first]) => [
    key,
    { key, region, id, x, z, yaw, pitch, action, first },
  ]),
)
export function checkpoint(scene) {
  const { id, region, x, z, yaw, pitch, first } = scene
  const g = new Adventure(land)
  g.start()
  g.actor = spawn({ x, z }, yaw)
  g.view = { yaw, pitch, first }
  const h = plan.byId.get(id) ?? g.branch.focus(g)?.anchor?.h
  assert(h, id)
  assert.equal(location(centre(h)), region, id + ' region')
  const state = g.snapshot()
  assert.deepEqual(state.point, { x, z }, id + ' must be on accessible ground')
  assert(isSnapshot(state, land))
  assert.equal(location(state.point), region)
  assert.equal(g.branch.focus(g)?.id, id, 'unassisted aim at ' + id)
  return { schema: 1, terrain: 2, revision: 1, state }
}

export const transfer = {
  key: 'recatch',
  region: 'Reed bend',
  id: 'stem/91249/-277446',
  crown: 'crown/91249/-277446',
  x: 92.3258104,
  z: -274.4278753,
  yaw: -0.4143959,
  pitch: 0.422954,
  turn: -1.6764749,
  up: 0.6587142,
  first: false,
}
