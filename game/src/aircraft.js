// aircraft.js — the little red mail plane, her manners, and her portrait.
//
// Flight model, honestly simplified but with the right instincts: throttle
// makes thrust, drag and gravity argue about speed, banking turns you,
// pulling hard at low speed stalls the wing and the nose drops until the
// airflow comes back. Fuel burns, hard arrivals bend things, and an empty
// tank turns the morning into a glider exercise.

import { groundHeight, RUNWAY } from './terrain.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const STALL_SPEED = 29; // m/s, about 56 knots

export function createAircraft() {
  return {
    x: -980, y: 430, z: -2700,
    heading: 0.06, pitch: 0.02, roll: 0, slip: 0,
    speed: 56, verticalSpeed: 0,
    throttle: 0.72, fuel: 100, damage: 0,
    stalled: false, engineOn: true, onGround: false,
    buffet: 0, propAngle: 0, flightTime: 0,
  };
}

/**
 * Advance the flight model. `controls` are deflections in [-1, 1].
 * Returns an event string for the caller: 'landed', 'crashed', 'scraped',
 * 'fuel-empty', or null.
 */
export function updateFlight(plane, controls, dt) {
  let event = null;
  plane.flightTime += dt;
  plane.propAngle += dt * (plane.engineOn ? 26 + plane.throttle * 60 : 4);

  // Throttle quadrant moves at a human pace.
  plane.throttle = clamp(plane.throttle + controls.throttle * dt * 0.55, 0, 1);
  if (plane.fuel <= 0 && plane.engineOn) { plane.engineOn = false; event = 'fuel-empty'; }
  if (plane.engineOn) plane.fuel = Math.max(0, plane.fuel - dt * (0.05 + plane.throttle * 0.16));

  // Attitude: the stick commands rates, the airframe resists extremes.
  const authority = clamp(plane.speed / 46, 0.35, 1.15);
  plane.pitch = clamp(plane.pitch + controls.pitch * dt * 0.62 * authority, -0.62, 0.58);
  plane.roll = clamp(plane.roll + controls.roll * dt * 1.9 * authority, -1.25, 1.25);
  if (controls.roll === 0) plane.roll -= plane.roll * dt * 1.15; // dihedral self-levels
  if (controls.pitch === 0) plane.pitch += (-0.012 - plane.pitch) * dt * 0.10; // trimmed, near-level
  plane.slip = clamp(plane.slip + (controls.yaw * 0.24 - plane.slip) * dt * 3.2, -0.3, 0.3);

  // Stall: below the magic speed the wing gives up, buffet shakes the frame,
  // and the nose falls through until speed rebuilds.
  const wasStalled = plane.stalled;
  plane.stalled = plane.speed < STALL_SPEED && !plane.onGround;
  if (plane.stalled) {
    plane.pitch = clamp(plane.pitch - dt * 0.85, -0.62, 0.58);
    plane.buffet = Math.min(1, plane.buffet + dt * 3);
    if (!wasStalled) event = event || 'stall';
  } else {
    plane.buffet = Math.max(0, plane.buffet - dt * 2.4);
  }

  // Speed: thrust against drag, gravity lending or collecting.
  const thrust = plane.engineOn ? plane.throttle * 15.5 : 0;
  const drag = 0.0042 * plane.speed * plane.speed + Math.abs(plane.roll) * 1.1;
  const gravity = Math.sin(plane.pitch) * 9.81 * 0.82;
  plane.speed = clamp(plane.speed + (thrust - drag - gravity) * dt, 8, 118);

  // Turning is banking: the steeper the bank, the tighter the turn.
  const turnRate = Math.tan(clamp(plane.roll, -1.1, 1.1)) * 9.81 / Math.max(30, plane.speed) * 1.55;
  plane.heading += (turnRate + controls.yaw * 0.14) * dt;

  // Vertical: flight path from pitch, minus the sink when stalled or slow.
  const liftFactor = plane.stalled ? 0.25 : clamp((plane.speed - 18) / 26, 0.3, 1);
  plane.verticalSpeed = Math.sin(plane.pitch) * plane.speed * liftFactor
    - (plane.stalled ? 7.5 : 0) - Math.abs(plane.roll) * 1.4;

  const ground = groundHeight(plane.x, plane.z);
  if (plane.onGround) {
    // Rolling on the strip: steer gently, lift off when she is ready.
    plane.y = ground + 2.6;
    plane.verticalSpeed = 0;
    plane.pitch = clamp(plane.pitch, -0.02, 0.3);
    plane.roll -= plane.roll * dt * 4;
    if (plane.speed > 40 && controls.pitch > 0.25) { plane.onGround = false; event = 'takeoff'; }
    if (plane.speed < 3) plane.speed = Math.max(0, plane.speed - dt * 4);
  } else {
    plane.y += plane.verticalSpeed * dt;
  }
  const groundSpeed = plane.speed * Math.cos(plane.pitch);
  plane.x += (Math.sin(plane.heading) * groundSpeed + Math.cos(plane.heading) * plane.slip * plane.speed * 0.35) * dt;
  plane.z += (Math.cos(plane.heading) * groundSpeed - Math.sin(plane.heading) * plane.slip * plane.speed * 0.35) * dt;

  // Meeting the ground: a landing, a scrape, or the end of the story.
  const newGround = groundHeight(plane.x, plane.z);
  if (!plane.onGround && plane.y <= newGround + 2.6) {
    const onStrip = Math.abs(plane.x - RUNWAY.x) < RUNWAY.width / 2 + 14 &&
      Math.abs(plane.z - RUNWAY.z) < RUNWAY.length / 2 + 30;
    const gentle = plane.verticalSpeed > -5.2 && Math.abs(plane.roll) < 0.42 && plane.speed < 74;
    plane.y = newGround + 2.6;
    if (onStrip && gentle) {
      plane.onGround = true;
      event = 'landed';
    } else if (gentle && plane.verticalSpeed > -3.4 && newGround < 60) {
      // A field arrival: bounce, bend something, keep flying if she can.
      plane.damage = clamp(plane.damage + 26, 0, 100);
      plane.y = newGround + 16;
      plane.pitch = Math.max(plane.pitch, 0.12);
      plane.speed = Math.max(34, plane.speed * 0.82);
      event = plane.damage >= 100 ? 'crashed' : 'scraped';
    } else {
      plane.damage = 100;
      event = 'crashed';
    }
  }
  if (plane.damage >= 100 && event !== 'crashed') event = 'crashed';
  return event;
}

