import { computeRowCft } from './ConversionOrdersPage';
import * as fc from 'fast-check';

/**
 * Property 1: CFT Formula Correctness
 * Validates: Requirements 4.1, 4.2, 4.3
 */
describe('computeRowCft – Property 1: CFT Formula Correctness', () => {
  const positiveDim = fc.double({ min: 0.1, max: 99999, noNaN: true, noDefaultInfinity: true });

  it('matches the reference formula for any positive L, W, T and non-negative integer qty', () => {
    fc.assert(
      fc.property(
        positiveDim,
        positiveDim,
        positiveDim,
        fc.nat({ max: 10000 }),
        (L, W, T, qty) => {
          const result = computeRowCft(L, W, T, qty);
          const expected = Math.round(((L / 304.8) * (W / 304.8) * (T / 304.8)) * qty * 10000) / 10000;
          expect(result).toBe(expected);
        }
      ),
      { numRuns: 500 }
    );
  });

  it('returns 0 when qty is 0 regardless of dimensions', () => {
    fc.assert(
      fc.property(
        positiveDim,
        positiveDim,
        positiveDim,
        (L, W, T) => {
          expect(computeRowCft(L, W, T, 0)).toBe(0);
        }
      ),
      { numRuns: 200 }
    );
  });

  it('result is always non-negative for positive dimensions and non-negative qty', () => {
    fc.assert(
      fc.property(
        positiveDim,
        positiveDim,
        positiveDim,
        fc.nat({ max: 10000 }),
        (L, W, T, qty) => {
          expect(computeRowCft(L, W, T, qty)).toBeGreaterThanOrEqual(0);
        }
      ),
      { numRuns: 500 }
    );
  });
});
