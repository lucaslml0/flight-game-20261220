// input.js — hands on the stick.
//
// Keyboard is the primary yoke: arrows or WASD for pitch and roll, Q/E for
// the rudder pedals, Shift/Ctrl (or +/-) for the throttle quadrant. Mouse
// steering is one M-press away for anyone who would rather point the nose
// where they want to go. Discrete actions (drop the mail, pause, restart)
// are queued so the game loop can consume them exactly once.

export function createInput(canvas) {
  const input = {
    keys: new Set(),
    actions: [],
    mouseSteer: false,
    mouseX: 0.5,
    mouseY: 0.5,
    touched: false,
  };
  const press = (action) => input.actions.push(action);

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
    if (event.repeat) return;
    input.keys.add(key);
    input.touched = true;
    if (key === 'b' || key === ' ') press('drop');
    if (key === 'p' || key === 'escape') press('pause');
    if (key === 'r') press('restart');
    if (key === 'm') { input.mouseSteer = !input.mouseSteer; press('mouse'); }
    if (key === 'enter') press('start');
    if (key === 'c') press('camera');
  });
  window.addEventListener('keyup', (event) => input.keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => input.keys.clear());

  canvas.addEventListener('pointermove', (event) => {
    input.mouseX = event.clientX / Math.max(1, window.innerWidth);
    input.mouseY = event.clientY / Math.max(1, window.innerHeight);
  });
  canvas.addEventListener('pointerdown', () => { input.touched = true; press('start'); });

  // A thumb-friendly fallback: left/right halves roll, top/bottom pitch,
  // a two-finger tap drops the mail. Crude, but it flies.
  canvas.addEventListener('touchmove', (event) => {
    event.preventDefault();
    const t = event.touches[0];
    if (!t) return;
    input.mouseSteer = true;
    input.mouseX = t.clientX / Math.max(1, window.innerWidth);
    input.mouseY = t.clientY / Math.max(1, window.innerHeight);
  }, { passive: false });
  canvas.addEventListener('touchstart', (event) => {
    input.touched = true;
    if (event.touches.length >= 2) press('drop');
    else press('start');
  }, { passive: true });

  return input;
}

/**
 * Collapse the raw keys into control deflections in [-1, 1]:
 * pitch +1 = nose up, roll +1 = bank right, yaw +1 = nose right.
 */
export function readControls(input) {
  const k = input.keys;
  let pitch = 0, roll = 0, yaw = 0, throttle = 0;
  if (k.has('arrowup') || k.has('w')) pitch += 1;
  if (k.has('arrowdown') || k.has('s')) pitch -= 1;
  if (k.has('arrowright') || k.has('d')) roll += 1;
  if (k.has('arrowleft') || k.has('a')) roll -= 1;
  if (k.has('e')) yaw += 1;
  if (k.has('q')) yaw -= 1;
  if (k.has('shift') || k.has('+') || k.has('=')) throttle += 1;
  if (k.has('control') || k.has('-') || k.has('_')) throttle -= 1;
  if (input.mouseSteer) {
    const dead = 0.045;
    const mx = input.mouseX - 0.5, my = input.mouseY - 0.5;
    if (Math.abs(mx) > dead) roll = Math.max(-1, Math.min(1, mx * 3.4));
    if (Math.abs(my) > dead) pitch = Math.max(-1, Math.min(1, -my * 3.0));
  }
  return { pitch, roll, yaw, throttle };
}

/** Take the queued one-shot actions, leaving the queue empty. */
export function drainActions(input) {
  const taken = input.actions.slice();
  input.actions.length = 0;
  return taken;
}
