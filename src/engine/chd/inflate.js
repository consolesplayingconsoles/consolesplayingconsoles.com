// Deflate, unpacked into `out`.
const LB = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258], LX = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
const DB = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577], DX = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
const ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
function tree(lens) {
  const count = new Uint16Array(16), at = new Uint16Array(16), symbol = new Uint16Array(lens.length);
  for (const l of lens) count[l]++;
  count[0] = 0;
  for (let i = 1; i < 16; i++) at[i] = at[i - 1] + count[i - 1];
  lens.forEach((l, i) => { if (l) symbol[at[l]++] = i; });
  return { count, symbol };
}
const FIXED = [tree(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), tree(Array(30).fill(5))];
export function inflate(src, pos, end, out, size) {
  let hold = 0, have = 0, n = 0, last;
  const bits = (k) => { while (have < k) { hold |= src[pos++] << have; have += 8; } const v = hold & ((1 << k) - 1); hold >>>= k; have -= k; return v; };
  const sym = ({ count, symbol }) => {
    let code = 0, first = 0, index = 0;
    for (let l = 1; l < 16; l++) { code |= bits(1); const c = count[l]; if (code - c < first) return symbol[index + code - first]; index += c; first = (first + c) << 1; code <<= 1; }
    throw new Error("a damaged block (deflate)");
  };
  do {
    last = bits(1);
    const type = bits(2);
    if (type === 0) { hold = have = 0; const len = src[pos] | src[pos + 1] << 8; pos += 4; out.set(src.subarray(pos, pos + len), n); n += len; pos += len; continue; }
    let [lit, dist] = FIXED;
    if (type === 2) {
      const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = Array(19).fill(0), lens = [];
      for (let i = 0; i < nc; i++) cl[ORDER[i]] = bits(3);
      const t = tree(cl);
      while (lens.length < nl + nd) {
        const s = sym(t);
        if (s < 16) lens.push(s);
        else { const v = s === 16 ? lens.at(-1) : 0; for (let r = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); r--;) lens.push(v); }
      }
      lit = tree(lens.slice(0, nl)); dist = tree(lens.slice(nl));
    }
    for (;;) {
      const s = sym(lit);
      if (s < 256) { out[n++] = s; continue; }
      if (s === 256) break;
      let len = LB[s - 257] + bits(LX[s - 257]);
      const d = sym(dist), off = DB[d] + bits(DX[d]);
      if (off > n || n + len > size || pos > end + 4) throw new Error("a damaged block (deflate)");
      while (len--) { out[n] = out[n - off]; n++; }
    }
  } while (!last);
  if (n !== size) throw new Error("a damaged block (deflate)");
}
