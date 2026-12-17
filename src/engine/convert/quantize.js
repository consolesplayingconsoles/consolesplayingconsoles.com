// Pillow 12.2.0's median-cut quantizer, Image.quantize(colors) on an RGB image (libImaging Quant.c, QuantHash.c and
// QuantHeap.c), done step for step so the palette and the indices are Pillow's, byte for byte. No page code.

const MIN_LENGTH = 11;
const MAX_HASH_ENTRIES = 65536;
const UNIT = [0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0];

// PIXEL_HASH in uint32
const pixelHash = (r, g, b) => (Math.imul(r, 463) ^ Math.imul(g << 8, 10069) ^ Math.imul(b << 16, 64997)) >>> 0;

// _findPrime: its trial division never rejects, so this is the first start with an odd unit[start & 15]
function findPrime(start, dir) {
  while (start > 1 && !UNIT[start & 15]) start += dir;
  return start;
}

// the pixel hash table: keys are r | g << 8 | b << 16, compared by the hash of the colour shifted down by scale,
// so two colours with one hash are one entry; chains are kept in rising hash order
class PixelHash {
  constructor() { this.len = MIN_LENGTH; this.count = 0; this.scale = 0; this.t = new Array(MIN_LENGTH).fill(null); }
  hash(k) {
    const s = this.scale;
    return pixelHash((k & 255) >> s, ((k >> 8) & 255) >> s, ((k >> 16) & 255) >> s);
  }
  // walks key's chain: the node with its hash, or where a new node goes
  find(k) {
    const hv = this.hash(k), b = hv % this.len;
    let prev = null, cur = this.t[b];
    while (cur) {
      const ch = this.hash(cur.key);
      if (ch === hv) return { b, prev, cur, hit: true };
      if (ch > hv) break;
      prev = cur;
      cur = cur.next;
    }
    return { b, prev, cur, hit: false };
  }
  link(f, node) {
    node.next = f.cur;
    if (f.prev) f.prev.next = node; else this.t[f.b] = node;
    this.count++;
  }
  resize() {
    let n = this.len;
    if (this.count * 3 < this.len) n = findPrime(Math.floor(this.len / 2) - 1, -1);
    else if (this.len * 3 < this.count) n = findPrime(this.len * 2 + 1, 1);
    if (n < MIN_LENGTH) n = this.len;
    if (n !== this.len) this.rehash(n, false);
  }
  // moves every node, in bucket and chain order, into a new table; equal nodes add their counts or replace
  rehash(n, collide) {
    const old = this.t;
    this.t = new Array(n).fill(null);
    this.len = n;
    this.count = 0;
    for (let i = 0; i < old.length; i++) {
      for (let node = old[i], nn; node; node = nn) {
        nn = node.next;
        const f = this.find(node.key);
        if (f.hit) {
          f.cur.key = node.key;
          f.cur.val = collide ? (f.cur.val + node.val) >>> 0 : node.val;
        } else this.link(f, node);
      }
    }
  }
  // hashtable_insert_or_update_computed with the count functions
  countPixel(k) {
    const f = this.find(k);
    if (f.hit) { f.cur.val = (f.cur.val + 1) >>> 0; return; }
    this.link(f, { key: k, val: 1, next: null });
    this.resize();
  }
  // hashtable_insert
  insert(k, v) {
    const f = this.find(k);
    if (f.hit) { f.cur.val = v; return; }
    this.link(f, { key: k, val: v, next: null });
    this.resize();
  }
  lookup(k) {
    const f = this.find(k);
    return f.hit ? f.cur.val : undefined;
  }
}

// create_pixel_hash: counts every colour, coarsening the scale while there are more than 65536
function createPixelHash(keys) {
  const h = new PixelHash();
  for (let i = 0; i < keys.length; i++) {
    h.countPixel(keys[i]);
    while (h.count > MAX_HASH_ENTRIES) {
      h.scale++;
      h.rehash(h.len, true);
    }
  }
  return h;
}

// hash_to_list: one list entry per hash entry, pushed on the front of all three lists
function hashToList(h) {
  const hl = [null, null, null], s = h.scale;
  for (let x = 0; x < h.len; x++) {
    for (let n = h.t[x]; n; n = n.next) {
      const p = { v: [(n.key & 255) >> s, ((n.key >> 8) & 255) >> s, ((n.key >> 16) & 255) >> s],
        count: n.val | 0, flag: 0, next: [hl[0], hl[1], hl[2]], prev: [null, null, null] };
      for (let i = 0; i < 3; i++) {
        if (hl[i]) hl[i].prev[i] = p;
        hl[i] = p;
      }
    }
  }
  return hl;
}

