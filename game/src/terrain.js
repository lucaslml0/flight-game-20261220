// terrain.js — the waking coastline of Aurora Mail Run.
//
// The world is a function, not a file: given any (x, z) in metres (x east,
// z north) we can say how high the ground is and what colour it wears at
// dawn. Sea to the west, a river wandering up the middle, patchwork fields,
// two villages with their lights still on, and a ridge of mountains in the
// east catching the first sun. Everything is deterministic — the same seed
// of arithmetic every run — so the screenshots are honest renders.

export const RUNWAY = { x: 500, z: 15200, length: 1500, width: 96, heading: 0 };
export const TOWN = { x: 1450, z: 5450, radius: 780, name: 'Emberwick' };
export const VILLAGE = { x: -650, z: 10150, radius: 520, name: 'Saltmarsh' };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Deterministic 2D hash in [0, 1) — the dice this world was rolled with. */
export function hash2(ix, iz) {
  let n = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, for hills and forest patches. */
function noise2(x, z, scale) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
}

/** Where the shoreline sits at this latitude: a long lazy S-curve. */
export function coastX(z) {
  return -1750 + 720 * Math.sin(z * 0.00034) + 320 * Math.sin(z * 0.00107 + 1.7);
}

/** The river's centre line as it threads the fields. */
export function riverX(z) {
  return 950 + 680 * Math.sin(z * 0.00044 + 1.15) + 180 * Math.sin(z * 0.0016);
}

function nearRunway(x, z, pad) {
  return Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + pad &&
         Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + pad;
}

/** Ground height in metres. Sea floor is -3; the ridge tops out near 950. */
export function groundHeight(x, z) {
  const shore = x - coastX(z);
  if (shore < -60) return -3 - Math.min(40, -shore * 0.01);
  // Gentle farmland undulation, flattened near the villages and the strip.
  let h = 7 + 26 * noise2(x, z, 1500) + 9 * noise2(x, z, 420);
  const flatTown = smooth(TOWN.radius * 1.5, TOWN.radius * 0.5, Math.hypot(x - TOWN.x, z - TOWN.z));
  const flatVillage = smooth(VILLAGE.radius * 1.6, VILLAGE.radius * 0.5, Math.hypot(x - VILLAGE.x, z - VILLAGE.z));
  h = lerp(h, 6, Math.max(flatTown, flatVillage));
  if (nearRunway(x, z, 420)) h = lerp(h, 5, smooth(420, 60, Math.max(Math.abs(x - RUNWAY.x) - RUNWAY.width / 2, Math.abs(z - RUNWAY.z) - RUNWAY.length / 2)));
  // The eastern ridge: a wall of dawn-lit rock with a snow line.
  const ridge = smooth(3100, 5600, x);
  if (ridge > 0) {
    const peaks = 0.55 + 0.45 * Math.sin(z * 0.0009 + 2.2 * noise2(x, z, 900));
    h += ridge * ridge * 980 * peaks + ridge * 160 * noise2(x, z, 650);
  }
  // Foothills closing the valley far to the north.
  h += smooth(18500, 22500, z) * 420 * (0.5 + noise2(x, z, 1100));
  // Beach: ease down into the water at the shoreline.
  h = lerp(-2, h, smooth(-60, 190, shore));
  // River carves a shallow bed.
  const riverDist = Math.abs(x - riverX(z));
  if (riverDist < 150) h = lerp(1.5, h, smooth(52, 150, riverDist));
  return h;
}

const FIELD_PALETTE = [
  [116, 156, 74], [142, 172, 82], [96, 140, 66], [196, 172, 96],
  [214, 190, 110], [128, 164, 92], [164, 138, 88], [88, 128, 70],
];

function mixRgb(a, b, t) {
  return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
}

/**
 * Dawn colour of the ground at (x, z) as [r, g, b], before distance fog.
 * `sparkle` is a per-quad hash so the sea and the river glitter unevenly.
 */
