// A Mega Drive mod's files made from the player's own ROMs by a recipe (the Sonic 1 mods' tools/recipes.py): tiles taken from
// another game's art (Dragon Ball Z's LZSS, Toy Story's sprite frames, Sonic's Nemesis), recoloured, drawn from its sprite
// frames, filled, copied, and Nemesis-compressed again. The recipe is the release's; this is only the logic. No page code.
// ---- reading the games -------------------------------------------------------
const rd16 = (d, a) => (d[a] << 8) | d[a + 1];
const s8 = (b) => (b > 127 ? b - 256 : b);

// DBZ's own LZSS (tools/dbz_lzss.py): a little-endian size word, bit 15 = word mode
function dbzLzss(d, p) {
  const word = (d[p + 1] & 0x80) !== 0, unit = word ? 2 : 1;
  const size = (((d[p + 1] << 8) | d[p]) & 0x7fff) + 1;
  p += 2;
  const out = new Uint8Array(size * unit);
  let n = 0;                                   // units out
  while (n < size) {
    let bits;
    if (word) { const c = (d[p] << 8) | d[p + 1]; p += 2; bits = [...Array(16)].map((_, i) => (c >> (15 - i)) & 1); }
    else { const c = d[p++]; bits = [...Array(8)].map((_, i) => (c >> i) & 1); }
    for (const bit of bits) {
      if (n >= size) break;
      if (bit) { for (let k = 0; k < unit; k++) out[n * unit + k] = d[p++]; n++; continue; }
      const v = word ? (d[p] << 8) | d[p + 1] : d[p] | (d[p + 1] << 8);
      p += 2;
      const len = (v & 15) + 3, dist = v >> 4;
      for (let i = 0; i < len && n < size; i++, n++) {
        const s = n - dist;
        for (let k = 0; k < unit; k++) out[n * unit + k] = s >= 0 ? out[s * unit + k] : 0;
      }
    }
  }
  return out;
}

// Toy Story's sprite frames (tools/toystory.py): header, 6-byte pieces, tiles raw or run-length coded
function tsRle(d, cmd) {
  let n = 0;
  for (;; n++) { if (cmd + n >= d.length) throw new Error("rle"); if (!d[cmd + n]) break; }
  let lit = cmd + 2 * Math.floor((n + 2) / 2), p = cmd;
  const out = [];
  while (d[p]) {
    const b = d[p++];
    if (b & 0x80) for (let i = 0; i < 4 * (64 - ((b & 0x7f) >> 1)); i++) out.push(0);
    else { const k = 65 - (b & 0x7f); for (let i = 0; i < 4 * k && lit + i < d.length; i++) out.push(d[lit + i]); lit += 4 * k; }
  }
  return out;
}

function tsFrame(d, f) {
  const w0 = rd16(d, f), count = rd16(d, f + 2), size = rd16(d, f + 4);
  const pieces = [...Array(count)].map((_, i) => d.subarray(f + 6 + 6 * i, f + 12 + 6 * i));
  let tiles = d.slice(f + w0, f + w0 + size * 2);
  try { const packed = tsRle(d, f + w0); if (packed.length === size * 2) tiles = Uint8Array.from(packed); } catch (e) { /* raw */ }
  return { tiles, pieces };
}

// Sonic's Nemesis decompressor (tools/nemesis.py, after Sonic 1's own routine)
function nemDecode(d, p) {
  const header = rd16(d, p); p += 2;
  const xor = (header & 0x8000) !== 0;
  let rows = (header & 0x7fff) * 8;
  const words = new Uint16Array(256);
  let d0 = d[p++];
  while (d0 !== 0xff) {
    const marker = d0;
    for (;;) {
      d0 = d[p++];
      if (d0 >= 0x80) break;
      const len = d0 & 15, entry = (len << 8) | (d0 & 0x70) | (marker & 15), shift = 8 - len, code = d[p++];
      for (let k = 0; k < 1 << shift; k++) words[((code << shift) + k) & 0xff] = entry;
    }
  }
  let d5 = rd16(d, p); p += 2;
  let d6 = 16, row = 0, nib = 8, prev = 0;
  const out = [];
  const reload = () => { d5 = ((d5 << 8) | (p < d.length ? d[p] : 0)) & 0xffff; p++; };
  const put = (px) => {
    row = ((row << 4) | px) >>> 0;
    if (--nib === 0) {
      const w = xor ? (prev = (prev ^ row) >>> 0) : row;
      out.push(w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255);
      rows--; row = 0; nib = 8;
    }
    return rows > 0;
  };
  while (rows > 0) {
    const win = (d5 >> (d6 - 8)) & 0xff;
    let px, rep;
    if (win >= 0xfc) {
      d6 -= 6; if (d6 < 9) { d6 += 8; reload(); }
      d6 -= 7;
      const field = d5 >> d6;
      px = field & 15; rep = (field & 0x70) >> 4;
      if (d6 < 9) { d6 += 8; reload(); }
    } else {
      const e = words[win];
      d6 -= e >> 8; if (d6 < 9) { d6 += 8; reload(); }
      px = e & 15; rep = (e & 0xf0) >> 4;
    }
    for (let i = 0; i <= rep; i++) if (!put(px)) break;
  }
  return Uint8Array.from(out);
}

