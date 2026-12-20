// hud.js — brass, glass, and big friendly numbers.
//
// Altitude, airspeed and heading are the law, so they get the largest type
// on the panel: a speed tape on the left, an altitude tape on the right, a
// compass ribbon across the top. Around them: throttle, fuel and damage
// bars, an artificial horizon, a little moving map of the coast, the
// mission card, and warnings that flash before they shout.

import { RINGS, DROPS, currentTarget } from './missions.js';
import { RUNWAY, coastX } from './terrain.js';
import { project } from './render.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const PANEL = 'rgba(22,26,44,0.72)';
const PANEL_EDGE = 'rgba(246,231,200,0.35)';
const CREAM = '#f6e7c8';
const AMBER = '#ffb042';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = PANEL;
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill(); ctx.stroke();
}

function label(ctx, text, x, y, size = 11, colour = 'rgba(246,231,200,0.72)', align = 'center') {
  ctx.fillStyle = colour;
  ctx.font = `bold ${size}px Arial, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function bigNumber(ctx, text, x, y, size = 34, colour = '#ffffff') {
  ctx.fillStyle = colour;
  ctx.font = `bold ${size}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 5;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function drawCompassRibbon(ctx, width, headingDeg) {
  const w = Math.min(520, width * 0.46), x = width / 2 - w / 2, y = 14, h = 40;
  panel(ctx, x, y, w, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 8); ctx.clip();
  const pxPerDeg = w / 130;
  for (let d = -80; d <= 80; d += 5) {
    let deg = Math.round((headingDeg + d) / 5) * 5;
    const offset = ((deg - headingDeg + 540) % 360) - 180;
    const tx = width / 2 + offset * pxPerDeg;
    deg = ((deg % 360) + 360) % 360;
    if (deg % 45 === 0) {
      label(ctx, COMPASS[deg / 45], tx, y + 15, deg % 90 === 0 ? 16 : 12, deg === 0 ? AMBER : CREAM);
      ctx.fillStyle = CREAM; ctx.fillRect(tx - 1, y + h - 11, 2, 8);
    } else if (deg % 30 === 0) {
      label(ctx, String(deg / 10).padStart(2, '0'), tx, y + 14, 10, 'rgba(246,231,200,0.65)');
      ctx.fillStyle = 'rgba(246,231,200,0.7)'; ctx.fillRect(tx - 0.75, y + h - 9, 1.5, 6);
    } else {
      ctx.fillStyle = 'rgba(246,231,200,0.45)'; ctx.fillRect(tx - 0.5, y + h - 7, 1, 4);
    }
  }
  ctx.restore();
  // Lubber line and the numeric heading beneath it.
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 7, y + h + 1); ctx.lineTo(width / 2 + 7, y + h + 1); ctx.lineTo(width / 2, y + h + 11);
  ctx.closePath(); ctx.fill();
  panel(ctx, width / 2 - 44, y + h + 12, 88, 30, 8);
  bigNumber(ctx, `${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`, width / 2, y + h + 28, 21, '#fff');
}

function drawTape(ctx, x, y, w, h, value, step, title, unit, dangerBelow = null) {
  panel(ctx, x, y, w, h, 12);
  label(ctx, title, x + w / 2, y + 17, 11);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 30, w - 6, h - 66, 8); ctx.clip();
  const centreY = y + h / 2 + 4;
  const pxPerUnit = (h - 90) / (step * 4.4);
  const base = Math.round(value / step) * step;
  for (let v = base - step * 3; v <= base + step * 3; v += step) {
    if (v < 0) continue;
    const ty = centreY - (v - value) * pxPerUnit;
    const danger = dangerBelow !== null && v < dangerBelow;
    ctx.fillStyle = danger ? 'rgba(255,96,80,0.85)' : 'rgba(246,231,200,0.75)';
    ctx.fillRect(x + w - 20, ty - 1, 13, 2);
    label(ctx, String(Math.round(v)), x + w / 2 - 8, ty, 13, danger ? '#ff8a76' : 'rgba(246,231,200,0.85)');
  }
  ctx.restore();
  // The readout window: the number that matters, as large as it fits.
  ctx.fillStyle = 'rgba(12,16,32,0.92)';
  ctx.strokeStyle = AMBER; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 19, w - 12, 46, 8); ctx.fill(); ctx.stroke();
  bigNumber(ctx, String(Math.round(value)), x + w / 2, y + h / 2 + 1, 30);
  label(ctx, unit, x + w / 2, y + h - 15, 11, AMBER);
}