export function groundColor(x, z, h, sparkle) {
  const shore = x - coastX(z);
  if (shore < 26) { // open water, warming toward the sun path
    const depth = clamp(-shore / 2600, 0, 1);
    let sea = mixRgb([74, 138, 168], [34, 84, 128], depth);
    if (sparkle > 0.86) sea = mixRgb(sea, [255, 196, 130], (sparkle - 0.86) * 3.2);
    return sea;
  }
  if (shore < 150) return mixRgb([232, 204, 152], [210, 182, 128], sparkle); // wet sand
  const riverDist = Math.abs(x - riverX(z));
  if (riverDist < 58) {
    let river = mixRgb([86, 150, 176], [58, 118, 156], sparkle);
    if (sparkle > 0.9) river = mixRgb(river, [255, 210, 150], 0.45);
    return river;
  }
  if (riverDist < 105) return [150, 168, 104]; // reed banks
  if (h > 730) return mixRgb([122, 112, 128], [246, 240, 244], smooth(730, 980, h)); // snow line
  if (h > 300) return mixRgb([88, 104, 84], [116, 104, 116], smooth(300, 730, h) * (0.55 + 0.45 * sparkle));
  if (h > 130) return mixRgb([84, 122, 72], [104, 116, 96], smooth(130, 300, h));
  // Villages: warm grey ground the houses sit on.
  const dTown = Math.hypot(x - TOWN.x, z - TOWN.z);
  const dVillage = Math.hypot(x - VILLAGE.x, z - VILLAGE.z);
  if (dTown < TOWN.radius || dVillage < VILLAGE.radius) {
    const cell = hash2(Math.floor(x / 130), Math.floor(z / 130));
    return cell > 0.72 ? [156, 142, 120] : mixRgb([138, 150, 102], [162, 148, 116], cell);
  }
  // Forest belts where the noise runs dark.
  const forest = noise2(x + 9000, z - 4000, 1150);
  if (forest > 0.62 && h < 260) return mixRgb([52, 96, 58], [70, 116, 66], sparkle);
  // Patchwork fields: one crop per 460 m cell, hedgerow-dark at the edges.
  const cx = Math.floor(x / 340), cz = Math.floor(z / 340);
  const crop = FIELD_PALETTE[Math.floor(hash2(cx, cz) * FIELD_PALETTE.length) % FIELD_PALETTE.length];
  const edgeX = Math.min(x - cx * 340, (cx + 1) * 340 - x);
  const edgeZ = Math.min(z - cz * 340, (cz + 1) * 340 - z);
  if (Math.min(edgeX, edgeZ) < 13) return mixRgb(crop, [58, 92, 52], 0.65);
  const rows = 0.94 + 0.09 * Math.sin((cx % 2 ? x : z) * 0.55);
  return [Math.round(crop[0] * rows), Math.round(crop[1] * rows), Math.round(crop[2] * rows)];
}

/**
 * Every standing thing worth drawing: trees, houses with lit windows,
 * a lighthouse, ridge turbines, fishing boats, shore rocks. Built once.
 */
export function buildScenery() {
  const items = [];
  // Forest and hedgerow trees, rejection-sampled against the height field.
  for (let i = 0; i < 2600 && items.length < 1150; i++) {
    const x = -1500 + hash2(i, 11) * 6200;
    const z = -4200 + hash2(i, 23) * 23500;
    const h = groundHeight(x, z);
    if (h < 4 || h > 330) continue;
    const forest = noise2(x + 9000, z - 4000, 1150);
    const nearTown = Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.radius + 160;
    if (forest < 0.58 && hash2(i, 37) > 0.16) continue;
    if (nearTown || nearRunway(x, z, 130)) continue;
    if (Math.abs(x - riverX(z)) < 85) continue;
    items.push({ kind: 'tree', x, z, y: h, s: 13 + hash2(i, 41) * 15, seed: hash2(i, 43) });
  }
  // Emberwick: streets of houses around a church spire.
  const addHouses = (centre, count, spread, seedBase) => {
    for (let i = 0; i < count; i++) {
      const a = hash2(seedBase + i, 7) * Math.PI * 2;
      const r = Math.sqrt(hash2(seedBase + i, 13)) * spread;
      const x = centre.x + Math.cos(a) * r;
      const z = centre.z + Math.sin(a) * r * 0.82;
      items.push({ kind: 'house', x, z, y: groundHeight(x, z), s: 17 + hash2(seedBase + i, 19) * 15, seed: hash2(seedBase + i, 29), rot: hash2(seedBase + i, 31) * Math.PI });
    }
  };
  addHouses(TOWN, 120, TOWN.radius * 0.92, 5000);
  addHouses(VILLAGE, 52, VILLAGE.radius * 0.9, 9000);
  items.push({ kind: 'church', x: TOWN.x + 60, z: TOWN.z + 40, y: groundHeight(TOWN.x + 60, TOWN.z + 40), s: 46, seed: 0.5 });
  // Lighthouse on the point below Saltmarsh, beam sweeping the bay.
  const lhZ = 9200, lhX = coastX(lhZ) + 120;
  items.push({ kind: 'lighthouse', x: lhX, z: lhZ, y: groundHeight(lhX, lhZ), s: 64, seed: 0.2 });
  // Wind turbines turning slowly on the foothills.
  for (let i = 0; i < 7; i++) {
    const x = 3350 + hash2(i, 61) * 500, z = 1500 + i * 2100 + hash2(i, 67) * 700;
    items.push({ kind: 'turbine', x, z, y: groundHeight(x, z), s: 88, seed: hash2(i, 71) });
  }
  // Fishing boats heading out with the tide.
  for (let i = 0; i < 9; i++) {
    const z = -1500 + i * 1750 + hash2(i, 73) * 800;
    const x = coastX(z) - 500 - hash2(i, 79) * 1300;
    items.push({ kind: 'boat', x, z, y: 0, s: 26 + hash2(i, 83) * 14, seed: hash2(i, 89) });
  }
  // Shore rocks and a red barn or two for the low passes.
  for (let i = 0; i < 60; i++) {
    const z = -3500 + hash2(i, 97) * 21000;
    const x = coastX(z) + 40 + hash2(i, 101) * 90;
    items.push({ kind: 'rock', x, z, y: groundHeight(x, z), s: 6 + hash2(i, 103) * 12, seed: hash2(i, 107) });
  }
  for (let i = 0; i < 10; i++) {
    const x = -200 + hash2(i, 109) * 2600, z = 600 + i * 1450;
    if (nearRunway(x, z, 200)) continue;
    items.push({ kind: 'barn', x, z, y: groundHeight(x, z), s: 30, seed: hash2(i, 113), rot: hash2(i, 127) * Math.PI });
  }
  return items;
}
