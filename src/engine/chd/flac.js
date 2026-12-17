// FLAC frames of 16-bit stereo, as big-endian samples; returns where they end.
export function flac(src, pos, end, out, size) {
  let left = 0;                                   // bits still unread of src[pos - 1]
  const bits = (k) => { let v = 0; while (k) { if (!left) { v += 0; pos++; left = 8; } const t = Math.min(k, left); v = v * (1 << t) + ((src[pos - 1] >> (left - t)) & ((1 << t) - 1)); left -= t; k -= t; } return v; };
  const signed = (k) => { const v = bits(k); return v >= 2 ** (k - 1) ? v - 2 ** k : v; };
  const unary = () => { let q = 0; for (;;) { if (!left) { pos++; left = 8; if (pos > end) throw new Error("a damaged block (FLAC)"); }
    const rest = src[pos - 1] & ((1 << left) - 1); if (!rest) { q += left; left = 0; continue; } const z = left - (32 - Math.clz32(rest)); q += z; left -= z + 1; return q; } };
  const FIX = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]];
  let n = 0;
  while (n < size) {
    left = 0;
    if (bits(14) !== 0x3ffe) throw new Error("a damaged block (FLAC)");
    bits(2);
    const bs = bits(4), sr = bits(4), ch = bits(4); bits(4);
    let first = bits(8); while (first & 0x40 && first & 0x80) { bits(8); first = (first << 1) & 0xff; }
    const count = bs === 1 ? 192 : bs < 6 ? 576 << (bs - 2) : bs === 6 ? bits(8) + 1 : bs === 7 ? bits(16) + 1 : 256 << (bs - 8);
    if (sr === 12) bits(8); else if (sr > 12) bits(16);
    bits(8);
    const channel = (depth) => {
      const x = new Int32Array(count);
      bits(1);
      const type = bits(6); let waste = 0;
      if (bits(1)) waste = unary() + 1;
      depth -= waste;
      if (type === 0) x.fill(signed(depth));
      else if (type === 1) for (let i = 0; i < count; i++) x[i] = signed(depth);
      else {
        const order = type >= 32 ? type - 31 : type - 8;
        for (let i = 0; i < order; i++) x[i] = signed(depth);
        let coef = FIX[order], shift = 0;
        if (type >= 32) { const prec = bits(4) + 1; shift = signed(5); coef = []; for (let i = 0; i < order; i++) coef.push(signed(prec)); }
        const wide = bits(2) ? 5 : 4, parts = bits(4), each = count >> parts;
        let i = order;
        for (let p = 0; p < 1 << parts; p++) {
          const k = bits(wide), to = (p + 1) * each;
          if (k === (1 << wide) - 1) { const raw = bits(5); for (; i < to; i++) x[i] = raw ? signed(raw) : 0; }
          else for (; i < to; i++) { const v = unary() * (1 << k) + bits(k); x[i] = v & 1 ? -((v + 1) / 2) : v / 2; }
        }
        const div = 2 ** shift;
        for (i = order; i < count; i++) { let s = 0; for (let j = 0; j < order; j++) s += coef[j] * x[i - 1 - j]; x[i] += Math.floor(s / div); }
      }
      if (waste) for (let i = 0; i < count; i++) x[i] <<= waste;
      return x;
    };
    const a = channel(ch === 9 ? 17 : 16), b = channel(ch === 8 || ch === 10 ? 17 : 16);
    left = 0; pos += 2;
    for (let i = 0; i < count; i++) {
      let l = a[i], r = b[i];
      if (ch === 8) r = l - r; else if (ch === 9) l += r; else if (ch === 10) { const m = (l * 2) | (r & 1); l = (m + r) >> 1; r = (m - r) >> 1; }
      out[n++] = l >> 8; out[n++] = l; out[n++] = r >> 8; out[n++] = r;
    }
  }
  return pos;
}
