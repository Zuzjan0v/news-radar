// Alert sounds synthesised with Web Audio: no audio files, nothing downloaded. Each lasts under a second.
export const sounds = [
  {id: 'chime', name: 'Колокольчик', hint: 'мягкий, два тона'},
  {id: 'double', name: 'Двойной сигнал', hint: 'короткий и заметный'},
  {id: 'terminal', name: 'Терминал', hint: 'три быстрых щелчка'},
  {id: 'drop', name: 'Капля', hint: 'тихий, спокойный'},
  {id: 'radar', name: 'Радар', hint: 'пинг с эхом'},
  {id: 'urgent', name: 'Срочно', hint: 'восходящий аккорд, громче остальных'}
];

function tone(ctx, out, {freq, to = null, type = 'sine', at = 0, dur = 0.2, gain = 0.5}) {
  const start = ctx.currentTime + at;
  const osc = ctx.createOscillator(), env = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + dur);
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(gain, start + 0.008); // fast attack without a click
  env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(env).connect(out);
  osc.start(start); osc.stop(start + dur + 0.02);
}

const recipes = {
  chime: (ctx, out) => { tone(ctx, out, {freq: 1318.5, dur: 0.9, gain: 0.45}); tone(ctx, out, {freq: 2637, dur: 0.5, gain: 0.08}); tone(ctx, out, {freq: 1760, at: 0.13, dur: 0.9, gain: 0.4}); },
  double: (ctx, out) => { tone(ctx, out, {freq: 880, type: 'triangle', dur: 0.1, gain: 0.6}); tone(ctx, out, {freq: 1175, type: 'triangle', at: 0.15, dur: 0.12, gain: 0.6}); },
  terminal: (ctx, out) => { for (const at of [0, 0.07, 0.14]) tone(ctx, out, {freq: 1500, type: 'square', at, dur: 0.03, gain: 0.18}); },
  drop: (ctx, out) => { tone(ctx, out, {freq: 1400, to: 480, dur: 0.22, gain: 0.5}); },
  radar: (ctx, out) => { tone(ctx, out, {freq: 1000, dur: 0.6, gain: 0.5}); tone(ctx, out, {freq: 1000, at: 0.28, dur: 0.45, gain: 0.18}); tone(ctx, out, {freq: 1000, at: 0.56, dur: 0.35, gain: 0.07}); },
  urgent: (ctx, out) => { [660, 880, 1100].forEach((freq, i) => tone(ctx, out, {freq, type: 'triangle', at: i * 0.08, dur: 0.42 - i * 0.08, gain: 0.55})); }
};

// volume: 0..1. The master level is kept low so even 100% is not startling.
export function playSound(ctx, id, volume = 0.6) {
  const recipe = recipes[id] || recipes.chime;
  const master = ctx.createGain();
  master.gain.value = Math.max(0, Math.min(1, volume)) * 0.35;
  master.connect(ctx.destination);
  recipe(ctx, master);
}
