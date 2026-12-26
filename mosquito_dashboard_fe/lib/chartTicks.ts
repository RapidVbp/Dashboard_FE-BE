/** Round axis step (1 / 1.5 / 2 / 2.5 / 5 × 10^n, never below 1) for whole-number counts. */
export function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const n = raw / pow;
  const nice = n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  // Counts are whole numbers: never a fractional step (1.5 → 2, 2.5 → 3).
  return Math.max(1, Math.ceil(nice * pow));
}
