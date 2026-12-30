// Random numbers of the tests, the same in every run: one step from one state to the next.
//   let seed = 7; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
// step visits all 2^31 states before it repeats, from any start (tests/random.test.js). `seed * 1103515245` without Math.imul does
// not: the product is not exact, and it repeats after 281 (seed 9) to about 17000 numbers.
// The generator is x -> x * 1103515245 + 12345 modulo 2^31, on the state with its upper half folded into the lower one, so that
// the low bits are as good as the high ones. The fold is its own inverse.
const fold = (x) => x ^ (x >>> 16);
export const step = (seed) => fold((Math.imul(fold(seed & 0x7fffffff), 1103515245) + 12345) & 0x7fffffff);
