// Seeded RNG (mulberry32). The game state carries rngState so online play,
// offline simulation and tests all draw from one reproducible stream.

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Advance the state-carried stream by one draw. */
export function nextRand(state: { rngState: number }): number {
  state.rngState = (state.rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(state.rngState ^ (state.rngState >>> 15), 1 | state.rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randRange(state: { rngState: number }, min: number, max: number): number {
  return min + nextRand(state) * (max - min);
}

export function randPick<T>(state: { rngState: number }, arr: readonly T[]): T {
  return arr[Math.floor(nextRand(state) * arr.length)];
}
