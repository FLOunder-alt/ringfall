// Keyboard, mouse and touch, reduced to one small state object.
const $ = (s) => document.querySelector(s);

export function createInput(canvas, isPlaying) {
  const keys = new Set();
  const input = {
    lookX: 0, lookY: 0, fire: false, clicked: false, aim: false,
    commands: [],          // one-off actions: 'slot0'..'slot5', 'next', 'prev', 'wall', ...
    touch: matchMedia('(pointer: coarse)').matches,
    stick: { x: 0, y: 0 },
    jumpHeld: false,

    move() {
      let x = this.stick.x, z = this.stick.y;
      if (keys.has('KeyW') || keys.has('ArrowUp')) z -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) z += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
      const len = Math.hypot(x, z);
      return len > 1 ? { x: x / len, z: z / len } : { x, z };
    },
    sprint() { return keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(this.stick.x, this.stick.y) > 0.92; },
    jump() { return keys.has('Space') || this.jumpHeld; },
    locked() { return this.touch || document.pointerLockElement === canvas; },
    lock() {
      if (!this.touch && document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {});
    },
    reset() {
      keys.clear();
      this.commands.length = 0;
      this.fire = this.clicked = this.aim = this.jumpHeld = false;
      this.stick.x = this.stick.y = 0;
      this.lookX = this.lookY = 0;
    },
  };

  const KEYMAP = { KeyQ: 'wall', KeyE: 'ramp', KeyF: 'floor', KeyT: 'mat', KeyR: 'reload', KeyG: 'drop', KeyX: 'pickup', KeyI: 'bag', Tab: 'bag', KeyM: 'map', Escape: 'close' };
  addEventListener('keydown', (e) => {
    if (!isPlaying()) return;
    if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (/^Digit[1-6]$/.test(e.code)) input.commands.push(`slot${Number(e.code.slice(5)) - 1}`);
    else if (KEYMAP[e.code]) input.commands.push(KEYMAP[e.code]);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => input.reset());

  canvas.addEventListener('mousedown', (e) => {
    if (!isPlaying() || input.touch) return;
    if (!input.locked()) return input.lock();
    if (e.button === 0) input.fire = input.clicked = true;
    if (e.button === 2) input.aim = true;
  });
  addEventListener('mouseup', (e) => {
    if (e.button === 0) input.fire = false;
    if (e.button === 2) input.aim = false;
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousemove', (e) => {
    if (isPlaying() && document.pointerLockElement === canvas) {
      input.lookX += e.movementX;
      input.lookY += e.movementY;
    }
  });
  addEventListener('wheel', (e) => {
    if (isPlaying()) input.commands.push(e.deltaY > 0 ? 'next' : 'prev');
  }, { passive: true });

  // Touch: left stick moves, dragging anywhere else looks around.
  const stick = $('#stick'), knob = stick.firstElementChild;
  let stickId = null, lookId = null, last = null;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    input.stick.x = x;
    input.stick.y = y;
    knob.style.transform = `translate(${x * 40}px, ${y * 40}px)`;
  };
  stick.addEventListener('pointerdown', (e) => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); moveStick(e); });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
  const endStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    input.stick.x = input.stick.y = 0;
    knob.style.transform = '';
  };
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || lookId !== null) return;
    lookId = e.pointerId;
    last = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId) return;
    input.lookX += (e.clientX - last[0]) * 2.2;
    input.lookY += (e.clientY - last[1]) * 2.2;
    last = [e.clientX, e.clientY];
  });
  const endLook = (e) => { if (e.pointerId === lookId) lookId = null; };
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);

  for (const b of document.querySelectorAll('#touch button')) {
    const hold = b.dataset.hold, tap = b.dataset.tap;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      if (hold === 'fire') input.fire = input.clicked = true;
      else if (hold === 'jump') input.jumpHeld = true;
      else if (tap === 'aim') input.aim = !input.aim;
      else input.commands.push(tap);
    });
    const release = () => {
      if (hold === 'fire') input.fire = false;
      if (hold === 'jump') input.jumpHeld = false;
    };
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
  }
  return input;
}