// mergesort_pixels: falling order on axis i, equals taken from the second half first
function mergesort(head, i) {
  if (!head || !head.next[i]) {
    if (head) { head.next[i] = null; head.prev[i] = null; }
    return head;
  }
  let c = head, t = head;
  while (c && t) {
    c = c.next[i];
    t = t.next[i] ? t.next[i].next[i] : null;
  }
  if (c) {
    if (c.prev[i]) c.prev[i].next[i] = null;
    c.prev[i] = null;
  }
  let a = mergesort(head, i), b = mergesort(c, i), p = null;
  head = null;
  while (a && b) {
    if (a.v[i] > b.v[i]) { c = a; a = a.next[i]; } else { c = b; b = b.next[i]; }
    c.prev[i] = p;
    c.next[i] = null;
    if (p) p.next[i] = c;
    p = c;
    if (!head) head = c;
  }
  if (a) { c.next[i] = a; a.prev[i] = c; } else if (b) { c.next[i] = b; b.prev[i] = c; }
  return head;
}

// the box heap: 1-based, largest pixelCount on top
class Heap {
  constructor() { this.a = [null]; this.n = 0; }
  add(v) {
    let k = ++this.n;
    while (k !== 1) {
      if (v.pixelCount - this.a[k >> 1].pixelCount <= 0) break;
      this.a[k] = this.a[k >> 1];
      k >>= 1;
    }
    this.a[k] = v;
  }
  remove() {
    if (!this.n) return null;
    const r = this.a[1], v = this.a[this.n--];
    let k = 1;
    for (let l; k * 2 <= this.n; k = l) {
      l = k * 2;
      if (l < this.n && this.a[l].pixelCount - this.a[l + 1].pixelCount < 0) l++;
      if (v.pixelCount - this.a[l].pixelCount > 0) break;
      this.a[k] = this.a[l];
    }
    this.a[k] = v;
    return r;
  }
}

const newBox = (head, tail, pixelCount) => ({ l: null, r: null, head, tail, volume: -1, pixelCount });

function boxVolume(b) {
  if (b.volume >= 0) return b.volume;
  if (!b.head[0]) b.volume = 0;
  else b.volume = (b.head[0].v[0] - b.tail[0].v[0] + 1) * (b.head[1].v[1] - b.tail[1].v[1] + 1) *
    (b.head[2].v[2] - b.tail[2].v[2] + 1);
  return b.volume;
}

// splitlists: the left half takes entries until it holds over half the pixels, plus the rest of the split value
function splitLists(h, t, axis, pixelCount) {
  let n0 = 0, n1 = 0, nRight = 0, left = 0, c = h[axis];
  while (c) {
    left = (left + c.count) >>> 0;
    n0 = (n0 + c.count) >>> 0;
    c.flag = 0;
    c = c.next[axis];
    if (left * 2 > pixelCount) break;
  }
  if (c) {
    const sv = c.prev[axis].v[axis];
    for (; c; c = c.next[axis]) {
      if (sv !== c.v[axis]) break;
      c.flag = 0;
      n0 = (n0 + c.count) >>> 0;
    }
  }
  for (; c; c = c.next[axis]) {
    c.flag = 1;
    nRight++;
    n1 = (n1 + c.count) >>> 0;
  }
  if (!nRight) {
    const sv = t[axis].v[axis];
    for (c = t[axis]; c; c = c.prev[axis]) {
      if (sv !== c.v[axis]) break;
      c.flag = 1;
      nRight++;
      n0 = (n0 - c.count) >>> 0;
      n1 = (n1 + c.count) >>> 0;
    }
  }
  const nh = [[null, null, null], [null, null, null]], nt = [[null, null, null], [null, null, null]];
  for (let i = 0; i < 3; i++) {
    let l = null, r = null;
    for (let e = h[i], n; e; e = n) {
      n = e.next[i];
      if (e.flag) {
        if (r) r.next[i] = e; else nh[1][i] = e;
        e.prev[i] = r;
        r = e;
      } else {
        if (l) l.next[i] = e; else nh[0][i] = e;
        e.prev[i] = l;
        l = e;
      }
    }
    if (l) l.next[i] = null;
    if (r) r.next[i] = null;
    nt[0][i] = l;
    nt[1][i] = r;
  }
  return { nh, nt, counts: [n0, n1] };
}

// split: cut along the axis with the widest luminance-weighted range, the first of equals
function split(node) {
  const f = [(node.head[0].v[0] - node.tail[0].v[0]) * 77, (node.head[1].v[1] - node.tail[1].v[1]) * 150,
    (node.head[2].v[2] - node.tail[2].v[2]) * 29];
  let best = f[0], axis = 0;
  for (let i = 1; i < 3; i++) if (best < f[i]) { best = f[i]; axis = i; }
  const s = splitLists(node.head, node.tail, axis, node.pixelCount);
  node.l = newBox(s.nh[0], s.nt[0], s.counts[0]);
  node.r = newBox(s.nh[1], s.nt[1], s.counts[1]);
  node.head = [null, null, null];
  node.tail = [null, null, null];
}

