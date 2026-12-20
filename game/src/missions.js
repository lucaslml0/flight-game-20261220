// missions.js — the morning's route card.
//
// Six checkpoint rings up the coast, two mail sacks to drop by parachute
// over the villages, then home to the strip. The rings glow amber when they
// are next, mint when threaded, and wait their turn in pale blue. Scoring
// rewards a clean centre-line pass, a sack that lands near the post-office
// flag, and a landing you would brag about at breakfast.

import { RUNWAY, TOWN, VILLAGE } from './terrain.js';

export const RINGS = [
  { x: -760, y: 385, z: 150, r: 62, label: 'Harbour Gate' },
  { x: 260, y: 470, z: 2350, r: 58, label: 'River Bend' },
  { x: 1180, y: 350, z: 4450, r: 56, label: 'Emberwick Approach' },
  { x: 520, y: 540, z: 7300, r: 60, label: 'High Pasture' },
  { x: -720, y: 370, z: 9450, r: 56, label: 'Lighthouse Turn' },
  { x: 430, y: 445, z: 12250, r: 58, label: 'Homeward Gate' },
];

// Each ring faces back down the route, so threading it means flying the line.
for (let i = 0; i < RINGS.length; i++) {
  const prev = i === 0 ? { x: -950, z: -2600 } : RINGS[i - 1];
  const next = i === RINGS.length - 1 ? { x: RUNWAY.x, z: RUNWAY.z } : RINGS[i + 1];
  RINGS[i].facing = Math.atan2(next.x - prev.x, next.z - prev.z);
}

export const DROPS = [
  { x: TOWN.x + 190, z: TOWN.z + 260, label: 'Emberwick post office', afterRing: 2 },
  { x: VILLAGE.x + 150, z: VILLAGE.z + 210, label: 'Saltmarsh jetty', afterRing: 4 },
];

export function createMission() {
  return {
    ringIndex: 0,
    ringsThreaded: 0,
    ringScores: [],
    drops: DROPS.map(() => ({ released: false, landed: false, score: 0, distance: null })),
    carrying: true,
    score: 0,
    message: '',
    messageUntil: 0,
    finished: false,
  };
}

/** What the pilot should be aiming at right now, for the HUD arrow. */
export function currentTarget(mission) {
  if (mission.ringIndex < RINGS.length) {
    const ring = RINGS[mission.ringIndex];
    return { x: ring.x, y: ring.y, z: ring.z, label: `Ring ${mission.ringIndex + 1} · ${ring.label}`, kind: 'ring' };
  }
  const pending = mission.drops.findIndex((d) => !d.landed);
  if (pending >= 0 && mission.carrying) {
    const drop = DROPS[pending];
    return { x: drop.x, y: 60, z: drop.z, label: `Mail drop · ${drop.label} (B)`, kind: 'drop' };
  }
  return { x: RUNWAY.x, y: 40, z: RUNWAY.z - RUNWAY.length / 2, label: 'Land on the home strip', kind: 'land' };
}

function say(mission, text, now, seconds = 3.2) {
  mission.message = text;
  mission.messageUntil = now + seconds;
}

/**
 * Check ring threading by plane-crossing: the aircraft must pass through the
 * ring's disc, not merely near it. `prev`/`now` are positions either side of
 * this frame. Returns an event object for sound/particles, or null.
 */
export function checkRingPass(mission, prev, pos, now) {
  if (mission.ringIndex >= RINGS.length) return null;
  const ring = RINGS[mission.ringIndex];
  const nx = Math.sin(ring.facing), nz = Math.cos(ring.facing);
  const sidePrev = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
  const sideNow = (pos.x - ring.x) * nx + (pos.z - ring.z) * nz;
  if (sidePrev === 0 || Math.sign(sidePrev) === Math.sign(sideNow)) {
    // Forgiving fallback: a slow, close pass through the hoop still counts.
    const d = Math.hypot(pos.x - ring.x, pos.y - ring.y, pos.z - ring.z);
    if (d > ring.r * 0.72) return null;
    return awardRing(mission, ring, d, now);
  }
  const t = sidePrev / (sidePrev - sideNow);
  const cx = prev.x + (pos.x - prev.x) * t;
  const cy = prev.y + (pos.y - prev.y) * t;
  const cz = prev.z + (pos.z - prev.z) * t;
  const offCentre = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  if (offCentre > ring.r) {
    if (offCentre < ring.r * 1.5) say(mission, 'So close — circle back through the ring!', now);
    return null;
  }
  return awardRing(mission, ring, offCentre, now);
}

function awardRing(mission, ring, offCentre, now) {
  const centred = Math.max(0, 1 - offCentre / ring.r);
  const points = Math.round(300 + 700 * centred * centred);
  mission.ringScores.push(points);
  mission.ringsThreaded += 1;
  mission.ringIndex += 1;
  mission.score += points;
  const praise = centred > 0.82 ? 'Dead centre!' : centred > 0.5 ? 'Clean through!' : 'Threaded it!';
  const next = mission.ringIndex < RINGS.length
    ? `Next: ${RINGS[mission.ringIndex].label}`
    : 'All rings done — bring her home';
  say(mission, `${praise} +${points} · ${next}`, now, 3.6);
  return { type: 'ring', x: ring.x, y: ring.y, z: ring.z, points };
}

/** Score a mail sack that has just touched down. */
export function scoreMailDrop(mission, index, x, z, now) {
  const drop = DROPS[index];
  const distance = Math.hypot(x - drop.x, z - drop.z);
  const points = Math.max(60, Math.round(900 - distance * 2.4));
  const record = mission.drops[index];
  record.landed = true;
  record.distance = Math.round(distance);
  record.score = points;
  mission.score += points;
  const verdict = distance < 70 ? 'Right by the flag!' : distance < 200 ? 'A short walk for the postman.' : 'The village will find it eventually.';
  say(mission, `Mail delivered to ${drop.label} — ${Math.round(distance)} m out. ${verdict} +${points}`, now, 4.2);
  return { type: 'drop', points, distance };
}

/**
 * Grade a touchdown. Returns { grade, points, notes } — the breakfast-table
 * verdict, from "greased it" down to "the strip will need re-rolling".
 */
export function gradeLanding({ verticalSpeed, speed, roll, centreOffset, headingError }) {
  let points = 1500;
  const notes = [];
  const sink = Math.abs(verticalSpeed);
  if (sink < 1.2) { notes.push('butter-smooth touchdown'); }
  else if (sink < 2.6) { points -= 180; notes.push('a firm arrival'); }
  else if (sink < 4.5) { points -= 520; notes.push('dropped in from a height'); }
  else { points -= 950; notes.push('the undercarriage felt that one'); }
  if (speed > 58) { points -= 260; notes.push('hot over the fence'); }
  else if (speed < 34) { points -= 140; notes.push('hanging on the prop'); }
  else notes.push('textbook approach speed');
  if (Math.abs(centreOffset) > 30) { points -= 240; notes.push('off the centreline'); }
  else if (Math.abs(centreOffset) < 10) notes.push('right on the centreline');
  if (Math.abs(roll) > 0.16) { points -= 200; notes.push('one wheel first'); }
  if (Math.abs(headingError) > 0.14) { points -= 220; notes.push('crabbing down the strip'); }
  points = Math.max(120, points);
  const grade = points >= 1350 ? 'GREASED IT' : points >= 1050 ? 'SMOOTH ARRIVAL'
    : points >= 700 ? 'SAFE AND SOUND' : 'ANY LANDING YOU WALK AWAY FROM';
  return { grade, points, notes };
}
