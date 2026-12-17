// The Snake Way tools' plain maths (snake-way/tools/plain_math.py), the same operations in the same order: products and sums
// first to last, and exp, sin, cos, atan, atan2 and acos from + - * / and the square root only. No page code.
const PI = Math.PI, PIO2 = PI / 2;
const LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10, INV_LN2 = 1.44269504088896338700e+00;
const PIO2_HI = 1.57079632673412561417e+00, PIO2_LO = 6.07710050650619224932e-11, TWO_OVER_PI = 6.36619772367581382433e-01;

export function dot(a, b) {
  let s = a[0] * b[0];
  for (let k = 1; k < a.length; k++) s = s + a[k] * b[k];
  return s;
}
export const matvec = (R, v) => R.map((r) => dot(r, v));
export const tmatvec = (R, v) => R[0].map((_, i) => dot(R.map((r) => r[i]), v));
export const matmul = (A, B) => A.map((a) => B[0].map((_, j) => dot(a, B.map((b) => b[j]))));
export const norm = (v) => Math.sqrt(dot(v, v));
export function hypot(...cs) {
  let s = cs[0] * cs[0];
  for (let k = 1; k < cs.length; k++) s = s + cs[k] * cs[k];
  return Math.sqrt(s);
}
export function mean(points) {
  let s = [...points[0]];
  for (let i = 1; i < points.length; i++) s = s.map((a, k) => a + points[i][k]);
  return s.map((a) => a / points.length);
}

function ldexp(x, k) {                    // x * 2^k, in steps that stay exact
  while (k > 1000) { x *= 2 ** 1000; k -= 1000; }
  while (k < -1000) { x *= 2 ** -1000; k += 1000; }
  return x * 2 ** k;
}
export function exp(x) {
  const k = Math.floor(x * INV_LN2 + 0.5), r = (x - k * LN2_HI) - k * LN2_LO;
  let p = 1.0;
  for (let n = 13; n > 0; n--) p = 1.0 + r * p / n;
  return ldexp(p, k);
}
function sinCos(x) {
  const k = Math.floor(x * TWO_OVER_PI + 0.5), r = (x - k * PIO2_HI) - k * PIO2_LO, r2 = r * r;
  let s = 1.0, c = 1.0;
  for (let n = 17; n > 1; n -= 2) s = 1.0 - r2 * s / (n * (n - 1));
  s = r * s;
  for (let n = 16; n > 0; n -= 2) c = 1.0 - r2 * c / (n * (n - 1));
  return [((k % 4) + 4) % 4, s, c];
}
export function sin(x) { const [q, s, c] = sinCos(x); return [s, c, -s, -c][q]; }
export function cos(x) { const [q, s, c] = sinCos(x); return [c, -s, -c, s][q]; }
export function atan(x) {
  const ax = Math.abs(x), big = ax > 1.0;
  let t = big ? 1.0 / ax : ax;
  for (let i = 0; i < 2; i++) t = t / (1.0 + Math.sqrt(1.0 + t * t));
  const t2 = t * t;
  let p = 1.0 / 31;
  for (let n = 14; n >= 0; n--) p = 1.0 / (2 * n + 1) - t2 * p;
  let r = 4.0 * (t * p);
  if (big) r = PIO2 - r;
  return x < 0 ? -r : r;
}
export function atan2(y, x) {
  if (x === 0) return y > 0 ? PIO2 : y < 0 ? -PIO2 : 0.0;
  const q = atan(y / x);
  return x > 0 ? q : y >= 0 ? q + PI : q - PI;
}
export const acos = (x) => atan2(Math.sqrt((1.0 - x) * (1.0 + x)), x);