// Nemesis compressor (tools/nemesis_compress.py): the same choices, so the same bytes
function nemEncode(tiles) {
  const toks = [];
  const px = [];
  for (const b of tiles) px.push(b >> 4, b & 15);
  for (let i = 0; i < px.length;) {
    let run = 1;
    while (run < 8 && i + run < px.length && px[i + run] === px[i]) run++;
    toks.push((px[i] << 3) | (run - 1));     // symbol (value, repeat) as value*8 + repeat: sorts as the tuple does
    i += run;
  }
  const freq = new Map();
  for (const t of toks) freq.set(t, (freq.get(t) || 0) + 1);
  const firstMin = (keys) => { let best = null; for (const k of keys) if (best === null || freq.get(k) < freq.get(best)) best = k; return best; };
  // Huffman code lengths, at most 8 bits; the rarest symbol goes inline until they fit
  const coded = new Map(freq);
  let lengths;
  for (;;) {
    if (coded.size === 0) { lengths = new Map(); break; }
    if (coded.size === 1) { lengths = new Map([[[...coded.keys()][0], 1]]); break; }
    let heap = [...coded].map(([s, f], i) => ({ f, i, leaves: [s] }));
    const depth = new Map([...coded.keys()].map((s) => [s, 0]));
    let cnt = heap.length;
    const pop = () => {
      let k = 0;
      for (let j = 1; j < heap.length; j++) if (heap[j].f < heap[k].f || (heap[j].f === heap[k].f && heap[j].i < heap[k].i)) k = j;
      return heap.splice(k, 1)[0];
    };
    while (heap.length > 1) {
      const a = pop(), b = pop();
      for (const s of [...a.leaves, ...b.leaves]) depth.set(s, depth.get(s) + 1);
      heap.push({ f: a.f + b.f, i: cnt++, leaves: [...a.leaves, ...b.leaves] });
    }
    if (Math.max(...depth.values()) <= 8) { lengths = depth; break; }
    let rare = null;
    for (const k of coded.keys()) if (rare === null || coded.get(k) < coded.get(rare)) rare = k;
    coded.delete(rare);
  }
  // canonical codes, none reaching the inline escape (window >= 0xFC)
  let codes;
  for (;;) {
    const byLen = [...lengths].sort((x, y) => x[1] - y[1] || x[0] - y[0]);
    codes = new Map();
    let code = 0, prev = 0, ok = true;
    for (const [s, L] of byLen) {
      code <<= L - prev;
      while ((code + 1) << (8 - L) > 0xfc) { code++; if (code >= 1 << L) { ok = false; break; } }
      if (!ok) break;
      codes.set(s, [code, L]); code++; prev = L;
    }
    if (ok) break;
    lengths.delete(firstMin(lengths.keys()));
  }
  const out = [((tiles.length >> 5) >> 8) & 0x7f, (tiles.length >> 5) & 255];
  const byPix = new Map();
  for (const [s, [code, L]] of codes) {
    const v = s >> 3;
    if (!byPix.has(v)) byPix.set(v, []);
    byPix.get(v).push([s & 7, code, L]);
  }
  for (const v of [...byPix.keys()].sort((x, y) => x - y)) {
    out.push(0x80 | v);
    for (const [r, code, L] of byPix.get(v).sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2])) out.push((r << 4) | L, code);
  }
  out.push(0xff);
  let acc = 0, nb = 0;
  const put = (val, n) => {
    for (let i = n - 1; i >= 0; i--) {
      acc = (acc << 1) | ((val >> i) & 1);
      if (++nb === 8) { out.push(acc); acc = 0; nb = 0; }
    }
  };
  for (const t of toks) {
    const c = codes.get(t);
    if (c) put(c[0], c[1]);
    else { put(0b111111, 6); put(((t & 7) << 4) | (t >> 3), 7); }
  }
  if (nb) out.push((acc << (8 - nb)) & 255);
  return Uint8Array.from(out);
}

