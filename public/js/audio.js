// Tiny synthesised sound effects, so there are no audio files to host.
let ctx = null;
let noise = null;

export function unlockAudio() {
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
}

function burst(volume, length, cutoff) {
  const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  src.buffer = noise;
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(0, Math.random() * 0.5, length);
}

function tone(volume, from, to, length, type = 'square') {
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + length);
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + length);
}

export function play(name, distance = 0) {
  if (!ctx) return;
  const v = Math.max(0, 1 - distance / 90);
  if (!v) return;
  if (name === 'shot1') burst(0.25 * v, 0.12, 2600);
  else if (name === 'shot2') burst(0.45 * v, 0.28, 1400);
  else if (name === 'shot3') burst(0.45 * v, 0.45, 3200);
  else if (name === 'light') burst(0.16 * v, 0.08, 3400);
  else if (name === 'rocket') { burst(0.35 * v, 0.6, 900); tone(0.1 * v, 420, 110, 0.5, 'sawtooth'); }
  else if (name === 'boom') { burst(0.7 * v, 0.8, 500); tone(0.25 * v, 110, 35, 0.6, 'sine'); }
  else if (name === 'pickup') tone(0.07, 440, 880, 0.09, 'sine');
  else if (name === 'swing') burst(0.12 * v, 0.1, 700);
  else if (name === 'build') tone(0.12 * v, 180, 90, 0.12, 'triangle');
  else if (name === 'break') burst(0.3 * v, 0.25, 600);
  else if (name === 'hit') tone(0.08, 900, 700, 0.07);
  else if (name === 'hurt') tone(0.15, 200, 90, 0.18, 'sawtooth');
  else if (name === 'pad') tone(0.12, 180, 900, 0.35, 'sine');
  else if (name === 'loot') { tone(0.08, 520, 1040, 0.18); tone(0.05, 780, 1560, 0.3, 'sine'); }
  else if (name === 'out') tone(0.12, 660, 220, 0.35, 'triangle');
}
