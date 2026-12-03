const RATE = 16_000;
const EIGHTH = Math.round((RATE * 60) / (112 * 2));

// Two passes through D minor, B-flat, C and A7, with a different turnaround.
const BASS = [50, 46, 48, 45, 50, 46, 48, 45];
const MELODY = [
  [69, 0, 72, 74, 0, 72, 69, 65],
  [65, 0, 69, 70, 0, 69, 65, 62],
  [67, 0, 72, 0, 76, 74, 72, 67],
  [64, 0, 67, 69, 0, 67, 61, 0],
  [74, 0, 77, 76, 74, 0, 72, 69],
  [70, 0, 74, 0, 77, 74, 72, 70],
  [72, 0, 76, 74, 72, 67, 0, 64],
  [69, 0, 67, 64, 61, 0, 64, 0],
];

function pluck(samples: Float32Array, start: number, ticks: number, pitch: number, level: number) {
  const length = Math.floor(ticks * EIGHTH);
  const radians = (2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12)) / RATE;
  for (let i = 0; i < length; i++) {
    const decay = 1 - i / length;
    const envelope = Math.min(i / 96, 1) * decay * decay;
    const phase = i * radians;
    samples[start + i] += level * envelope * (Math.sin(phase) + 0.19 * decay * Math.sin(2 * phase));
  }
}

export function dispatchLoop(audio: AudioContext) {
  const buffer = audio.createBuffer(1, MELODY.length * 8 * EIGHTH, RATE);
  const samples = buffer.getChannelData(0);
  for (const [bar, melody] of MELODY.entries()) {
    const start = bar * 8 * EIGHTH;
    const root = BASS[bar];
    pluck(samples, start, 0.38, 31, 0.06);
    pluck(samples, start + 4 * EIGHTH, 0.33, 31, 0.045);
    for (let step = 0; step < melody.length; step++) {
      const at = start + step * EIGHTH;
      if (step % 2 === 0) pluck(samples, at, 1.65, root + (step % 4 === 2 ? 7 : 0), 0.12);
      if (melody[step]) pluck(samples, at, 0.94, melody[step], 0.17);
    }
  }
  return buffer;
}