// ---- making the files built from DBZ and Toy Story (tools/recipes.py) ----------
function sourcesOf(roms) {
  const cache = new Map();
  const tiles = (key) => {
    if (!cache.has(key)) {
      const [kind, arg] = key.split(":");
      let out;
      if (kind === "dbz") {
        const parts = arg.split("+").map((a) => dbzLzss(roms.dbz, parseInt(a, 16)));
        out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
        let at = 0;
        for (const x of parts) { out.set(x, at); at += x.length; }
      } else if (kind === "ts") out = tsFrame(roms.toystory, parseInt(arg, 16)).tiles;
      else if (kind === "snem") out = nemDecode(roms.sonic, parseInt(arg, 16));
      else throw new Error(`unknown source ${key}`);
      cache.set(key, out);
    }
    return cache.get(key);
  };
  const canvas = (key) => {
    if (!cache.has(key)) {
      const [kind, ...args] = key.split(":");
      const px = new Map();
      const draw = (t, w, h, t0, x, y, xf, yf) => {
        for (let c = 0; c < w; c++) for (let r = 0; r < h; r++) for (let py = 0; py < 8; py++) for (let p = 0; p < 8; p++) {
          const b = t[(t0 + c * h + r) * 32 + py * 4 + (p >> 1)];
          const v = p % 2 === 0 ? b >> 4 : b & 15;
          if (!v) continue;
          const cc = xf ? w - 1 - c : c, rr = yf ? h - 1 - r : r;
          px.set(`${x + cc * 8 + (xf ? 7 - p : p)},${y + rr * 8 + (yf ? 7 - py : py)}`, v);
        }
      };
      if (kind === "dbzc") {
        const d = roms.dbz, t = tiles(`dbz:${args[0]}`), fr = parseInt(args[1], 16);
        for (let k = 0; k < rd16(d, fr); k++) {
          const a = fr + 2 + 6 * k, A = rd16(d, a), size = d[a + 5];
          draw(t, ((size >> 2) & 3) + 1, (size & 3) + 1, A & 0x7ff, s8(d[a + 2]), s8(d[a + 3]), (A >> 11) & 1, (A >> 12) & 1);
        }
      } else if (kind === "tsc") {
        const { tiles: t, pieces } = tsFrame(roms.toystory, parseInt(args[0], 16));
        for (const p of pieces) draw(t, ((p[0] >> 2) & 3) + 1, (p[0] & 3) + 1, p[1], p[2], p[3], 0, 0);
      } else throw new Error(`unknown canvas ${key}`);
      cache.set(key, px);
    }
    return cache.get(key);
  };
  return { tiles, canvas };
}

function replay(recipe, roms, src) {
  const out = new Uint8Array(recipe.size);
  const setNib = (i, v) => { const b = out[i >> 1]; out[i >> 1] = i % 2 === 0 ? (v << 4) | (b & 15) : (b & 0xf0) | v; };
  for (const op of recipe.ops) {
    if (op[0] === "tiles") {
      const [, at0, key, runs, m] = op, data = src.tiles(key);
      let at = at0;
      for (const [first, count] of runs)
        for (let t = first; t < first + count; t++, at++)
          for (let i = 0; i < 32; i++) { const b = data[t * 32 + i]; out[at * 32 + i] = (m[b >> 4] << 4) | m[b & 15]; }
    } else if (op[0] === "blit") {
      const [, key, m, bg, cells, clip, skipList] = op, px = src.canvas(key), skip = new Set(skipList);
      for (const [tile, x, y] of cells)
        for (let py = 0; py < 8; py++) for (let p = 0; p < 8; p++) {
          const i = tile * 64 + py * 8 + p;
          if (skip.has(i)) continue;
          const X = x + p, Y = y + py;
          const v = !clip || (clip[0] <= X && X < clip[2] && clip[1] <= Y && Y < clip[3]) ? px.get(`${X},${Y}`) || 0 : 0;
          if (v) setNib(i, m[v]);
          else if (bg !== null) setNib(i, bg);
        }
    } else if (op[0] === "fill") for (const i of op[2]) setNib(i, op[1]);
    else if (op[0] === "bytes") { const [, at, game, off, n] = op; out.set(roms[game].subarray(off, off + n), at); }
    else if (op[0] === "words") {
      const [, game, mask, pairs] = op;
      for (const [at, off] of pairs) { const w = rd16(roms[game], off) & mask; out[at] = w >> 8; out[at + 1] = w & 255; }
    } else if (op[0] === "lit") out.set(Uint8Array.from(op[2].match(/../g).map((h) => parseInt(h, 16))), op[1]);
    else throw new Error(`unknown recipe step ${op[0]}`);
  }
  return recipe.nem ? nemEncode(out) : out;
}

// the file a recipe makes ({size, nem, ops}) from games: {slot: ROM bytes}; what it reads from them is kept for the next
const made = new WeakMap();
export function mdTiles(games, recipe) {
  if (!made.has(games)) made.set(games, sourcesOf(games));
  return replay(recipe, games, made.get(games));
}