// ---------------------------------------------------------------------------
// The portrait: chase view, drawn big enough to fall in love with.
// ---------------------------------------------------------------------------

function wingGradient(ctx, x0, x1, lit) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, lit ? '#e4573d' : '#b23a28');
  g.addColorStop(0.55, lit ? '#f07a52' : '#c94a33');
  g.addColorStop(1, '#8f2c1e');
  return g;
}

/**
 * Draw the aircraft centred at (cx, cy), `span` pixels wingtip to wingtip.
 * Bank and pitch lean the whole portrait; nav lights blink; the propeller
 * is a translucent disc with two ghost blades; a mail sack rides underneath
 * while there is still mail aboard.
 */
export function drawAircraft(ctx, cx, cy, span, plane, now, carryingMail) {
  const s = span / 340;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.roll * 0.82 + plane.slip * 0.5);
  ctx.scale(s, s * (1 - Math.abs(plane.pitch) * 0.16));
  const pitchShift = plane.pitch * 26;
  const blink = (now % 1.4) < 0.12;
  const strobe = (now % 1.4) > 0.55 && (now % 1.4) < 0.64;

  // Soft shadow of the wings on nothing — a faint ambient occlusion smudge.
  ctx.fillStyle = 'rgba(20,16,40,0.16)';
  ctx.beginPath(); ctx.ellipse(0, 30, 168, 26, 0, 0, Math.PI * 2); ctx.fill();

  // Tailplane first (furthest from the chase camera's heart).
  ctx.fillStyle = wingGradient(ctx, -86, 86, false);
  ctx.beginPath();
  ctx.moveTo(-88, 46); ctx.lineTo(-30, 34); ctx.lineTo(30, 34); ctx.lineTo(88, 46);
  ctx.lineTo(80, 58); ctx.lineTo(-80, 58); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,24,14,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();

  // Main wing: swept, tapered, cream tips, aileron hinge lines.
  for (const side of [-1, 1]) {
    ctx.fillStyle = wingGradient(ctx, side * 18, side * 172, side > 0);
    ctx.beginPath();
    ctx.moveTo(side * 16, -14 + pitchShift * 0.2);
    ctx.lineTo(side * 168, 16);
    ctx.quadraticCurveTo(side * 176, 20, side * 170, 30);
    ctx.lineTo(side * 20, 30);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,24,14,0.6)'; ctx.lineWidth = 1.8; ctx.stroke();
    // Cream tip and aileron.
    ctx.fillStyle = '#f6e7c8';
    ctx.beginPath();
    ctx.moveTo(side * 138, 8); ctx.lineTo(side * 168, 16);
    ctx.quadraticCurveTo(side * 176, 20, side * 170, 30); ctx.lineTo(side * 140, 27);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,24,14,0.45)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(side * 92, 22); ctx.lineTo(side * 164, 26); ctx.stroke();
    // Wing struts down to the fuselage.
    ctx.strokeStyle = '#7c2a1c'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(side * 74, 24); ctx.lineTo(side * 15, 44); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 112, 25); ctx.lineTo(side * 16, 46); ctx.stroke();
  }

  // Fuselage: a tapered teardrop, sunlit from the east (right).
  const body = ctx.createLinearGradient(-30, 0, 30, 0);
  body.addColorStop(0, '#a93422');
  body.addColorStop(0.42, '#e4573d');
  body.addColorStop(0.72, '#f58a5e');
  body.addColorStop(1, '#c2432d');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -66 + pitchShift);
  ctx.quadraticCurveTo(27, -58 + pitchShift, 29, -18);
  ctx.quadraticCurveTo(28, 26, 13, 52);
  ctx.quadraticCurveTo(5, 66, 0, 68);
  ctx.quadraticCurveTo(-5, 66, -13, 52);
  ctx.quadraticCurveTo(-28, 26, -29, -18);
  ctx.quadraticCurveTo(-27, -58 + pitchShift, 0, -66 + pitchShift);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,24,14,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  // Cream cheatline sweeping back from the cowling.
  ctx.strokeStyle = '#f6e7c8'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-24, -6); ctx.quadraticCurveTo(-16, 30, -6, 56); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(24, -6); ctx.quadraticCurveTo(16, 30, 6, 56); ctx.stroke();

  // Vertical fin with the mail-service stripe and registration.
  ctx.fillStyle = '#c2432d';
  ctx.beginPath();
  ctx.moveTo(-4, 34); ctx.lineTo(0, -2); ctx.lineTo(7, 30); ctx.lineTo(6, 62); ctx.lineTo(-6, 62);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f6e7c8';
  ctx.fillRect(-4.5, 16, 10, 7);
  ctx.fillStyle = '#7c2a1c';
  ctx.font = 'bold 8.5px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('AM·1', 0.5, 52);

  // Canopy: dawn glass, and the pilot's silhouette inside it.
  const glass = ctx.createLinearGradient(-16, -48, 16, -6);
  glass.addColorStop(0, '#bfe3f2');
  glass.addColorStop(0.45, '#5d93b8');
  glass.addColorStop(1, '#2c4d6e');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(0, -50 + pitchShift * 0.7);
  ctx.quadraticCurveTo(17, -44 + pitchShift * 0.7, 16, -18);
  ctx.quadraticCurveTo(15, -4, 0, -2);
  ctx.quadraticCurveTo(-15, -4, -16, -18);
  ctx.quadraticCurveTo(-17, -44 + pitchShift * 0.7, 0, -50 + pitchShift * 0.7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,40,60,0.7)'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = 'rgba(38,28,34,0.88)';
  ctx.beginPath(); ctx.arc(0, -24 + pitchShift * 0.7, 7.2, 0, Math.PI * 2); ctx.fill(); // head
  ctx.beginPath(); ctx.ellipse(0, -9, 9.5, 7, 0, 0, Math.PI * 2); ctx.fill(); // shoulders
  ctx.strokeStyle = 'rgba(255,244,214,0.75)'; ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(-11, -42 + pitchShift * 0.7); ctx.quadraticCurveTo(-13, -24, -9, -12); ctx.stroke();

  // Cowling and the propeller: a shimmering disc, ghost blades, spinner.
  ctx.fillStyle = '#93301f';
  ctx.beginPath(); ctx.ellipse(0, -60 + pitchShift, 21, 12, 0, 0, Math.PI * 2); ctx.fill();
  if (plane.engineOn || plane.speed > 20) {
    ctx.save();
    ctx.translate(0, -64 + pitchShift);
    ctx.fillStyle = 'rgba(240,230,210,0.13)';
    ctx.beginPath(); ctx.ellipse(0, 0, 58, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(240,230,210,0.28)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 0, 58, 13, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.rotate(Math.sin(plane.propAngle) * 0.22);
    ctx.fillStyle = 'rgba(70,44,30,0.5)';
    ctx.beginPath(); ctx.ellipse(-30, 0, 28, 4.6, 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(30, 0, 28, 4.6, -0.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#f6e7c8';
  ctx.beginPath(); ctx.ellipse(0, -64 + pitchShift, 6.5, 8, 0, 0, Math.PI * 2); ctx.fill();

  // Fixed gear with cream spats, and the mail sack slung beneath.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#5e2418'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(side * 13, 30); ctx.lineTo(side * 24, 56); ctx.stroke();
    ctx.fillStyle = '#f0dfbc';
    ctx.beginPath(); ctx.ellipse(side * 25, 60, 8, 12, side * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2c2226';
    ctx.beginPath(); ctx.ellipse(side * 25, 67, 6.4, 5, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (carryingMail) {
    ctx.strokeStyle = '#6b4a2c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-7, 34); ctx.lineTo(-6, 46); ctx.moveTo(7, 34); ctx.lineTo(6, 46); ctx.stroke();
    const sack = ctx.createLinearGradient(-13, 44, 13, 44);
    sack.addColorStop(0, '#a97d4e'); sack.addColorStop(0.5, '#c99a63'); sack.addColorStop(1, '#8f683f');
    ctx.fillStyle = sack;
    ctx.beginPath();
    ctx.moveTo(-12, 46); ctx.quadraticCurveTo(0, 40, 12, 46);
    ctx.quadraticCurveTo(15, 62, 6, 68); ctx.quadraticCurveTo(0, 71, -6, 68);
    ctx.quadraticCurveTo(-15, 62, -12, 46); ctx.fill();
    ctx.strokeStyle = 'rgba(90,60,30,0.7)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#f6e7c8';
    ctx.font = 'bold 8px Georgia, serif';
    ctx.fillText('MAIL', 0, 59);
  }

  // Navigation lights: port red, starboard green, white strobe on the tail.
  const glow = (x, y, colour, r) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colour);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
  glow(-172, 24, blink ? 'rgba(255,70,60,0.95)' : 'rgba(255,70,60,0.4)', blink ? 26 : 13);
  glow(172, 24, blink ? 'rgba(70,255,140,0.95)' : 'rgba(70,255,140,0.4)', blink ? 26 : 13);
  if (strobe) glow(0, 66, 'rgba(255,255,255,0.95)', 30);
  ctx.fillStyle = '#ff5040'; ctx.beginPath(); ctx.arc(-172, 24, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#46ff8c'; ctx.beginPath(); ctx.arc(172, 24, 3.4, 0, Math.PI * 2); ctx.fill();

  ctx.restore();
}
