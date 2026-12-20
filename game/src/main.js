// main.js — Aurora Mail Run: the dawn patrol, assembled.
//
// One canvas, one little red aeroplane, one coastline waking up. This file
// owns the state and the clock; the flying lives in aircraft.js, the world
// in terrain.js, the painting in render.js, the brass instruments in
// hud.js, the route card in missions.js, and the engine note in audio.js.
// Screenshot poses (?shot=cover|town|ring|landing) freeze honest moments
// of the same simulation for the entry's cover art.

import { buildScenery, groundHeight, RUNWAY } from './terrain.js';
import { createAircraft, updateFlight } from './aircraft.js';
import { createMission, checkRingPass, scoreMailDrop, gradeLanding, RINGS, DROPS } from './missions.js';
import { createInput, readControls, drainActions } from './input.js';
import { createAudio } from './audio.js';
import { drawWorld } from './render.js';
import { drawHud, drawTitle, drawPaused, drawEndScreen } from './hud.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(window.location.search);
const shotMode = params.get('shot');

const state = {
  view: { width: 1280, height: 720 },
  plane: createAircraft(),
  mission: createMission(),
  scenery: buildScenery(),
  particles: [],
  sacks: [],
  mode: 'title', // title | flying | paused | ended
  cameraMode: 'near',
  camera: null,
  mouseSteer: false,
  end: null,
  landedAt: null,
  landingGrade: null,
  stallBeepAt: 0,
  dropCooldownUntil: 0,
  time: 0,
};

const input = createInput(canvas);
const audio = createAudio();