function drawBar(ctx, x, y, w, fraction, colour, title, text) {
  label(ctx, title, x, y, 10.5, 'rgba(246,231,200,0.75)', 'left');
  label(ctx, text, x + w, y, 11.5, CREAM, 'right');
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath(); ctx.roundRect(x, y + 9, w, 10, 5); ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.roundRect(x, y + 9, Math.max(8, w * clamp(fraction, 0, 1)), 10, 5); ctx.fill();
}

function drawHorizon(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll);
  const pitchPx = clamp(plane.pitch, -0.7, 0.7) * r * 1.15;
  const sky = ctx.createLinearGradient(0, -r, 0, r);
  sky.addColorStop(0, '#5d8fc0'); sky.addColorStop(0.5, '#a8c8dc'); sky.addColorStop(0.52, '#8a6a4c'); sky.addColorStop(1, '#5d4630');
  ctx.fillStyle = sky;
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 3.2);
  ctx.fillStyle = '#f6e7c8';
  ctx.fillRect(-r * 1.6, pitchPx - 1.2, r * 3.2, 2.4);
  for (const mark of [-0.35, -0.18, 0.18, 0.35]) {
    const my = pitchPx + mark * r * 1.15;
    ctx.fillRect(-r * 0.34, my - 1, r * 0.68, 2);
  }
  ctx.restore();
  // Fixed aircraft symbol and bezel.
  ctx.strokeStyle = AMBER; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx - r * 0.2, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy); ctx.lineTo(cx + r * 0.2, cy + r * 0.14);
  ctx.stroke();
  ctx.fillStyle = AMBER;
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  label(ctx, 'ATTITUDE', cx, cy + r + 13, 10);
}

function drawMinimap(ctx, x, y, size, state, now) {
  const r = size / 2, cx = x + r, cy = y + r;
  panel(ctx, x - 6, y - 6, size + 12, size + 30, 14);
  label(ctx, 'COAST CHART', cx, y + size + 15, 10.5);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  // Sea, land, and the shoreline between them, north up.
  const worldToMap = (wx, wz) => [
    cx + ((wx - 400) / 10500) * size,
    cy - ((wz - 6500) / 22500) * size,
  ];
  ctx.fillStyle = '#3f6d94'; ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#7d9c58';
  ctx.beginPath();
  let started = false;
  for (let wz = -5000; wz <= 18000; wz += 700) {
    const [mx, my] = worldToMap(coastX(wz), wz);
    if (!started) { ctx.moveTo(mx, my); started = true; } else ctx.lineTo(mx, my);
  }
  ctx.lineTo(x + size, y); ctx.lineTo(x + size, y + size); ctx.lineTo(x, y + size);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(120,96,80,0.75)';
  const [ridgeX] = worldToMap(4200, 0);
  ctx.fillRect(ridgeX, y, size, size);
  // Route: rings joined by a dashed thread.
  ctx.strokeStyle = 'rgba(255,240,210,0.75)';
  ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
  ctx.beginPath();
  RINGS.forEach((ring, i) => {
    const [mx, my] = worldToMap(ring.x, ring.z);
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  });
  const [rx, ry] = worldToMap(RUNWAY.x, RUNWAY.z);
  ctx.lineTo(rx, ry);
  ctx.stroke(); ctx.setLineDash([]);
  RINGS.forEach((ring, i) => {
    const [mx, my] = worldToMap(ring.x, ring.z);
    ctx.strokeStyle = i < state.mission.ringIndex ? '#6ef0be' : i === state.mission.ringIndex ? AMBER : 'rgba(180,210,255,0.9)';
    ctx.lineWidth = i === state.mission.ringIndex ? 2.6 : 1.7;
    ctx.beginPath(); ctx.arc(mx, my, i === state.mission.ringIndex ? 6 + Math.sin(now * 4) * 1.4 : 4.6, 0, Math.PI * 2); ctx.stroke();
  });
  DROPS.forEach((drop, i) => {
    const [mx, my] = worldToMap(drop.x, drop.z);
    ctx.fillStyle = state.mission.drops[i].landed ? '#6ef0be' : '#ff8a66';
    ctx.beginPath(); ctx.arc(mx, my, 3.6, 0, Math.PI * 2); ctx.fill();
  });
  // Runway tick and the plane herself, nose pointing her heading.
  ctx.fillStyle = '#f2ecdc';
  ctx.fillRect(rx - 2, ry - 9, 4, 18);
  const [px, py] = worldToMap(state.plane.x, state.plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(state.plane.heading);
  ctx.fillStyle = '#ff5040';
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-6.5, 6);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  label(ctx, 'N', cx, y + 11, 12, AMBER);
}

