/**
 * Deterministic seeded PRNG utilities. We use xoshiro128** because it is
 * small, has good statistical properties, and is easy to seed reproducibly
 * from a single 32-bit integer via splitmix32.
 *
 * The Python source uses numpy.random.default_rng; its output is not bit-
 * for-bit reproducible here, but with a given `seed` the TS GA is
 * deterministic across runs in the browser.
 */

export interface Rng {
  /** Uniform [0, 1). */
  next(): number;
  /** Standard normal via Box-Muller. */
  standardNormal(): number;
  /** Integer in [0, nExclusive). */
  int(nExclusive: number): number;
}

function splitmix32(seed: number): () => number {
  let s = seed | 0;
  return function () {
    s = (s + 0x9e3779b9) | 0;
    let t = s ^ (s >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return (t ^= t >>> 15) >>> 0;
  };
}

export function createRng(seed: number | null | undefined): Rng {
  // null/undefined => random seed from crypto if available.
  let resolvedSeed: number;
  if (seed === null || seed === undefined || seed < 0) {
    if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      globalThis.crypto.getRandomValues(buf);
      resolvedSeed = buf[0] | 0;
    } else {
      resolvedSeed = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) | 0);
    }
  } else {
    resolvedSeed = seed | 0;
  }

  const mixer = splitmix32(resolvedSeed === 0 ? 1 : resolvedSeed);
  let s0 = mixer();
  let s1 = mixer();
  let s2 = mixer();
  let s3 = mixer();
  if ((s0 | s1 | s2 | s3) === 0) {
    s0 = 1;
  }

  let hasSpare = false;
  let spare = 0;

  function rotl(x: number, k: number): number {
    return ((x << k) | (x >>> (32 - k))) >>> 0;
  }

  function next(): number {
    const result = (Math.imul(rotl(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0);
    const t = (s1 << 9) >>> 0;
    s2 = (s2 ^ s0) >>> 0;
    s3 = (s3 ^ s1) >>> 0;
    s1 = (s1 ^ s2) >>> 0;
    s0 = (s0 ^ s3) >>> 0;
    s2 = (s2 ^ t) >>> 0;
    s3 = rotl(s3, 11);
    return result / 0x100000000;
  }

  function standardNormal(): number {
    if (hasSpare) {
      hasSpare = false;
      return spare;
    }
    let u: number;
    let v: number;
    let r: number;
    do {
      u = next() * 2 - 1;
      v = next() * 2 - 1;
      r = u * u + v * v;
    } while (r === 0 || r >= 1);
    const factor = Math.sqrt((-2 * Math.log(r)) / r);
    spare = v * factor;
    hasSpare = true;
    return u * factor;
  }

  function int(nExclusive: number): number {
    if (nExclusive <= 0) return 0;
    return Math.min(nExclusive - 1, Math.floor(next() * nExclusive));
  }

  return { next, standardNormal, int };
}
