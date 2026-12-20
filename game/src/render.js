// render.js — painting dawn with a home-grown projector.
//
// A pinhole camera rides behind the mail plane. The ground is a grid laid
// out in camera space (fine nearby, coarse at the horizon), sampled against
// the terrain function and painted far-to-near with distance fog. Scenery,
// rings, the runway and the clouds are all true 3D points run through the
// same projector, so banking the plane tilts the whole world honestly.

import { groundHeight, groundColor, hash2, RUNWAY, coastX } from './terrain.js';
import { RINGS, DROPS } from './missions.js';
import { drawAircraft } from './aircraft.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const SUN_AZIMUTH = 1.18; // east-north-east: sunrise over the ridge shoulder
const HORIZON = [236, 182, 160];

export function makeCamera(state, width, height) {
  const plane = state.plane;
  const yaw = plane.heading + plane.slip * 0.6;
  const pitch = plane.pitch * 0.52 - 0.045;
  const roll = plane.roll * 0.38;
  const fwdH = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const back = state.cameraMode === 'far' ? 74 : 40;
  const cam = {
    x: plane.x - fwdH.x * back,
    y: plane.y + (state.cameraMode === 'far' ? 24 : 13.5),
    z: plane.z - fwdH.z * back,
    yaw, pitch, roll,
    focal: width * 0.78,
    cx: width / 2,
    cy: height * 0.455,
    width, height,
  };
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  cam.F = { x: Math.sin(yaw) * cp, y: sp, z: Math.cos(yaw) * cp };
  let R = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  // U = F x R, then roll the R/U pair around F.
  let U = {
    x: cam.F.y * R.z - cam.F.z * R.y,
    y: cam.F.z * R.x - cam.F.x * R.z,
    z: cam.F.x * R.y - cam.F.y * R.x,
  };
  const cr = Math.cos(roll), sr = Math.sin(roll);
  cam.R = { x: R.x * cr + U.x * sr, y: R.y * cr + U.y * sr, z: R.z * cr + U.z * sr };
  cam.U = { x: U.x * cr - R.x * sr, y: U.y * cr - R.y * sr, z: U.z * cr - R.z * sr };
  cam.fwdH = fwdH;
  cam.rightH = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  return cam;
}

/** Project a world point. Returns {x, y, depth, scale} or null if behind. */
export function project(cam, x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const cz = dx * cam.F.x + dy * cam.F.y + dz * cam.F.z;
  if (cz < 3) return null;
  const cx = dx * cam.R.x + dy * cam.R.y + dz * cam.R.z;
  const cy = dx * cam.U.x + dy * cam.U.y + dz * cam.U.z;
  return {
    x: cam.cx + (cx / cz) * cam.focal,
    y: cam.cy - (cy / cz) * cam.focal,
    depth: cz,
    scale: cam.focal / cz,
  };
}

function fogged(rgb, depth) {
  const t = clamp(1 - Math.exp(-depth / 9800), 0, 0.76);
  return `rgb(${Math.round(lerp(rgb[0], HORIZON[0], t))},${Math.round(lerp(rgb[1], HORIZON[1], t))},${Math.round(lerp(rgb[2], HORIZON[2], t))})`;
}

// ---------------------------------------------------------------------------
// Sky, sun, clouds, birds
// ---------------------------------------------------------------------------

function drawSky(ctx, cam, now) {
  const { width, height } = cam;
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.72);
  sky.addColorStop(0, '#2c3a6e');
  sky.addColorStop(0.34, '#5d6fae');
  sky.addColorStop(0.58, '#c98aa0');
  sky.addColorStop(0.8, '#f6b183');
  sky.addColorStop(1, '#ffd9a3');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Stars still hanging on in the west, fading as the sun climbs.
  ctx.fillStyle = 'rgba(255,250,235,0.75)';
  for (let i = 0; i < 90; i++) {
    const sx = hash2(i, 501) * width;
    const sy = hash2(i, 503) * height * 0.34;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(now * 0.7 + i * 1.7));
    ctx.globalAlpha = tw * (1 - sy / (height * 0.4)) * 0.8;
    ctx.fillRect(sx, sy, 1.7, 1.7);
  }
  ctx.globalAlpha = 1;

  // The sun itself, placed by azimuth so turning toward it finds it.
  let rel = SUN_AZIMUTH - cam.yaw;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const sunX = cam.cx + Math.tan(clamp(rel, -1.2, 1.2)) * cam.focal;
  const sunY = cam.cy - (0.055 - cam.pitch) * cam.focal;
  if (Math.abs(rel) < 1.25) {
    const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, height * 0.62);
    glow.addColorStop(0, 'rgba(255,236,190,0.95)');
    glow.addColorStop(0.16, 'rgba(255,196,130,0.55)');
    glow.addColorStop(0.5, 'rgba(250,150,110,0.18)');
    glow.addColorStop(1, 'rgba(250,150,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#fff3d0';
    ctx.beginPath(); ctx.arc(sunX, sunY, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,214,150,0.85)';
    ctx.beginPath(); ctx.arc(sunX, sunY, 40, 0, Math.PI * 2); ctx.fill();
  }
  // A wash of warm light from the sun side of the frame.
  const wash = ctx.createLinearGradient(sunX, 0, width - sunX, 0);
  wash.addColorStop(0, 'rgba(255,190,120,0.14)');
  wash.addColorStop(1, 'rgba(70,80,150,0.10)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, width, height);
}

