// The arithmetic the mods' Python build tools do, done the same way, so a file made here is the file the build made, byte
// for byte: Python's sum() (compensated since 3.12), math.hypot, float // and round(), min/max keeping the first of equals,
// and struct's little-endian packing. No page code.

// sum() of floats: Neumaier's compensated summation, as CPython does it.
export function psum(xs) {
  let f = 0, c = 0;
  for (const x of xs) {
    const t = f + x;
    c += Math.abs(f) >= Math.abs(x) ? (f - t) + x : (x - t) + f;
    f = t;
  }
  return c && Number.isFinite(c) ? f + c : f;
}

// a * b as two doubles whose sum is exact (Dekker)
function split(a) {
  const c = 134217729 * a, hi = c - (c - a);
  return [hi, a - hi];
}
function twoProd(a, b) {
  const p = a * b, [ah, al] = split(a), [bh, bl] = split(b);
  return [p, ((ah * bh - p) + ah * bl + al * bh) + al * bl];
}
function exponent(x) {           // frexp's exponent of a positive normal double
  const v = new DataView(new ArrayBuffer(8));
  v.setFloat64(0, x);
  return ((v.getUint16(0) >> 4) & 0x7ff) - 1022;
}

// math.hypot: CPython's vector_norm
export function hypot(...coords) {
  const v = coords.map(Math.abs);
  let max = 0;
  for (const x of v) if (x > max) max = x;
  if (max === 0 || v.length <= 1) return max;
  const scale = 2 ** -exponent(max);
  let csum = 1, frac1 = 0, frac2 = 0;
  const add = (hi, lo) => {
    const s = csum + hi;
    frac2 += hi - (s - csum);
    frac1 += lo;
    csum = s;
  };
  for (const x of v) add(...twoProd(x * scale, x * scale));
  let h = Math.sqrt(csum - 1 + (frac1 + frac2));
  add(...twoProd(-h, h));
  h += (csum - 1 + (frac1 + frac2)) / (2 * h);
  return h / scale;
}

// x // y for floats
export function floordiv(x, y) {
  let mod = x % y, div = (x - mod) / y;
  if (mod && (y < 0) !== (mod < 0)) div -= 1;
  if (!div) return 0;
  let f = Math.floor(div);
  if (div - f > 0.5) f += 1;
  return f;
}

const away = (x) => Math.sign(x) * Math.round(Math.abs(x));
// round(x): halves to even
export function round(x) {
  const r = away(x);
  return Math.abs(x - r) === 0.5 ? 2 * away(x / 2) : r;
}

// min() and max(): the first of equal values
export const min = (xs) => xs.reduce((m, x) => (x < m ? x : m));
export const max = (xs) => xs.reduce((m, x) => (x > m ? x : m));

// ---- bytes ----
const views = new WeakMap();
const view = (b) => {
  let v = views.get(b);
  if (!v) views.set(b, (v = new DataView(b.buffer, b.byteOffset, b.byteLength)));
  return v;
};
export const u8 = (b, o) => b[o];
export const u16 = (b, o) => view(b).getUint16(o, true);
export const i16 = (b, o) => view(b).getInt16(o, true);
export const u32 = (b, o) => view(b).getUint32(o, true);
export const i32 = (b, o) => view(b).getInt32(o, true);
export const f32 = (b, o) => view(b).getFloat32(o, true);
export const f32s = (b, o, n) => Array.from({ length: n }, (_, i) => f32(b, o + 4 * i));
export const text = (b, o, n) => {   // a NUL-ended name of at most n bytes, as latin1
  let s = "";
  for (let i = 0; i < n && b[o + i]; i++) s += String.fromCharCode(b[o + i]);
  return s;
};
export const same = (b, o, s) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
export const bits = (x) => { const v = new DataView(new ArrayBuffer(4)); v.setFloat32(0, x, true); return v.getUint32(0, true); };

// a growing little-endian buffer: struct.pack, one value at a time
export class Out {
  constructor() { this.b = new Uint8Array(4096); this.n = 0; this.v = new DataView(this.b.buffer); }
  room(k) {
    if (this.n + k <= this.b.length) return;
    const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k));
    b.set(this.b);
    this.b = b;
    this.v = new DataView(b.buffer);
  }
  put(k, f) { this.room(k); f(this.v, this.n); this.n += k; return this; }
  u8(...xs) { for (const x of xs) this.put(1, (v, n) => v.setUint8(n, x)); return this; }
  u16(...xs) { for (const x of xs) this.put(2, (v, n) => v.setUint16(n, x, true)); return this; }
  i16(...xs) { for (const x of xs) this.put(2, (v, n) => v.setInt16(n, x, true)); return this; }
  u32(...xs) { for (const x of xs) this.put(4, (v, n) => v.setUint32(n, x >>> 0, true)); return this; }
  i32(...xs) { for (const x of xs) this.put(4, (v, n) => v.setInt32(n, x, true)); return this; }
  f32(...xs) { for (const x of xs) this.put(4, (v, n) => v.setFloat32(n, x, true)); return this; }
  bytes(a) { this.room(a.length); this.b.set(a, this.n); this.n += a.length; return this; }
  zeros(k) { this.room(k); this.b.fill(0, this.n, this.n + k); this.n += k; return this; }
  align(k) { return this.zeros((k - (this.n % k)) % k); }
  get length() { return this.n; }
  done() { return this.b.slice(0, this.n); }
}
export const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
export const aligned = (b, k) => join(b, new Uint8Array((k - (b.length % k)) % k));

// round(x, n): the double's exact decimal value rounded to n places, halves to even, read back (CPython's dtoa way)
export function roundTo(x, n) {
  if (!Number.isFinite(x) || x === 0) return x;
  const neg = x < 0, a = Math.abs(x);
  if (a < 1e-10) return neg ? -0 : 0;
  const [ip, fp] = a.toFixed(100).split(".");
  let keep = BigInt(ip + fp.slice(0, n));
  const rest = fp.slice(n), tail = rest.slice(1).replace(/0+$/, "");
  if (rest[0] > "5" || (rest[0] === "5" && (tail || keep % 2n === 1n))) keep += 1n;
  const s = keep.toString().padStart(n + 1, "0");
  const r = Number(n ? s.slice(0, -n) + "." + s.slice(-n) : s);
  return neg ? -r : r;
}

// numpy's round(x, d): times 10^d, to the nearest integer (halves to even), divided back
export const npRound = (x, d) => round(x * 10 ** d) / 10 ** d;

// numpy's sum of a contiguous float array: pairwise, eight running sums under 128
export function pairwise(a, s = 0, n = a.length - s) {
  if (n < 8) {
    let r = 0;
    for (let i = 0; i < n; i++) r += a[s + i];
    return r;
  }
  if (n <= 128) {
    const r = [];
    for (let j = 0; j < 8; j++) r.push(a[s + j]);
    let i = 8;
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] += a[s + i + j];
    let res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
    for (; i < n; i++) res += a[s + i];
    return res;
  }
  let n2 = Math.floor(n / 2);
  n2 -= n2 % 8;
  return pairwise(a, s, n2) + pairwise(a, s + n2, n - n2);
}

// bisect.bisect_right
export function bisectRight(a, x) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (x < a[m]) hi = m; else lo = m + 1; }
  return lo;
}

// a tuple's comparison (sorted() of tuples)
export function cmpTuple(p, q) {
  for (let i = 0; i < Math.min(p.length, q.length); i++) if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  return p.length - q.length;
}