function formatClock(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** The full instrument panel and mission furniture for one frame. */
export function drawHud(ctx, state, now) {
  const { width, height } = state.view;
  const plane = state.plane;
  const knots = plane.speed * 1.944;
  const feet = Math.max(0, plane.y * 3.281);
  const headingDeg = ((plane.heading * 180) / Math.PI % 360 + 360) % 360;

  drawCompassRibbon(ctx, width, headingDeg);

  // Mission card, top left.
  const target = currentTarget(state.mission);
  const targetDist = Math.hypot(target.x - plane.x, target.z - plane.z);
  panel(ctx, 16, 14, 300, 96, 12);
  label(ctx, 'AURORA MAIL RUN', 32, 33, 12, AMBER, 'left');
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(target.label, 32, 58, 272);
  label(ctx, `${(targetDist / 1000).toFixed(1)} km · rings ${state.mission.ringsThreaded}/${RINGS.length} · mail ${state.mission.drops.filter((d) => d.landed).length}/${DROPS.length}`,
    32, 84, 13, 'rgba(246,231,200,0.88)', 'left');

  // Score and clock, top right.
  panel(ctx, width - 196, 14, 180, 96, 12);
  label(ctx, 'SCORE', width - 106, 33, 11);
  bigNumber(ctx, state.mission.score.toLocaleString('en-US'), width - 106, 60, 30);
  label(ctx, `⏱ ${formatClock(plane.flightTime)}   ⛽ ${Math.round(plane.fuel)}%`, width - 106, 88, 13, 'rgba(246,231,200,0.9)');

  // Tapes: airspeed left, altitude right, vertical speed under altitude.
  const tapeY = height * 0.30, tapeH = Math.min(258, height * 0.38);
  drawTape(ctx, 16, tapeY, 104, tapeH, knots, 20, 'AIRSPEED', 'KNOTS', 58);
  drawTape(ctx, width - 120, tapeY, 104, tapeH, feet, 200, 'ALTITUDE', 'FEET');
  const vsFpm = plane.verticalSpeed * 196.85;
  panel(ctx, 16, tapeY + tapeH + 10, 104, 52, 10);
  label(ctx, 'VERT SPEED', 68, tapeY + tapeH + 24, 10);
  bigNumber(ctx, `${vsFpm >= 0 ? '+' : ''}${Math.round(vsFpm / 10) * 10}`, 68, tapeY + tapeH + 45, 19,
    vsFpm < -900 ? '#ff8a76' : '#fff');

  // Bottom-left cluster: horizon, throttle, fuel, airframe.
  const clusterW = 348, clusterH = 150, clusterX = 16, clusterY = height - clusterH - 16;
  panel(ctx, clusterX, clusterY, clusterW, clusterH, 14);
  drawHorizon(ctx, clusterX + 72, clusterY + 68, 52, plane);
  const barX = clusterX + 148, barW = clusterW - 168;
  drawBar(ctx, barX, clusterY + 22, barW, plane.throttle, AMBER, 'THROTTLE', `${Math.round(plane.throttle * 100)}%`);
  const fuelColour = plane.fuel < 18 ? '#ff6050' : plane.fuel < 38 ? '#ffb042' : '#7fd08a';
  drawBar(ctx, barX, clusterY + 64, barW, plane.fuel / 100, fuelColour, 'FUEL', plane.engineOn ? `${Math.round(plane.fuel)}%` : 'EMPTY');
  const hull = 100 - plane.damage;
  drawBar(ctx, barX, clusterY + 106, barW, hull / 100, hull < 45 ? '#ff6050' : '#8fc3e8', 'AIRFRAME', `${Math.round(hull)}%`);

  drawMinimap(ctx, width - 188, height - 212, 164, state, now);

  // Centre reticle and the target marker with its range.
  ctx.strokeStyle = 'rgba(246,231,200,0.65)';
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(width / 2, height * 0.44, 17, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(width / 2 - 30, height * 0.44); ctx.lineTo(width / 2 - 21, height * 0.44);
  ctx.moveTo(width / 2 + 21, height * 0.44); ctx.lineTo(width / 2 + 30, height * 0.44);
  ctx.stroke();
  if (state.camera) {
    const marker = project(state.camera, target.x, target.y, target.z);
    if (marker && marker.depth > 60) {
      const mx = clamp(marker.x, 60, width - 60);
      const my = clamp(marker.y, 130, height - 190);
      const offscreen = mx !== marker.x || my !== marker.y;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = AMBER; ctx.lineWidth = 2.6;
      ctx.strokeRect(-10, -10, 20, 20);
      ctx.restore();
      label(ctx, `${(targetDist / 1000).toFixed(1)} km`, mx, my + 26, 13, AMBER);
      if (offscreen) {
        const angle = Math.atan2(marker.y - my, marker.x - mx);
        ctx.fillStyle = AMBER;
        ctx.save();
        ctx.translate(mx + Math.cos(angle) * 24, my + Math.sin(angle) * 24);
        ctx.rotate(angle);
        ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -6); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }

  // Toast messages from the route card.
  if (state.mission.message && now < state.mission.messageUntil) {
    ctx.font = 'bold 21px Arial, sans-serif';
    const tw = Math.min(width - 80, ctx.measureText(state.mission.message).width + 52);
    panel(ctx, width / 2 - tw / 2, height * 0.175, tw, 48, 24);
    ctx.fillStyle = '#fff6e0';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(state.mission.message, width / 2, height * 0.175 + 25, tw - 36);
  }

  // Warnings, in the order a pilot should worry about them.
  const warnings = [];
  if (plane.stalled) warnings.push(['STALL — nose down, add power!', '#ff6050']);
  if (!plane.engineOn) warnings.push(['ENGINE OUT — glide for the strip!', '#ff6050']);
  else if (plane.fuel < 18) warnings.push(['LOW FUEL', '#ffb042']);
  if (plane.damage > 55) warnings.push(['AIRFRAME CRITICAL', '#ff6050']);
  if (state.mouseSteer) warnings.push(['MOUSE STEERING (M to release)', 'rgba(246,231,200,0.8)']);
  warnings.slice(0, 2).forEach(([text, colour], i) => {
    if (colour === '#ff6050' && Math.floor(now * 2.4) % 2 === 1 && i === 0) return; // blink
    ctx.font = 'bold 20px Arial, sans-serif';
    const tw = ctx.measureText(text).width + 44;
    panel(ctx, width / 2 - tw / 2, height * 0.70 + i * 46, tw, 40, 20);
    ctx.fillStyle = colour;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, width / 2, height * 0.70 + i * 46 + 21);
  });

  // Controls reminder, small at the very bottom centre.
  label(ctx, '↑↓ pitch · ←→ bank · Q/E rudder · Shift/Ctrl throttle · B mail · M mouse · P pause',
    width / 2, height - 15, 12.5, 'rgba(246,231,200,0.62)');
}

// ---------------------------------------------------------------------------
// Title, pause, and end-of-flight screens
// ---------------------------------------------------------------------------

function dim(ctx, width, height, alpha = 0.42) {
  ctx.fillStyle = `rgba(16,18,38,${alpha})`;
  ctx.fillRect(0, 0, width, height);
}

export function drawTitle(ctx, state, now) {
  const { width, height } = state.view;
  dim(ctx, width, height, 0.30);
  const cardW = Math.min(760, width - 60), cardH = 468;
  const x = width / 2 - cardW / 2, y = height / 2 - cardH / 2 - 8;
  panel(ctx, x, y, cardW, cardH, 22);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = AMBER;
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillText('✉  THE DAWN PATROL POSTAL SERVICE  ✉', width / 2, y + 42);
  ctx.fillStyle = '#fff6e0';
  ctx.font = 'bold 64px Georgia, serif';
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 10;
  ctx.fillText('Aurora Mail Run', width / 2, y + 102);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(246,231,200,0.92)';
  ctx.font = '19px Georgia, serif';
  const lines = [
    'Sunrise over Emberwick, and the mail will not wait.',
    'Thread the six glowing rings up the coast, drop a sack',
    'by parachute over each village, then grease the landing',
    'on the home strip before the tank runs dry.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, width / 2, y + 152 + i * 27));
  // Controls in two tidy columns.
  const controls = [
    ['↑ / W  ·  ↓ / S', 'pitch up / down'],
    ['← →  ·  A / D', 'bank left / right'],
    ['Q / E', 'rudder'],
    ['Shift / Ctrl', 'throttle up / down'],
    ['B or Space', 'drop the mail sack'],
    ['M', 'mouse steering'],
    ['C', 'camera distance'],
    ['P · R', 'pause · restart'],
  ];
  controls.forEach(([keys, what], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const cx = width / 2 + (col === 0 ? -cardW / 4 : cardW / 4);
    const cy = y + 286 + row * 30;
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.fillStyle = AMBER;
    ctx.textAlign = 'right';
    ctx.fillText(keys, cx + 18, cy);
    ctx.font = '15px Arial, sans-serif';
    ctx.fillStyle = 'rgba(246,231,200,0.9)';
    ctx.textAlign = 'left';
    ctx.fillText(what, cx + 30, cy);
  });
  ctx.textAlign = 'center';
  const pulse = 0.72 + Math.sin(now * 3) * 0.28;
  ctx.fillStyle = `rgba(255,214,140,${pulse})`;
  ctx.font = 'bold 23px Arial, sans-serif';
  ctx.fillText('Press ENTER or click to take off', width / 2, y + cardH - 38);
}

export function drawPaused(ctx, state) {
  const { width, height } = state.view;
  dim(ctx, width, height, 0.45);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff6e0';
  ctx.font = 'bold 54px Georgia, serif';
  ctx.fillText('Holding pattern', width / 2, height / 2 - 40);
  ctx.font = '19px Arial, sans-serif';
  ctx.fillStyle = 'rgba(246,231,200,0.9)';
  ctx.fillText('Paused — the dawn waits for no one, but it will wait for you.', width / 2, height / 2 + 8);
  ctx.fillText('P to resume · R to restart the run', width / 2, height / 2 + 44);
}

export function drawEndScreen(ctx, state) {
  const { width, height } = state.view;
  const end = state.end;
  dim(ctx, width, height, 0.48);
  const cardW = Math.min(680, width - 60), cardH = 452;
  const x = width / 2 - cardW / 2, y = height / 2 - cardH / 2;
  panel(ctx, x, y, cardW, cardH, 22);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = end.success ? '#8ff0c0' : '#ff9a86';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillText(end.success ? '✉  MAIL DELIVERED  ✉' : '✉  THE MORNING REPORT  ✉', width / 2, y + 40);
  ctx.fillStyle = '#fff6e0';
  ctx.font = 'bold 46px Georgia, serif';
  ctx.fillText(end.title, width / 2, y + 88);
  ctx.font = '18px Georgia, serif';
  ctx.fillStyle = 'rgba(246,231,200,0.92)';
  end.lines.forEach((line, i) => ctx.fillText(line, width / 2, y + 132 + i * 26));
  // The score ledger.
  const ledger = end.ledger;
  ledger.forEach(([what, points], i) => {
    const ly = y + 132 + end.lines.length * 26 + 18 + i * 27;
    ctx.font = '16px Arial, sans-serif';
    ctx.fillStyle = 'rgba(246,231,200,0.88)';
    ctx.textAlign = 'left';
    ctx.fillText(what, x + 90, ly);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText(points.toLocaleString('en-US'), x + cardW - 90, ly);
  });
  const totalY = y + 132 + end.lines.length * 26 + 18 + ledger.length * 27 + 8;
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(x + 90, totalY - 14); ctx.lineTo(x + cardW - 90, totalY - 14); ctx.stroke();
  ctx.font = 'bold 21px Arial, sans-serif';
  ctx.fillStyle = AMBER;
  ctx.textAlign = 'left';
  ctx.fillText('TOTAL', x + 90, totalY + 12);
  ctx.textAlign = 'right';
  ctx.fillText(end.total.toLocaleString('en-US'), x + cardW - 90, totalY + 12);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,214,140,0.95)';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText('Press R to fly the dawn run again', width / 2, y + cardH - 34);
}