const CLOUDS = [];
for (let i = 0; i < 84; i++) {
  CLOUDS.push({
    x: -5200 + hash2(i, 601) * 12500,
    z: -5200 + hash2(i, 607) * 26500,
    y: 760 + hash2(i, 613) * 460,
    s: 260 + hash2(i, 617) * 520,
    seed: hash2(i, 619),
  });
}

function drawClouds(ctx, cam, now) {
  const visible = [];
  for (const cloud of CLOUDS) {
    const drift = (now * 7) % 14000;
    const p = project(cam, cloud.x + drift * 0.12, cloud.y, cloud.z);
    if (p && p.depth > 500 && p.depth < 15000) visible.push({ cloud, p });
  }
  visible.sort((a, b) => b.p.depth - a.p.depth);
  for (const { cloud, p } of visible) {
    const w = cloud.s * p.scale;
    if (w < 26 || p.x < -w || p.x > cam.width + w) continue;
    const h = w * 0.30;
    const fade = clamp(1.15 - p.depth / 14000, 0.25, 0.92);
    for (let puff = 0; puff < 6; puff++) {
      const px = p.x + (hash2(puff, cloud.seed * 997 | 0) - 0.5) * w * 0.95;
      const py = p.y + (hash2(puff, 631) - 0.5) * h * 0.8;
      const pr = w * (0.20 + hash2(puff, 641) * 0.17);
      const g = ctx.createRadialGradient(px, py - pr * 0.35, 0, px, py, pr);
      g.addColorStop(0, `rgba(255,226,205,${0.75 * fade})`);
      g.addColorStop(0.55, `rgba(246,196,190,${0.5 * fade})`);
      g.addColorStop(1, 'rgba(210,170,195,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(px, py, pr, pr * 0.52, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawBirds(ctx, cam, now) {
  // A skein of geese commuting across the bay, wings beating.
  ctx.strokeStyle = 'rgba(40,36,58,0.8)';
  ctx.lineWidth = 2;
  for (let flock = 0; flock < 2; flock++) {
    const t = now * 0.011 + flock * 0.47;
    const bx = -2600 + ((t % 1) * 7600);
    const bz = 2600 + flock * 6200 + Math.sin(now * 0.05 + flock) * 500;
    const by = 520 + flock * 130;
    for (let i = 0; i < 7; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const rank = Math.ceil(i / 2);
      const p = project(cam, bx - rank * 46, by + rank * 5, bz + side * rank * 42);
      if (!p || p.depth > 6000) continue;
      const flap = Math.sin(now * 7 + i * 1.3) * 0.55;
      const w = clamp(9 * p.scale, 2, 15);
      ctx.beginPath();
      ctx.moveTo(p.x - w, p.y - flap * w * 0.6);
      ctx.quadraticCurveTo(p.x, p.y + w * 0.22, p.x + w, p.y - flap * w * 0.6);
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------------------
// Terrain mesh
// ---------------------------------------------------------------------------

function drawTerrain(ctx, cam) {
  const ROWS = 60, COLS = 64;
  const distances = [];
  for (let i = 0; i <= ROWS; i++) distances.push(46 * Math.pow(1.135, i)); // to ~11.5 km
  // Grid points in camera space, snapped to world heights.
  const grid = [];
  for (let r = 0; r <= ROWS; r++) {
    const d = distances[r];
    const halfWidth = d * 1.32 + 120;
    const row = [];
    for (let c = 0; c <= COLS; c++) {
      const lat = -halfWidth + (2 * halfWidth * c) / COLS;
      const wx = cam.x + cam.fwdH.x * d + cam.rightH.x * lat;
      const wz = cam.z + cam.fwdH.z * d + cam.rightH.z * lat;
      const wy = groundHeight(wx, wz);
      row.push({ wx, wy, wz, p: project(cam, wx, wy, wz) });
    }
    grid.push(row);
  }
  for (let r = ROWS - 1; r >= 0; r--) {
    const d = distances[r];
    for (let c = 0; c < COLS; c++) {
      const a = grid[r][c], b = grid[r][c + 1], e = grid[r + 1][c + 1], f = grid[r + 1][c];
      if (!a.p || !b.p || !e.p || !f.p) continue;
      const mx = (a.wx + e.wx) / 2, mz = (a.wz + e.wz) / 2, mh = (a.wy + b.wy + e.wy + f.wy) / 4;
      const sparkle = hash2(Math.floor(mx / 180), Math.floor(mz / 180));
      let rgb = groundColor(mx, mz, mh, sparkle);
      // Slope shading: faces tilted toward the sunrise glow, away faces cool.
      const slope = clamp(((b.wy - a.wy) + (e.wy - f.wy)) / Math.max(60, d * 0.09), -0.5, 0.5);
      const light = 1 + slope * 0.32;
      rgb = [clamp(rgb[0] * light, 0, 255), clamp(rgb[1] * light, 0, 255), clamp(rgb[2] * (2 - light) * 0.96, 0, 255)];
      ctx.fillStyle = fogged(rgb, d);
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y); ctx.lineTo(e.p.x, e.p.y); ctx.lineTo(f.p.x, f.p.y);
      ctx.closePath(); ctx.fill();
      // A whisper of the same fill as stroke hides hairline seams.
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1; ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------------------
// Runway, rings, drop targets
// ---------------------------------------------------------------------------

function quad(ctx, cam, corners, fill) {
  const pts = corners.map(([x, y, z]) => project(cam, x, y, z));
  if (pts.some((p) => !p)) return false;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath(); ctx.fill();
  return true;
}

function drawRunway(ctx, cam, now, state) {
  const { x, z, length, width } = RUNWAY;
  const y = 6.2;
  const dist = Math.hypot(state.plane.x - x, state.plane.z - z);
  if (dist > 12500) return;
  // Apron of mown grass, then asphalt.
  quad(ctx, cam, [[x - width * 1.5, y - 0.4, z - length / 2 - 90], [x + width * 1.5, y - 0.4, z - length / 2 - 90],
    [x + width * 1.5, y - 0.4, z + length / 2 + 90], [x - width * 1.5, y - 0.4, z + length / 2 + 90]], '#7d9c58');
  quad(ctx, cam, [[x - width / 2, y, z - length / 2], [x + width / 2, y, z - length / 2],
    [x + width / 2, y, z + length / 2], [x - width / 2, y, z + length / 2]], '#3d4149');
  // Edge lines and threshold piano keys.
  for (const side of [-1, 1]) {
    quad(ctx, cam, [[x + side * (width / 2 - 3), y + 0.2, z - length / 2], [x + side * (width / 2 - 0.5), y + 0.2, z - length / 2],
      [x + side * (width / 2 - 0.5), y + 0.2, z + length / 2], [x + side * (width / 2 - 3), y + 0.2, z + length / 2]], '#e8e2d2');
  }
  for (let i = 0; i < 6; i++) {
    const kx = x - width / 2 + 9 + i * ((width - 18) / 5);
    quad(ctx, cam, [[kx - 3.4, y + 0.25, z - length / 2 + 14], [kx + 3.4, y + 0.25, z - length / 2 + 14],
      [kx + 3.4, y + 0.25, z - length / 2 + 72], [kx - 3.4, y + 0.25, z - length / 2 + 72]], '#f2ecdc');
  }
  // Centreline dashes marching away.
  for (let d = -length / 2 + 130; d < length / 2 - 60; d += 118) {
    quad(ctx, cam, [[x - 2.2, y + 0.25, z + d], [x + 2.2, y + 0.25, z + d],
      [x + 2.2, y + 0.25, z + d + 56], [x - 2.2, y + 0.25, z + d + 56]], '#f2ecdc');
  }
  // Runway numbers, painted big at the threshold.
  const numP = project(cam, x, y + 0.3, z - length / 2 + 150);
  if (numP && numP.depth < 4200) {
    ctx.save();
    ctx.translate(numP.x, numP.y);
    ctx.scale(1, 0.42);
    ctx.fillStyle = 'rgba(242,236,220,0.92)';
    ctx.font = `bold ${clamp(64 * numP.scale, 8, 120)}px Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('36', 0, 0);
    ctx.restore();
  }
  // Approach light sequenced flashers running toward the pilot.
  for (let i = 0; i < 9; i++) {
    const lz = z - length / 2 - 60 - i * 95;
    const p = project(cam, x, y + 3, lz);
    if (!p) continue;
    const chase = ((now * 2.2 - i * 0.16) % 1 + 1) % 1;
    const bright = chase < 0.22 ? 1 : 0.35;
    const r = clamp(3.2 * p.scale, 1.2, 9) * bright;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.4);
    g.addColorStop(0, `rgba(255,246,210,${0.95 * bright})`);
    g.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff6d2';
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, Math.PI * 2); ctx.fill();
  }
  // Edge lights, warm dots down both sides.
  for (let d = -length / 2; d <= length / 2; d += 125) {
    for (const side of [-1, 1]) {
      const p = project(cam, x + side * (width / 2 + 5), y + 2.4, z + d);
      if (!p) continue;
      ctx.fillStyle = 'rgba(255,214,140,0.95)';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(1.9 * p.scale, 0.8, 5), 0, Math.PI * 2); ctx.fill();
    }
  }
  // The little clubhouse and windsock beside the strip.
  const club = project(cam, x + 150, y, z - 180);
  if (club && club.depth < 7000) {
    const w = 58 * club.scale, h = 26 * club.scale;
    ctx.fillStyle = '#e8dcc2'; ctx.fillRect(club.x - w / 2, club.y - h, w, h);
    ctx.fillStyle = '#a8432f';
    ctx.beginPath(); ctx.moveTo(club.x - w * 0.58, club.y - h); ctx.lineTo(club.x, club.y - h * 1.62); ctx.lineTo(club.x + w * 0.58, club.y - h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,214,140,0.95)';
    for (let i = 0; i < 3; i++) ctx.fillRect(club.x - w * 0.34 + i * w * 0.28, club.y - h * 0.66, w * 0.13, h * 0.34);
  }
  const sockBase = project(cam, x - 120, y, z - length / 2 + 220);
  if (sockBase && sockBase.depth < 7000) {
    const poleH = 34 * sockBase.scale;
    ctx.strokeStyle = '#d8d2c2'; ctx.lineWidth = clamp(1.6 * sockBase.scale, 1, 4);
    ctx.beginPath(); ctx.moveTo(sockBase.x, sockBase.y); ctx.lineTo(sockBase.x, sockBase.y - poleH); ctx.stroke();
    const wave = Math.sin(now * 2.6) * 0.14;
    const sockLen = 30 * sockBase.scale;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? '#f2ecdc' : '#e4573d';
      const x0 = sockBase.x + (sockLen * i) / 4;
      const y0 = sockBase.y - poleH + Math.sin(wave + i * 0.5) * sockLen * 0.06 + i * sockLen * 0.045;
      ctx.beginPath();
      ctx.moveTo(x0, y0 - (5 - i) * sockBase.scale * 0.55);
      ctx.lineTo(x0 + sockLen / 4, y0 + sockLen * 0.045 - (4 - i) * sockBase.scale * 0.55);
      ctx.lineTo(x0 + sockLen / 4, y0 + sockLen * 0.045 + (4 - i) * sockBase.scale * 0.55);
      ctx.lineTo(x0, y0 + (5 - i) * sockBase.scale * 0.55);
      ctx.closePath(); ctx.fill();
    }
  }
}

function drawRings(ctx, cam, now, state) {
  const mission = state.mission;
  const ordered = RINGS.map((ring, i) => ({ ring, i, depth: Math.hypot(ring.x - cam.x, ring.z - cam.z) }))
    .sort((a, b) => b.depth - a.depth);
  for (const { ring, i } of ordered) {
    const isNext = i === mission.ringIndex;
    const done = i < mission.ringIndex;
    if (ordered.length && Math.hypot(ring.x - cam.x, ring.z - cam.z) > 13000) continue;
    const pulse = isNext ? 1 + Math.sin(now * 3.4) * 0.035 : 1;
    const radius = ring.r * pulse;
    const rx = Math.cos(ring.facing), rz = -Math.sin(ring.facing);
    const points = [];
    for (let a = 0; a <= 40; a++) {
      const t = (a / 40) * Math.PI * 2;
      const p = project(cam,
        ring.x + Math.cos(t) * radius * rx,
        ring.y + Math.sin(t) * radius,
        ring.z + Math.cos(t) * radius * rz);
      points.push(p);
    }
    if (points.some((p) => !p)) continue;
    const centre = project(cam, ring.x, ring.y, ring.z);
    const colour = done ? '110,240,190' : isNext ? '255,176,66' : '150,196,255';
    const alpha = done ? 0.5 : isNext ? 0.98 : 0.34;
    // Halo, body, and a bright core line — a hoop you can see for miles.
    for (const [widthScale, a] of [[3.4, 0.16], [1.9, 0.5], [1, 1]]) {
      ctx.strokeStyle = `rgba(${colour},${alpha * a})`;
      ctx.lineWidth = clamp((isNext ? 7.5 : 5.5) * centre.scale * widthScale, 1.2, 30);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    }
    // Beacon chevrons orbiting the next ring, pointing the way through.
    if (isNext) {
      for (let k = 0; k < 4; k++) {
        const t = now * 1.5 + (k * Math.PI) / 2;
        const p = project(cam,
          ring.x + Math.cos(t) * radius * 1.13 * rx,
          ring.y + Math.sin(t) * radius * 1.13,
          ring.z + Math.cos(t) * radius * 1.13 * rz);
        if (!p) continue;
        const s = clamp(9 * p.scale, 3, 22);
        ctx.fillStyle = 'rgba(255,214,130,0.95)';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s * 0.7, p.y + s * 0.6); ctx.lineTo(p.x - s * 0.7, p.y + s * 0.6);
        ctx.closePath(); ctx.fill();
      }
      // A soft column of light so the target reads against any ground.
      const top = project(cam, ring.x, ring.y + radius, ring.z);
      const base = project(cam, ring.x, groundHeight(ring.x, ring.z), ring.z);
      if (top && base && centre.depth < 9000) {
        const beam = ctx.createLinearGradient(0, top.y, 0, base.y);
        beam.addColorStop(0, 'rgba(255,190,90,0.20)');
        beam.addColorStop(1, 'rgba(255,190,90,0)');
        ctx.fillStyle = beam;
        const bw = clamp(radius * 0.5 * centre.scale, 3, 90);
        ctx.fillRect(centre.x - bw, top.y, bw * 2, Math.max(0, base.y - top.y));
      }
    }
    if (done) {
      ctx.fillStyle = 'rgba(180,255,220,0.9)';
      ctx.font = `bold ${clamp(30 * centre.scale, 9, 40)}px Arial, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('✓', centre.x, centre.y);
    }
  }
}

function drawDropTargets(ctx, cam, now, state) {
  DROPS.forEach((drop, i) => {
    const record = state.mission.drops[i];
    const gy = groundHeight(drop.x, drop.z);
    const centre = project(cam, drop.x, gy + 2, drop.z);
    if (!centre || centre.depth > 11000) return;
    const active = !record.landed && state.mission.carrying;
    const colour = record.landed ? '110,240,190' : active ? '255,120,90' : '200,200,210';
    // Bullseye rings painted on the village green.
    for (const [r, a] of [[150, 0.30], [95, 0.42], [45, 0.6]]) {
      ctx.strokeStyle = `rgba(${colour},${a})`;
      ctx.lineWidth = clamp(5 * centre.scale, 1, 12);
      ctx.beginPath();
      for (let s = 0; s <= 36; s++) {
        const t = (s / 36) * Math.PI * 2;
        const p = project(cam, drop.x + Math.cos(t) * r, gy + 2.5, drop.z + Math.sin(t) * r);
        if (!p) continue;
        if (s === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    // Flag pole with a pennant snapping in the dawn breeze.
    const top = project(cam, drop.x, gy + 42, drop.z);
    if (top) {
      ctx.strokeStyle = '#e8e2d2';
      ctx.lineWidth = clamp(2 * centre.scale, 1, 5);
      ctx.beginPath(); ctx.moveTo(centre.x, centre.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      const wave = Math.sin(now * 5 + i * 2) * 0.2;
      const fl = clamp(34 * centre.scale, 6, 64);
      ctx.fillStyle = `rgba(${colour},0.95)`;
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(top.x + fl, top.y + fl * (0.16 + wave));
      ctx.lineTo(top.x, top.y + fl * 0.42);
      ctx.closePath(); ctx.fill();
    }
  });
}

// ---------------------------------------------------------------------------
// Scenery billboards
// ---------------------------------------------------------------------------

function drawTree(ctx, p, item, now) {
  const h = item.s * p.scale;
  if (h < 2.5) return;
  const w = h * 0.52;
  const sway = Math.sin(now * 0.9 + item.seed * 20) * h * 0.012;
  ctx.fillStyle = '#5d4230';
  ctx.fillRect(p.x - w * 0.05, p.y - h * 0.22, w * 0.1, h * 0.22);
  const greens = ['#2f5d3a', '#386b42', '#43784a'];
  for (let tier = 0; tier < 3; tier++) {
    const tw = w * (1 - tier * 0.26);
    const baseY = p.y - h * (0.16 + tier * 0.27);
    const tipY = baseY - h * 0.42;
    ctx.fillStyle = greens[tier];
    ctx.beginPath();
    ctx.moveTo(p.x - tw / 2, baseY);
    ctx.lineTo(p.x + sway * (tier + 1), tipY);
    ctx.lineTo(p.x + tw / 2, baseY);
    ctx.closePath(); ctx.fill();
    // Sunlit edge on the eastern side.
    ctx.fillStyle = 'rgba(255,196,120,0.20)';
    ctx.beginPath();
    ctx.moveTo(p.x + sway * (tier + 1), tipY);
    ctx.lineTo(p.x + tw / 2, baseY);
    ctx.lineTo(p.x + tw * 0.14, baseY);
    ctx.closePath(); ctx.fill();
  }
}

function drawHouse(ctx, p, item) {
  const w = item.s * p.scale * 1.5;
  const h = item.s * p.scale * 0.78;
  if (w < 3) return;
  const walls = ['#e6d7ba', '#dfc9a8', '#e9e0cc', '#d9bfa4', '#e2d2b2'][Math.floor(item.seed * 5) % 5];
  const roofs = ['#9c4a34', '#7e4a3a', '#8a5a40', '#6e4a44'][Math.floor(item.seed * 7) % 4];
  ctx.fillStyle = 'rgba(30,26,44,0.22)';
  ctx.beginPath(); ctx.ellipse(p.x + w * 0.16, p.y, w * 0.58, h * 0.14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = walls;
  ctx.fillRect(p.x - w / 2, p.y - h, w, h);
  ctx.fillStyle = 'rgba(255,190,120,0.28)';
  ctx.fillRect(p.x + w * 0.18, p.y - h, w * 0.32, h);
  ctx.fillStyle = roofs;
  ctx.beginPath();
  ctx.moveTo(p.x - w * 0.58, p.y - h);
  ctx.lineTo(p.x, p.y - h * 1.52);
  ctx.lineTo(p.x + w * 0.58, p.y - h);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,205,140,0.30)';
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - h * 1.52); ctx.lineTo(p.x + w * 0.58, p.y - h); ctx.lineTo(p.x + w * 0.2, p.y - h);
  ctx.closePath(); ctx.fill();
  // Windows still lit against the dawn, and a door.
  if (w > 9) {
    ctx.fillStyle = 'rgba(255,214,130,0.96)';
    const cols = w > 30 ? 3 : 2;
    for (let i = 0; i < cols; i++) {
      if (hash2(i, item.seed * 1000 | 0) < 0.25) continue;
      ctx.fillRect(p.x - w * 0.36 + i * w * 0.3, p.y - h * 0.72, w * 0.15, h * 0.3);
    }
    ctx.fillStyle = '#6b4a34';
    ctx.fillRect(p.x - w * 0.07, p.y - h * 0.52, w * 0.14, h * 0.52);
  }
  // Chimney smoke curling up into the still air.
  if (w > 16) {
    ctx.fillStyle = 'rgba(240,232,226,0.4)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(p.x + w * 0.3 + i * w * 0.07, p.y - h * (1.5 + i * 0.34), w * (0.07 + i * 0.035), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawScenery(ctx, cam, now, state) {
  const visible = [];
  for (const item of state.scenery) {
    const dx = item.x - cam.x, dz = item.z - cam.z;
    const dist2 = dx * dx + dz * dz;
    if (dist2 > 8200 * 8200) continue;
    const p = project(cam, item.x, item.y, item.z);
    if (p && p.x > -160 && p.x < cam.width + 160 && p.y > -160 && p.y < cam.height + 160) {
      visible.push({ item, p });
    }
  }
  visible.sort((a, b) => b.p.depth - a.p.depth);
  for (const { item, p } of visible) {
    if (item.kind === 'tree') drawTree(ctx, p, item, now);
    else if (item.kind === 'house') drawHouse(ctx, p, item);
    else if (item.kind === 'barn') {
      const w = item.s * p.scale * 1.9, h = item.s * p.scale;
      if (w < 4) continue;
      ctx.fillStyle = '#a03c2c'; ctx.fillRect(p.x - w / 2, p.y - h, w, h);
      ctx.fillStyle = '#7c4a38';
      ctx.beginPath(); ctx.moveTo(p.x - w * 0.56, p.y - h); ctx.lineTo(p.x, p.y - h * 1.45); ctx.lineTo(p.x + w * 0.56, p.y - h); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f2ecdc'; ctx.lineWidth = clamp(1.6 * p.scale, 0.7, 3);
      ctx.strokeRect(p.x - w * 0.16, p.y - h * 0.62, w * 0.32, h * 0.62);
      ctx.beginPath(); ctx.moveTo(p.x - w * 0.16, p.y - h * 0.62); ctx.lineTo(p.x + w * 0.16, p.y);
      ctx.moveTo(p.x + w * 0.16, p.y - h * 0.62); ctx.lineTo(p.x - w * 0.16, p.y); ctx.stroke();
    } else if (item.kind === 'church') {
      const w = item.s * p.scale, h = item.s * p.scale * 1.15;
      if (w < 4) continue;
      ctx.fillStyle = '#ddd2bc'; ctx.fillRect(p.x - w / 2, p.y - h * 0.55, w, h * 0.55);
      ctx.fillStyle = '#6e5a52';
      ctx.beginPath(); ctx.moveTo(p.x - w * 0.56, p.y - h * 0.55); ctx.lineTo(p.x, p.y - h * 0.92); ctx.lineTo(p.x + w * 0.56, p.y - h * 0.55); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e8dec8'; ctx.fillRect(p.x - w * 0.17, p.y - h * 1.25, w * 0.34, h * 1.25);
      ctx.fillStyle = '#4e5a6e';
      ctx.beginPath(); ctx.moveTo(p.x - w * 0.22, p.y - h * 1.25); ctx.lineTo(p.x, p.y - h * 1.95); ctx.lineTo(p.x + w * 0.22, p.y - h * 1.25); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,214,130,0.95)';
      ctx.fillRect(p.x - w * 0.07, p.y - h * 1.12, w * 0.14, h * 0.26);
      ctx.fillRect(p.x - w * 0.34, p.y - h * 0.4, w * 0.12, h * 0.26);
      ctx.fillRect(p.x + w * 0.22, p.y - h * 0.4, w * 0.12, h * 0.26);
    } else if (item.kind === 'lighthouse') {
      const h = item.s * p.scale, w = h * 0.24;
      if (h < 5) continue;
      for (let band = 0; band < 5; band++) {
        ctx.fillStyle = band % 2 ? '#c2432d' : '#f2ecdc';
        const y0 = p.y - (h * band) / 5, y1 = p.y - (h * (band + 1)) / 5;
        const w0 = w * (1 - band * 0.09), w1 = w * (1 - (band + 1) * 0.09);
        ctx.beginPath();
        ctx.moveTo(p.x - w0 / 2, y0); ctx.lineTo(p.x + w0 / 2, y0);
        ctx.lineTo(p.x + w1 / 2, y1); ctx.lineTo(p.x - w1 / 2, y1);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#333a48'; ctx.fillRect(p.x - w * 0.34, p.y - h * 1.14, w * 0.68, h * 0.14);
      // The beam, sweeping slow circles over the bay.
      const beamAngle = now * 0.45;
      const lampY = p.y - h * 1.07;
      const g = ctx.createRadialGradient(p.x, lampY, 0, p.x, lampY, h * 0.7);
      g.addColorStop(0, 'rgba(255,240,190,0.9)'); g.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, lampY, h * 0.7, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.translate(p.x, lampY);
      ctx.rotate(Math.sin(beamAngle) * 0.5 - 0.08);
      const beamGrad = ctx.createLinearGradient(0, 0, h * 4.6, 0);
      beamGrad.addColorStop(0, 'rgba(255,240,190,0.34)');
      beamGrad.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(h * 4.6, -h * 0.34); ctx.lineTo(h * 4.6, h * 0.34); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff3c8';
      ctx.beginPath(); ctx.arc(p.x, lampY, Math.max(2, h * 0.05), 0, Math.PI * 2); ctx.fill();
    } else if (item.kind === 'turbine') {
      const h = item.s * p.scale;
      if (h < 6) continue;
      ctx.strokeStyle = '#e8e6e0'; ctx.lineWidth = clamp(2.4 * p.scale, 1, 6);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - h); ctx.stroke();
      const hubY = p.y - h;
      ctx.strokeStyle = 'rgba(240,240,238,0.92)';
      ctx.lineWidth = clamp(2 * p.scale, 1, 5);
      for (let blade = 0; blade < 3; blade++) {
        const a = now * 0.9 + item.seed * 6 + (blade * Math.PI * 2) / 3;
        ctx.beginPath(); ctx.moveTo(p.x, hubY);
        ctx.lineTo(p.x + Math.cos(a) * h * 0.42, hubY + Math.sin(a) * h * 0.42);
        ctx.stroke();
      }
      ctx.fillStyle = '#f2f2ee';
      ctx.beginPath(); ctx.arc(p.x, hubY, Math.max(1.6, h * 0.035), 0, Math.PI * 2); ctx.fill();
    } else if (item.kind === 'boat') {
      const w = item.s * p.scale * 1.7, h = item.s * p.scale;
      if (w < 4) continue;
      const bob = Math.sin(now * 1.1 + item.seed * 9) * h * 0.05;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.ellipse(p.x - w * 0.5, p.y + h * 0.1, w * 0.62, h * 0.09, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7c4a34';
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2, p.y + bob); ctx.lineTo(p.x + w / 2, p.y + bob);
      ctx.lineTo(p.x + w * 0.34, p.y + h * 0.3 + bob); ctx.lineTo(p.x - w * 0.34, p.y + h * 0.3 + bob);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#5d4230'; ctx.lineWidth = clamp(1.6 * p.scale, 0.7, 3);
      ctx.beginPath(); ctx.moveTo(p.x, p.y + bob); ctx.lineTo(p.x, p.y - h * 1.25 + bob); ctx.stroke();
      ctx.fillStyle = 'rgba(248,242,226,0.96)';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - h * 1.25 + bob); ctx.lineTo(p.x + w * 0.42, p.y - h * 0.1 + bob); ctx.lineTo(p.x, p.y - h * 0.1 + bob);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(232,220,198,0.9)';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - h * 1.1 + bob); ctx.lineTo(p.x - w * 0.3, p.y - h * 0.1 + bob); ctx.lineTo(p.x, p.y - h * 0.1 + bob);
      ctx.closePath(); ctx.fill();
    } else if (item.kind === 'rock') {
      const w = item.s * p.scale * 1.6, h = item.s * p.scale * 0.8;
      if (w < 3) continue;
      ctx.fillStyle = '#8a7f78';
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2, p.y); ctx.lineTo(p.x - w * 0.18, p.y - h);
      ctx.lineTo(p.x + w * 0.24, p.y - h * 0.8); ctx.lineTo(p.x + w / 2, p.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,205,150,0.35)';
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.18, p.y - h); ctx.lineTo(p.x + w * 0.24, p.y - h * 0.8); ctx.lineTo(p.x + w * 0.05, p.y);
      ctx.closePath(); ctx.fill();
    }
  }
}

// ---------------------------------------------------------------------------
// Particles, mail sacks, the plane's shadow
// ---------------------------------------------------------------------------

function drawParticles(ctx, cam, state) {
  for (const particle of state.particles) {
    const p = project(cam, particle.x, particle.y, particle.z);
    if (!p) continue;
    const lifeT = particle.life / particle.maxLife;
    if (p.depth < 52) continue;
    const r = Math.min(24, Math.max(1, particle.size * p.scale * (particle.grow ? (1.6 - lifeT) : 1)));
    ctx.fillStyle = particle.colour.replace('ALPHA', String(clamp(lifeT, 0, 1) * particle.alpha));
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  }
}

function drawMailSacks(ctx, cam, now, state) {
  for (const sack of state.sacks) {
    const p = project(cam, sack.x, sack.y, sack.z);
    if (!p) continue;
    const s = clamp(15 * p.scale, 2, 46);
    if (!sack.landed) {
      // Parachute canopy, lines, and the sack swinging beneath.
      const sway = Math.sin(now * 1.8 + sack.seed * 8) * s * 0.22;
      ctx.fillStyle = '#e4573d';
      ctx.beginPath(); ctx.ellipse(p.x + sway, p.y - s * 1.7, s * 1.25, s * 0.62, 0, Math.PI, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f6e7c8';
      ctx.beginPath(); ctx.ellipse(p.x + sway, p.y - s * 1.7, s * 0.55, s * 0.62, 0, Math.PI, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(60,44,34,0.75)'; ctx.lineWidth = 1.2;
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(p.x + sway + side * s * 1.15, p.y - s * 1.66); ctx.lineTo(p.x, p.y - s * 0.4); ctx.stroke();
      }
    }
    const sackGrad = ctx.createLinearGradient(p.x - s * 0.5, 0, p.x + s * 0.5, 0);
    sackGrad.addColorStop(0, '#a97d4e'); sackGrad.addColorStop(0.5, '#c99a63'); sackGrad.addColorStop(1, '#8f683f');
    ctx.fillStyle = sackGrad;
    ctx.beginPath();
    ctx.moveTo(p.x - s * 0.5, p.y - s * 0.4);
    ctx.quadraticCurveTo(p.x, p.y - s * 0.62, p.x + s * 0.5, p.y - s * 0.4);
    ctx.quadraticCurveTo(p.x + s * 0.58, p.y + s * 0.3, p.x, p.y + s * 0.45);
    ctx.quadraticCurveTo(p.x - s * 0.58, p.y + s * 0.3, p.x - s * 0.5, p.y - s * 0.4);
    ctx.fill();
    if (s > 12) {
      ctx.fillStyle = '#f6e7c8';
      ctx.font = `bold ${s * 0.34}px Georgia, serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('MAIL', p.x, p.y);
    }
  }
}

function drawPlaneShadow(ctx, cam, state) {
  const plane = state.plane;
  const gy = groundHeight(plane.x, plane.z);
  const heightAbove = plane.y - gy;
  if (heightAbove > 620) return;
  const p = project(cam, plane.x + heightAbove * 0.22, gy + 1.5, plane.z - heightAbove * 0.1);
  if (!p) return;
  const alpha = clamp(0.34 - heightAbove / 2400, 0.04, 0.34);
  const w = clamp(30 * p.scale, 4, 190);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(-plane.roll * 0.4);
  ctx.fillStyle = `rgba(24,20,40,${alpha})`;
  ctx.beginPath(); ctx.ellipse(0, 0, w, w * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.2, w * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Paint the whole world for this frame (HUD is hud.js's job). */
export function drawWorld(ctx, state, now) {
  const { width, height } = state.view;
  const cam = makeCamera(state, width, height);
  state.camera = cam;
  drawSky(ctx, cam, now);
  drawClouds(ctx, cam, now);
  drawTerrain(ctx, cam);
  drawRunway(ctx, cam, now, state);
  drawDropTargets(ctx, cam, now, state);
  drawPlaneShadow(ctx, cam, state);
  drawScenery(ctx, cam, now, state);
  drawBirds(ctx, cam, now);
  drawRings(ctx, cam, now, state);
  drawMailSacks(ctx, cam, now, state);
  drawParticles(ctx, cam, state);

  // The heroine herself, offset by bank/slip so the world moves around her.
  const plane = state.plane;
  const buffetX = plane.buffet * Math.sin(now * 47) * 4;
  const buffetY = plane.buffet * Math.cos(now * 53) * 3.4;
  const span = state.cameraMode === 'far' ? width * 0.30 : width * 0.345;
  const px = width / 2 + plane.slip * width * 0.1 + buffetX;
  const py = height * 0.585 - plane.pitch * height * 0.05 + buffetY;
  drawAircraft(ctx, px, py, span, plane, now, state.mission.carrying && !state.mission.finished);

  // Speed streaks at the frame edges when she is really moving.
  if (plane.speed > 78) {
    ctx.strokeStyle = `rgba(255,244,224,${clamp((plane.speed - 78) / 160, 0, 0.3)})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const a = hash2(i, 701) * Math.PI * 2;
      const r0 = Math.min(width, height) * (0.42 + hash2(i, 709) * 0.2);
      const len = 26 + hash2(i, 719) * 60;
      const cx = width / 2 + Math.cos(a) * r0 * 1.5;
      const cy = height / 2 + Math.sin(a) * r0;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len * 0.6);
      ctx.stroke();
    }
  }
  // A gentle vignette to seat the eye.
  const vignette = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.42, width / 2, height / 2, Math.max(width, height) * 0.78);
  vignette.addColorStop(0, 'rgba(20,14,36,0)');
  vignette.addColorStop(1, 'rgba(20,14,36,0.30)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
  return cam;
}