// median_cut: colors - 1 splits of the most populated box, skipping boxes of one colour
function medianCut(hl, nPixels, colors) {
  const tl = hl.map((p, i) => { while (p && p.next[i]) p = p.next[i]; return p; });
  const root = newBox(hl.slice(), tl, nPixels), heap = new Heap();
  heap.add(root);
  let n = colors;
  outer: while (--n) {
    let node;
    do {
      node = heap.remove();
      if (!node) break outer;
    } while (boxVolume(node) === 1);
    split(node);
    heap.add(node.l);
    heap.add(node.r);
  }
  return root;
}

// annotate_hash_table: each leaf box with entries gets the next palette index, written into the pixel hash
function annotate(n, h, box) {
  if (n.l && n.r) return annotate(n.l, h, box) && annotate(n.r, h, box);
  if (n.l || n.r) return false;
  const s = h.scale;
  for (let p = n.head[0]; p; p = p.next[0]) {
    h.insert(((p.v[0] << s) & 255) | (((p.v[1] << s) & 255) << 8) | (((p.v[2] << s) & 255) << 16), box.n);
  }
  if (n.head[0]) box.n++;
  return true;
}

const dist = (pr, pg, pb, k) => {
  const r = (k & 255) - pr, g = ((k >> 8) & 255) - pg, b = ((k >> 16) & 255) - pb;
  return r * r + g * g + b * b;
};

// quantize(rgb, w, h, colors): Image.fromarray(rgb, "RGB").quantize(colors). palette holds 3 numbers per entry and
// can be shorter than colors * 3 when the image has fewer colours, as Pillow's getpalette() is; index is w * h bytes.
export function quantize(rgb, w, h, colors = 16) {
  if (colors < 1 || colors > 256) throw new Error("bad number of colors");
  const nPixels = w * h, keys = new Uint32Array(nPixels);
  for (let i = 0; i < nPixels; i++) keys[i] = rgb[i * 3] | (rgb[i * 3 + 1] << 8) | (rgb[i * 3 + 2] << 16);

  // 1-3: hash the colours, sort them three ways, cut the boxes
  const ht = createPixelHash(keys);
  const hl = hashToList(ht);
  if (!hl[0]) throw new Error("quantization error");
  for (let i = 0; i < 3; i++) hl[i] = mergesort(hl[i], i);
  const root = medianCut(hl, nPixels, colors);
  const box = { n: 0 };
  annotate(root, ht, box);
  const n = box.n;

  // compute_palette_from_median_cut: each box's average, rounded half up
  const sum = [new Uint32Array(n), new Uint32Array(n), new Uint32Array(n)], count = new Uint32Array(n);
  for (let i = 0; i < nPixels; i++) {
    const e = ht.lookup(keys[i]);
    if (e === undefined || e >= n) throw new Error("quantization error");
    sum[0][e] += keys[i] & 255;
    sum[1][e] += (keys[i] >> 8) & 255;
    sum[2][e] += (keys[i] >> 16) & 255;
    count[e]++;
  }
  const pal = [];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) pal.push(Math.trunc(0.5 + sum[c][i] / count[i]) & 255);

  // build_distance_tables: palette distances, and each row's indices by distance then index
  const avgDist = new Uint32Array(n * n), sortKey = new Uint32Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      const dr = pal[i * 3] - pal[j * 3], dg = pal[i * 3 + 1] - pal[j * 3 + 1], db = pal[i * 3 + 2] - pal[j * 3 + 2];
      avgDist[j * n + i] = avgDist[i * n + j] = dr * dr + dg * dg + db * db;
    }
  }
  for (let i = 0; i < n; i++) {
    const row = Array.from({ length: n }, (_, j) => j);
    row.sort((a, b) => avgDist[i * n + a] - avgDist[i * n + b] || a - b);
    sortKey.set(row, i * n);
  }

  // map_image_pixels_from_median_box: start at the pixel's box, search palette entries within twice its distance
  const index = new Uint8Array(nPixels), seen = new Map();
  for (let i = 0; i < nPixels; i++) {
    const k = keys[i], hit = seen.get(k);
    if (hit !== undefined) { index[i] = hit; continue; }
    const e = ht.lookup(k);
    if (e === undefined) throw new Error("quantization error");
    let best = e, bestDist = dist(pal[e * 3], pal[e * 3 + 1], pal[e * 3 + 2], k);
    const limit = (bestDist << 2) >>> 0;
    for (let j = 0; j < n; j++) {
      const idx = sortKey[e * n + j];
      if (avgDist[e * n + idx] > limit) break;
      const d = dist(pal[idx * 3], pal[idx * 3 + 1], pal[idx * 3 + 2], k);
      if (d < bestDist) { bestDist = d; best = idx; }
    }
    index[i] = best & 255;
    seen.set(k, best);
  }
  return { palette: pal, index };
}
