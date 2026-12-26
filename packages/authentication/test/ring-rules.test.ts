import { expect, it } from 'vitest';
import { AGAIN_MS, MOST_RINGS, nextRing, QUIET } from '../src/ring-rules';

it('rings for something new, again while nobody answers, and then gives up', () => {
  let state = QUIET;
  let rings = 0;
  for (let i = 0; i < 20; i++) {
    const [ring, next] = nextRing(state, ['a'], 1_000 + i * AGAIN_MS);
    state = next;
    if (ring) rings++;
  }
  expect(rings).toBe(MOST_RINGS);
  // One more order starts it over.
  expect(nextRing(state, ['a', 'b'], 9e9)).toEqual([true, { ids: ['a', 'b'], rings: 1, at: 9e9 }]);
});

it('stays quiet between rings, when one of two is answered, and when nothing waits', () => {
  const [, two] = nextRing(QUIET, ['a', 'b'], 1_000);
  const [ring, one] = nextRing(two, ['b'], 3_000);
  expect(ring).toBe(false);
  expect(one).toEqual({ ids: ['b'], rings: 1, at: 1_000 });
  expect(nextRing(one, [], 4_000)).toEqual([false, QUIET]);
});
