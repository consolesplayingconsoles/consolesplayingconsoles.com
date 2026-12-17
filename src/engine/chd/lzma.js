// LZMA (the raw stream a CHD block holds: lc 3, lp 0, pb 2, no header, the unpacked size known).
const TOP = 1 << 24;
const LIT = 0x300 * 8;
const probs = { isMatch: new Uint16Array(192), isRep: new Uint16Array(12), g0: new Uint16Array(12), g1: new Uint16Array(12), g2: new Uint16Array(12),
  rep0Long: new Uint16Array(192), lit: new Uint16Array(LIT), slot: new Uint16Array(4 * 64), spec: new Uint16Array(128), align: new Uint16Array(16),
  len: new Uint16Array(2 + 16 * 8 * 2 + 256), rep: new Uint16Array(2 + 16 * 8 * 2 + 256) };
const all = Object.values(probs);

export function lzma(src, pos, end, out, size) {
  for (const p of all) p.fill(1024);
  let range = -1 >>> 0, code = 0;
  pos++;
  for (let i = 0; i < 4; i++) code = ((code << 8) | src[pos++]) >>> 0;
  const bit = (p, i) => {
    const v = p[i], bound = (range >>> 11) * v;
    let b;
    if (code < bound) { range = bound; p[i] = v + ((2048 - v) >> 5); b = 0; }
    else { range -= bound; code -= bound; p[i] = v - (v >> 5); b = 1; }
    if (range < TOP) { range = (range << 8) >>> 0; code = ((code << 8) | src[pos++]) >>> 0; }
    return b;
  };
  const tree = (p, at, bits) => { let m = 1; for (let i = 0; i < bits; i++) m = (m << 1) | bit(p, at + m); return m - (1 << bits); };
  const back = (p, at, bits) => { let m = 1, s = 0; for (let i = 0; i < bits; i++) { const b = bit(p, at + m); m = (m << 1) | b; s |= b << i; } return s; };
  const length = (p, ps) => !bit(p, 0) ? tree(p, 2 + ps * 8, 3) : !bit(p, 1) ? 8 + tree(p, 130 + ps * 8, 3) : 16 + tree(p, 258, 8);
  let state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0, n = 0;
  while (n < size) {
    const ps = n & 3;
    if (!bit(probs.isMatch, state * 16 + ps)) {
      const at = 0x300 * ((n ? out[n - 1] : 0) >> 5);
      let m = 1;
      if (state >= 7) {
        let match = out[n - r0 - 1];
        do {
          const mb = (match >> 7) & 1;
          match <<= 1;
          const b = bit(probs.lit, at + ((1 + mb) << 8) + m);
          m = (m << 1) | b;
          if (mb !== b) break;
        } while (m < 256);
      }
      while (m < 256) m = (m << 1) | bit(probs.lit, at + m);
      out[n++] = m;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    let len;
    if (bit(probs.isRep, state)) {
      if (!bit(probs.g0, state)) {
        if (!bit(probs.rep0Long, state * 16 + ps)) { state = state < 7 ? 9 : 11; out[n] = out[n - r0 - 1]; n++; continue; }
      } else {
        let d;
        if (!bit(probs.g1, state)) d = r1;
        else { if (!bit(probs.g2, state)) d = r2; else { d = r3; r3 = r2; } r2 = r1; }
        r1 = r0; r0 = d;
      }
      len = length(probs.rep, ps);
      state = state < 7 ? 8 : 11;
    } else {
      r3 = r2; r2 = r1; r1 = r0;
      len = length(probs.len, ps);
      state = state < 7 ? 7 : 10;
      const slot = tree(probs.slot, Math.min(len, 3) * 64, 6);
      if (slot < 4) r0 = slot;
      else {
        const bits = (slot >> 1) - 1;
        r0 = (2 | (slot & 1)) << bits;
        if (slot < 14) r0 += back(probs.spec, r0 - slot, bits);
        else {
          let d = 0;
          for (let i = 0; i < bits - 4; i++) {
            range >>>= 1;
            if (code >= range) { code -= range; d = (d << 1) | 1; } else d <<= 1;
            if (range < TOP) { range = (range << 8) >>> 0; code = ((code << 8) | src[pos++]) >>> 0; }
          }
          r0 = (r0 + (d << 4) + back(probs.align, 0, 4)) >>> 0;
        }
      }
    }
    len += 2;
    if (r0 >= n || n + len > size || pos > end + 1) throw new Error("a damaged block (LZMA)");
    for (let from = n - r0 - 1; len--;) out[n++] = out[from++];
  }
}