function resize() {
  const dpr = Math.min(1.6, window.devicePixelRatio || 1);
  state.view.width = window.innerWidth;
  state.view.height = window.innerHeight;
  canvas.width = Math.round(state.view.width * dpr);
  canvas.height = Math.round(state.view.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function resetRun() {
  state.plane = createAircraft();
  state.mission = createMission();
  state.particles = [];
  state.sacks = [];
  state.end = null;
  state.landedAt = null;
  state.landingGrade = null;
  state.mode = 'flying';
}

function spawnParticle(x, y, z, vx, vy, vz, life, size, colour, alpha, grow = false) {
  if (state.particles.length > 900) state.particles.shift();
  state.particles.push({ x, y, z, vx, vy, vz, life, maxLife: life, size, colour, alpha, grow });
}

function ringBurst(ring) {
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const rx = Math.cos(ring.facing), rz = -Math.sin(ring.facing);
    spawnParticle(
      ring.x + Math.cos(a) * ring.r * rx, ring.y + Math.sin(a) * ring.r, ring.z + Math.cos(a) * ring.r * rz,
      Math.cos(a) * 14 * rx, Math.sin(a) * 14, Math.cos(a) * 14 * rz,
      1.1 + Math.random() * 0.5, 2.6, 'rgba(255,196,100,ALPHA)', 0.95);
  }
}

function dustCloud(x, y, z, count, colour = 'rgba(216,196,160,ALPHA)') {
  for (let i = 0; i < count; i++) {
    spawnParticle(x + (Math.random() - 0.5) * 22, y + Math.random() * 6, z + (Math.random() - 0.5) * 22,
      (Math.random() - 0.5) * 16, 3 + Math.random() * 8, (Math.random() - 0.5) * 16,
      1.4 + Math.random(), 5.5, colour, 0.5, true);
  }
}

function dropMail(now) {
  const plane = state.plane;
  const index = state.mission.drops.findIndex((d) => !d.released);
  if (index < 0 || now < state.dropCooldownUntil || plane.onGround) return;
  state.mission.drops[index].released = true;
  state.mission.carrying = state.mission.drops.some((d) => !d.released);
  state.dropCooldownUntil = now + 1.2;
  state.sacks.push({
    index, x: plane.x, y: plane.y - 6, z: plane.z,
    vx: Math.sin(plane.heading) * plane.speed * 0.92,
    vy: plane.verticalSpeed - 2,
    vz: Math.cos(plane.heading) * plane.speed * 0.92,
    age: 0, landed: false, seed: Math.random(),
  });
  state.mission.message = `Mail away for ${DROPS[index].label}!`;
  state.mission.messageUntil = now + 2.6;
  audio.dropWhistle();
}

function updateSacks(dt, now) {
  for (const sack of state.sacks) {
    if (sack.landed) continue;
    sack.age += dt;
    // The canopy opens after a heartbeat: forward speed bleeds off, the
    // descent settles to a gentle 6 m/s, and the dawn breeze takes her east.
    const open = Math.min(1, sack.age / 1.1);
    sack.vx += ((3.2 - sack.vx) * open * 1.6) * dt;
    sack.vz += ((0.8 - sack.vz) * open * 1.6) * dt;
    sack.vy += ((-6.2 - sack.vy) * open * 2.2 - (1 - open) * 9.8) * dt;
    sack.x += sack.vx * dt;
    sack.y += sack.vy * dt;
    sack.z += sack.vz * dt;
    const ground = groundHeight(sack.x, sack.z);
    if (sack.y <= ground + 2) {
      sack.y = ground + 2;
      sack.landed = true;
      const splash = ground < 2;
      dustCloud(sack.x, sack.y + 2, sack.z, splash ? 26 : 14,
        splash ? 'rgba(190,225,245,ALPHA)' : 'rgba(216,196,160,ALPHA)');
      scoreMailDrop(state.mission, sack.index, sack.x, sack.z, now);
      audio.delivered();
    }
  }
}

function finishRun(success, title, lines) {
  const mission = state.mission;
  const ringPoints = mission.ringScores.reduce((a, b) => a + b, 0);
  const dropPoints = mission.drops.reduce((a, d) => a + d.score, 0);
  const landingPoints = state.landingGrade ? state.landingGrade.points : 0;
  const fuelBonus = success ? Math.round(state.plane.fuel * 6) : 0;
  const ledger = [
    [`Checkpoint rings (${mission.ringsThreaded}/${RINGS.length})`, ringPoints],
    [`Mail delivered (${mission.drops.filter((d) => d.landed).length}/${DROPS.length})`, dropPoints],
  ];
  if (landingPoints) ledger.push([`Landing — ${state.landingGrade.grade.toLowerCase()}`, landingPoints]);
  if (fuelBonus) ledger.push(['Fuel to spare', fuelBonus]);
  const total = ringPoints + dropPoints + landingPoints + fuelBonus;
  mission.score = total;
  mission.finished = true;
  state.end = { success, title, lines, ledger, total };
  state.mode = 'ended';
  if (success) audio.fanfare(); else audio.thud();
  audio.silence();
}

function handleFlightEvent(event, now) {
  const plane = state.plane;
  if (!event) return;
  if (event === 'stall') audio.stallWarning();
  if (event === 'fuel-empty') {
    state.mission.message = 'The tank is dry — glide her home!';
    state.mission.messageUntil = now + 4;
  }
  if (event === 'scraped') {
    dustCloud(plane.x, plane.y - 8, plane.z, 42);
    audio.thud();
    state.mission.message = 'That was the scenery! Airframe damaged — climb away!';
    state.mission.messageUntil = now + 3.6;
  }
  if (event === 'landed') {
    const headingError = Math.atan2(Math.sin(plane.heading), Math.cos(plane.heading));
    state.landingGrade = gradeLanding({
      verticalSpeed: plane.verticalSpeed,
      speed: plane.speed,
      roll: plane.roll,
      centreOffset: plane.x - RUNWAY.x,
      headingError,
    });
    state.landedAt = now;
    dustCloud(plane.x, plane.y - 2, plane.z, 30, 'rgba(200,200,205,ALPHA)');
    audio.thud();
    if (state.mission.ringIndex >= RINGS.length) {
      state.mission.message = `${state.landingGrade.grade} — ${state.landingGrade.notes.join(', ')}.`;
    } else {
      state.mission.message = 'Down safe — but the route is not finished. Throttle up and take off again!';
    }
    state.mission.messageUntil = now + 5;
  }
  if (event === 'takeoff') {
    state.landedAt = null;
    state.landingGrade = null;
    state.mission.message = 'Airborne again — mind the rings!';
    state.mission.messageUntil = now + 2.6;
  }
  if (event === 'crashed') {
    dustCloud(plane.x, plane.y + 4, plane.z, 90, 'rgba(120,110,105,ALPHA)');
    dustCloud(plane.x, plane.y + 8, plane.z, 40, 'rgba(255,150,80,ALPHA)');
    const where = groundHeight(plane.x, plane.z) < 2 ? 'in the bay' : 'in a field';
    finishRun(false, 'A bent aeroplane', [
      `She came down ${where}, short of the home strip.`,
      'The mail is soggy, the pilot is sheepish, and',
      'Emberwick will have to wait for tomorrow\'s dawn.',
    ]);
  }
}

function update(dt, now) {
  const plane = state.plane;
  for (const action of drainActions(input)) {
    if (input.touched) audio.unlock();
    if (action === 'start' && state.mode === 'title') resetRun();
    else if (action === 'restart' && state.mode !== 'title') resetRun();
    else if (action === 'pause' && state.mode === 'flying') { state.mode = 'paused'; audio.silence(); }
    else if (action === 'pause' && state.mode === 'paused') state.mode = 'flying';
    else if (action === 'drop' && state.mode === 'flying') dropMail(now);
    else if (action === 'camera') state.cameraMode = state.cameraMode === 'near' ? 'far' : 'near';
    else if (action === 'mouse') {
      state.mouseSteer = input.mouseSteer;
      state.mission.message = input.mouseSteer ? 'Mouse steering on — point where you want to go.' : 'Mouse steering off — stick and rudder.';
      state.mission.messageUntil = now + 2.4;
    }
  }
  state.mouseSteer = input.mouseSteer;

  if (state.mode === 'paused' || state.mode === 'ended') return;

  let controls;
  if (state.mode === 'title') {
    // Demo flight behind the title card: a lazy S-turn up the coast.
    controls = {
      pitch: Math.max(-0.4, Math.min(0.4, (445 - plane.y) * 0.004)),
      roll: Math.max(-0.5, Math.min(0.5, -plane.heading * 1.1 + Math.sin(now * 0.17) * 0.18)),
      yaw: 0, throttle: 0,
    };
    if (plane.z > 9000) { plane.z = -2700; plane.x = -980; plane.heading = 0.06; }
  } else {
    controls = readControls(input);
  }

  const prev = { x: plane.x, y: plane.y, z: plane.z };
  const event = updateFlight(plane, controls, dt);
  if (state.mode === 'flying') {
    handleFlightEvent(event, now);
    const ringEvent = checkRingPass(state.mission, prev, plane, now);
    if (ringEvent) {
      ringBurst(RINGS[state.mission.ringIndex - 1]);
      audio.ringChime();
    }
    updateSacks(dt, now);
    if (plane.stalled && now - state.stallBeepAt > 0.9) {
      state.stallBeepAt = now;
      audio.stallWarning();
    }
    // Roll-out: once she has slowed on the strip with the route complete,
    // the morning is officially a success.
    if (plane.onGround && state.mission.ringIndex >= RINGS.length && state.landedAt !== null) {
      plane.speed = Math.max(0, plane.speed - dt * 7);
      if (plane.speed < 6 || now - state.landedAt > 6) {
        const delivered = state.mission.drops.filter((d) => d.landed).length;
        finishRun(true, state.landingGrade ? state.landingGrade.grade : 'Home for breakfast', [
          delivered === DROPS.length
            ? 'Every sack delivered, every ring threaded, and'
            : 'The rings are threaded and the strip is beneath you,',
          'the kettle is on at the clubhouse. Another dawn,',
          'another mail run — beautifully flown.',
        ]);
      }
    }
    if (plane.onGround && state.mission.ringIndex < RINGS.length) {
      plane.speed = Math.max(0, plane.speed - dt * (controls.throttle > 0 ? -6 : 5));
    }
    // Soft edges of the chart: a nudge and a word, never a wall.
    if (plane.x < -6500 || plane.x > 7600 || plane.z < -6500 || plane.z > 21500) {
      plane.heading += Math.sin(Math.atan2(-plane.x, 6500 - plane.z) - plane.heading) * dt * 0.7;
      if (now > state.mission.messageUntil) {
        state.mission.message = 'Off the edge of the chart — turning for home waters.';
        state.mission.messageUntil = now + 2.4;
      }
    }
    plane.y = Math.min(plane.y, 1750);
  }

  // Wingtip contrails in the cold dawn air, exhaust puffs, damage smoke.
  if (!plane.onGround && plane.speed > 34) {
    const rx = Math.cos(plane.heading), rz = -Math.sin(plane.heading);
    for (const side of [-1, 1]) {
      spawnParticle(
        plane.x + rx * side * 15, plane.y - 1, plane.z + rz * side * 15,
        -Math.sin(plane.heading) * 6, -0.6, -Math.cos(plane.heading) * 6,
        1.5, 2.2, 'rgba(255,240,224,ALPHA)', 0.34, true);
    }
  }
  if (plane.engineOn && Math.random() < 0.6) {
    spawnParticle(plane.x - Math.sin(plane.heading) * 8, plane.y - 3, plane.z - Math.cos(plane.heading) * 8,
      -Math.sin(plane.heading) * 14, -1.5, -Math.cos(plane.heading) * 14,
      0.7, 1.8, 'rgba(210,200,195,ALPHA)', 0.3, true);
  }
  if (plane.damage > 45 && Math.random() < 0.8) {
    spawnParticle(plane.x, plane.y + 2, plane.z, 0, 4, 0,
      1.6, 3.6, 'rgba(70,64,66,ALPHA)', 0.5, true);
  }
  for (const particle of state.particles) {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.z += particle.vz * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);

  audio.update(plane.throttle, plane.speed, plane.engineOn && state.mode === 'flying');
}

// ---------------------------------------------------------------------------
// Screenshot poses: frozen, honest moments from the route.
// ---------------------------------------------------------------------------

function seedContrail(plane, count = 46) {
  const rx = Math.cos(plane.heading), rz = -Math.sin(plane.heading);
  for (let i = 0; i < count; i++) {
    const back = 70 + i * 13;
    for (const side of [-1, 1]) {
      spawnParticle(
        plane.x - Math.sin(plane.heading) * back + rx * side * (15 + i * 0.35),
        plane.y - 1 - i * 0.32, plane.z - Math.cos(plane.heading) * back + rz * side * (15 + i * 0.35),
        0, 0, 0, 1.5 - i * 0.024, 2.2 + i * 0.12, 'rgba(255,240,224,ALPHA)', 0.34, true);
    }
  }
}

function poseForShot(name) {
  const plane = state.plane;
  const mission = state.mission;
  state.mode = 'flying';
  if (name === 'cover') {
    Object.assign(plane, { x: -1310, y: 404, z: -560, heading: 0.34, pitch: 0.045, roll: -0.14, speed: 59, throttle: 0.78, fuel: 93, flightTime: 74 });
    mission.message = 'Ring 1 · Harbour Gate — thread the amber hoop!';
    mission.messageUntil = 1e9;
  } else if (name === 'town') {
    Object.assign(plane, { x: 760, y: 268, z: 4080, heading: 0.42, pitch: -0.03, roll: 0.34, speed: 54, throttle: 0.66, fuel: 81, flightTime: 286 });
    mission.ringIndex = 2; mission.ringsThreaded = 2; mission.ringScores = [940, 870]; mission.score = 1810;
    mission.message = 'Low over Emberwick — windows lit, church bells below.';
    mission.messageUntil = 1e9;
  } else if (name === 'ring') {
    Object.assign(plane, { x: -806, y: 382, z: 9180, heading: 0.13, pitch: 0.02, roll: 0.30, speed: 57, throttle: 0.74, fuel: 64, flightTime: 512 });
    mission.ringIndex = 4; mission.ringsThreaded = 4; mission.ringScores = [940, 870, 1010, 760];
    mission.drops[0] = { released: true, landed: true, score: 812, distance: 37 };
    mission.score = 4392;
    mission.message = 'Lighthouse Turn — line her up…';
    mission.messageUntil = 1e9;
  } else if (name === 'landing') {
    Object.assign(plane, { x: 352, y: 152, z: 13620, heading: 0.11, pitch: -0.055, roll: 0.05, speed: 43, throttle: 0.34, fuel: 41, flightTime: 742, verticalSpeed: -2.4 });
    mission.ringIndex = RINGS.length; mission.ringsThreaded = RINGS.length;
    mission.ringScores = [940, 870, 1010, 760, 925, 880];
    mission.drops[0] = { released: true, landed: true, score: 812, distance: 37 };
    mission.drops[1] = { released: true, landed: true, score: 764, distance: 57 };
    mission.carrying = false;
    mission.score = 6961;
    mission.message = 'Final approach — runway 36, wind calm, kettle on.';
    mission.messageUntil = 1e9;
  }
  seedContrail(plane);
  if (name === 'ring') {
    const ring = RINGS[4];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      spawnParticle(ring.x + Math.cos(a) * ring.r * Math.cos(ring.facing), ring.y + Math.sin(a) * ring.r,
        ring.z - Math.cos(a) * ring.r * Math.sin(ring.facing), 0, 0, 0,
        0.9, 2.4, 'rgba(255,196,100,ALPHA)', 0.8);
    }
  }
}

let lastTimestamp = performance.now();
function frame(timestamp) {
  const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000 || 0.016);
  lastTimestamp = timestamp;
  state.time += dt;
  const now = shotMode ? 14.35 : state.time;
  if (!shotMode) update(dt, now);
  drawWorld(ctx, state, now);
  drawHud(ctx, state, now);
  if (!shotMode) {
    if (state.mode === 'title') drawTitle(ctx, state, now);
    else if (state.mode === 'paused') drawPaused(ctx, state);
    else if (state.mode === 'ended') drawEndScreen(ctx, state);
  }
  window.requestAnimationFrame(frame);
}

if (shotMode) poseForShot(shotMode);
window.__auroraMailRun = state; // a handle for curious pilots and test rigs
window.requestAnimationFrame(frame);
