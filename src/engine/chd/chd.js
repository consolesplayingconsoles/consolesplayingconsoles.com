// A disc as a CHD (MAME's compressed disc image, version 5): its tracks read like the files of a GDI, and a copy of it with
// some sectors changed. Only the blocks that are asked for are unpacked. No page code.
import { lzma } from "./lzma.js";
import { inflate } from "./inflate.js";
import { flac } from "./flac.js";

const FRAME = 2448, RAW = 2352, SUB = 96, NONE = 4, SELF = 5;
const sha1 = async (b) => new Uint8Array(await crypto.subtle.digest("SHA-1", b));
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const bytes = async (b) => new Uint8Array(await b.arrayBuffer());
const u48 = (v, p) => v.getUint16(p) * 2 ** 32 + v.getUint32(p + 2);
const u64 = (v, p) => v.getUint32(p) * 2 ** 32 + v.getUint32(p + 4);
const crcT = new Uint16Array(256).map((_, i) => { let c = i << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? c << 1 ^ 0x1021 : c << 1; return c; });
const crc16 = (b) => { let c = 0xffff; for (let i = 0; i < b.length; i++) c = (c << 8 & 0xff00) ^ crcT[(c >> 8) ^ b[i]]; return c; };

// P and Q parity, which a CHD leaves out when it can be worked out again
const mul2 = new Uint8Array(256), div3 = new Uint8Array(256);
for (let i = 0; i < 256; i++) { const d = i << 1 ^ (i & 128 ? 0x11d : 0); mul2[i] = d; div3[i ^ d] = i; }
function parity(s, o, majors, minors, step, next, at) {
  const size = majors * minors, two = s[o + 15] === 2;
  for (let m = 0; m < majors; m++) {
    let i = (m >> 1) * step + (m & 1), a = 0, b = 0;
    for (let k = 0; k < minors; k++) { const x = two && i < 4 ? 0 : s[o + 12 + i]; i += next; if (i >= size) i -= size; a = mul2[a ^ x]; b ^= x; }
    a = div3[mul2[a] ^ b]; s[o + at + m] = a; s[o + at + m + majors] = a ^ b;
  }
}
const SYNC = [0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0];

export async function openChd(file) {
  const head = await bytes(file.slice(0, 124)), v = new DataView(head.buffer);
  if (new TextDecoder().decode(head.subarray(0, 8)) !== "MComprHD") return null;
  if (v.getUint32(12) !== 5) throw new Error("an old CHD (version " + v.getUint32(12) + ")");
  const codecs = [16, 20, 24, 28].map((p) => new TextDecoder().decode(head.subarray(p, p + 4)));
  const logical = u64(v, 32), mapAt = u64(v, 40), hunkBytes = v.getUint32(56), unit = v.getUint32(60), frames = hunkBytes / FRAME;
  if (unit !== FRAME || !codecs[0].startsWith("cd")) throw new Error("not a CHD of a CD or GD-ROM");
  if (head.subarray(104, 124).some(Boolean)) throw new Error("a CHD that needs another CHD");
  const count = Math.ceil(logical / hunkBytes);
  // what it says of itself
  const meta = [];
  for (let at = u64(v, 48); at;) {
    const h = await bytes(file.slice(at, at + 16)), m = new DataView(h.buffer), len = m.getUint32(4) & 0xffffff;
    meta.push({ tag: h.slice(0, 4), flags: h[4], data: await bytes(file.slice(at + 16, at + 16 + len)) });
    at = u64(m, 8);
  }
  const tracks = []; let begin = 0;
  for (const m of meta) {
    const t = new TextDecoder().decode(m.data), f = (k) => t.match(new RegExp(`\\b${k}:(\\w+)`))?.[1];
    if (!f("TRACK")) continue;
    const n = +f("FRAMES"); tracks.push({ number: +f("TRACK"), type: f("TYPE"), begin, frames: n, pad: +(f("PAD") ?? 0) }); begin += Math.ceil(n / 4) * 4;
  }
  // the map: each block's kind, length, place and checksum
  const mh = await bytes(file.slice(mapAt, mapAt + 16)), mv = new DataView(mh.buffer), src = await bytes(file.slice(mapAt + 16, mapAt + 16 + mv.getUint32(0)));
  let p = 0, hold = 0, have = 0;
  const bits = (k) => { let r = 0; while (k) { if (!have) { hold = src[p++]; have = 8; } const t = Math.min(k, have); r = r * (1 << t) + (hold >> have - t & (1 << t) - 1); have -= t; k -= t; } return r; };
  const lens = [];
  while (lens.length < 16) { const b = bits(4); if (b !== 1) lens.push(b); else { const c = bits(4); if (c === 1) lens.push(1); else for (let r = bits(4) + 3; r--;) lens.push(c); } }
  const codes = new Map(); let code = 0;
  for (let l = 32; l > 0; l--) { for (let i = 0; i < 16; i++) if (lens[i] === l) codes.set(l * 65536 + code++, i); code >>= 1; }
  const sym = () => { let c = 0; for (let l = 1; l <= 8; l++) { c = c << 1 | bits(1); const s = codes.get(l * 65536 + c); if (s !== undefined) return s; } throw new Error("a damaged CHD (its map)"); };
  const kind = new Uint8Array(count), length = new Uint32Array(count), offset = new Float64Array(count), crc = new Uint16Array(count);
  for (let i = 0, last = 0, rep = 0; i < count; i++) {
    if (rep) { kind[i] = last; rep--; continue; }
    const s = sym();
    if (s === 7) { kind[i] = last; rep = 2 + sym(); } else if (s === 8) { kind[i] = last; rep = 18 + (sym() << 4); rep += sym(); } else kind[i] = last = s;
  }
  const first = u48(mv, 4);
  for (let i = 0, at = first, self = 0; i < count; i++) {
    const k = kind[i];
    if (k < 4) { length[i] = bits(mh[12]); crc[i] = bits(16); offset[i] = at; at += length[i]; }
    else if (k === 4) { length[i] = hunkBytes; crc[i] = bits(16); offset[i] = at; at += hunkBytes; }
    else if (k === 5) offset[i] = self = bits(mh[13]);
    else if (k === 9 || k === 10) { self += k - 9; kind[i] = SELF; offset[i] = self; }
    else throw new Error("a CHD that needs another CHD");
  }
  if (crc16(rawMap({ kind, length, offset, crc })) !== mv.getUint16(10)) throw new Error("a damaged CHD (its map)");

  // a block unpacked into `out`, from its stored bytes
  const base = new Uint8Array(frames * RAW), sub = new Uint8Array(frames * SUB);
  function unpack(i, b, out) {
    if (kind[i] === NONE) return out.set(b);
    const c = codecs[kind[i]]; let subAt, ecc = 0;
    if (c === "cdfl") subAt = flac(b, 0, b.length, base, base.length);
    else {
      ecc = Math.ceil(frames / 8);
      const wide = hunkBytes < 65536 ? 2 : 3, at = ecc + wide; let n = 0;
      for (let k = 0; k < wide; k++) n = n << 8 | b[ecc + k];
      subAt = at + n;
      if (c === "cdlz") lzma(b, at, subAt, base, base.length); else if (c === "cdzl") inflate(b, at, subAt, base, base.length); else throw new Error(`a CHD packed with ${c}`);
    }
    inflate(b, subAt, b.length, sub, sub.length);
    for (let f = 0; f < frames; f++) {
      const o = f * FRAME;
      out.set(base.subarray(f * RAW, (f + 1) * RAW), o); out.set(sub.subarray(f * SUB, (f + 1) * SUB), o + RAW);
      if (ecc && b[f >> 3] & 1 << (f & 7)) { out.set(SYNC, o); parity(out, o, 86, 24, 2, 86, 0x81c); parity(out, o, 52, 43, 86, 88, 0x8c8); }
    }
  }
  const plain = (i) => { while (kind[i] === SELF) i = offset[i]; return i; };   // where a block that repeats another is kept
  // Blocks unpacked, {block: its bytes}; the last ones used are kept. Those stored side by side are read together.
  const cache = new Map();
  async function blocks(wanted) {
    const got = new Map(), missing = [];
    for (const i of new Set(wanted)) if (cache.has(i)) got.set(i, cache.get(i)); else missing.push(i);
    missing.sort((a, b) => offset[a] - offset[b]);
    const end = (k) => offset[missing[k]] + length[missing[k]];
    for (let a = 0; a < missing.length;) {
      const from = offset[missing[a]];
      let z = a;
      while (z + 1 < missing.length && offset[missing[z + 1]] - end(z) < 65536 && end(z + 1) - from < 2 ** 23) z++;
      const stored = await bytes(file.slice(from, end(z)));
      for (; a <= z; a++) {
        const i = missing[a], at = offset[i] - from, b = new Uint8Array(hunkBytes);
        unpack(i, stored.subarray(at, at + length[i]), b);
        if (crc16(b) !== crc[i]) throw new Error("a damaged CHD");
        got.set(i, b);
        cache.set(i, b);
        if (cache.size > 512) cache.delete(cache.keys().next().value);
      }
    }
    return got;
  }

  // A track's bytes, as its own file holds them.
  async function read(track, from, to) {
    const out = new Uint8Array(Math.max(0, to - from)), spots = [];
    for (let at = from; at < to;) {
      const f = Math.floor(at / RAW), skip = at - f * RAW, n = Math.min(RAW - skip, to - at), g = track.begin + f;
      spots.push([plain(Math.floor(g / frames)), g % frames * FRAME + skip, n, at - from]);
      at += n;
    }
    const got = await blocks(spots.map(([i]) => i));
    for (const [i, o, n, at] of spots) out.set(got.get(i).subarray(o, o + n), at);
    return out;
  }

  // The whole disc unpacked in order, a block at a time: for the release's tools, the page never needs it.
  async function walk(each) {
    for (let i = 0; i < count; i += 256) {
      const some = Array.from({ length: Math.min(256, count - i) }, (_, k) => i + k), got = await blocks(some.map(plain));
      for (const k of some) each(got.get(plain(k)).subarray(0, Math.min(hunkBytes, logical - k * hunkBytes)));   // the last one may be part empty
    }
  }

  // A copy with sectors changed (`changed`: disc frame -> its 2352 bytes). Changed blocks are stored as they are, the rest
  // keep their own bytes. `sum`: the new disc's data SHA-1, which the release knows for the CHD of the disc it was made
  // from; left empty for any other (an emulator does not read it, only `chdman verify` does).
  async function write(changed, sum) {
    const of = (g) => Math.floor(g / frames), old = await blocks([...changed.keys()].map((g) => plain(of(g)))), fresh = new Map();
    for (const [g, raw] of changed) {
      if (!fresh.has(of(g))) fresh.set(of(g), old.get(plain(of(g))).slice());
      fresh.get(of(g)).set(raw, g % frames * FRAME);
    }
    const k2 = kind.slice(), l2 = length.slice(), o2 = offset.slice(), c2 = crc.slice(), moved = new Map(), parts = [];
    const metaBytes = []; let at = 124;
    meta.forEach((m, n) => { const b = new Uint8Array(16 + m.data.length), d = new DataView(b.buffer); b.set(m.tag); d.setUint32(4, m.flags * 2 ** 24 + m.data.length); at += b.length; d.setUint32(12, n + 1 < meta.length ? at : 0); b.set(m.data, 16); metaBytes.push(b); });
    const begin = at; let run = null;
    const flush = () => { if (run) parts.push(file.slice(...run)); run = null; };
    const keep = (a, n) => { if (run?.[1] === a) run[1] += n; else { flush(); run = [a, a + n]; } };
    for (let i = 0; i < count; i++) {
      const f = fresh.get(i);
      if (f) { flush(); parts.push(f); k2[i] = NONE; l2[i] = hunkBytes; c2[i] = crc16(f); o2[i] = at; at += hunkBytes; continue; }
      const s = plain(i);
      if (s !== i && !fresh.has(s)) { k2[i] = SELF; o2[i] = s; continue; }
      if (s !== i && moved.has(s)) { k2[i] = SELF; o2[i] = moved.get(s); continue; }
      if (s !== i) moved.set(s, i);              // the block it copied has changed: it takes the old one's bytes
      k2[i] = kind[s]; l2[i] = length[s]; c2[i] = crc[s]; o2[i] = at; keep(offset[s], length[s]); at += length[s];
    }
    flush();
    // the map, its kinds in plain four-bit codes
    const buf = []; let acc = 0, n = 0;
    const put = (x, w) => { while (w) { const t = Math.min(w, 8 - n); acc = acc << t | Math.floor(x / 2 ** (w - t)) & (1 << t) - 1; n += t; w -= t; if (n === 8) { buf.push(acc); acc = n = 0; } } };
    const wide = (x) => Math.max(1, Math.ceil(Math.log2(x + 1))), lb = wide(hunkBytes), sb = wide(count);
    for (let i = 0; i < 16; i++) put(4, 4);
    for (let i = 0; i < count; i++) put(k2[i], 4);
    for (let i = 0; i < count; i++) { if (k2[i] < 4) put(l2[i], lb); if (k2[i] === SELF) put(o2[i], sb); else put(c2[i], 16); }
    if (n) put(0, 8 - n);
    const top = new Uint8Array(16), tv = new DataView(top.buffer);
    tv.setUint32(0, buf.length); tv.setUint32(6, begin); tv.setUint16(10, crc16(rawMap({ kind: k2, length: l2, offset: o2, crc: c2 }))); top[12] = lb; top[13] = sb;
    const h = head.slice(), hv = new DataView(h.buffer);
    hv.setUint32(40, 0); hv.setUint32(44, at); hv.setUint32(48, 0); hv.setUint32(52, meta.length ? 124 : 0);
    h.fill(0, 64, 104);
    if (sum) {
      const data = Uint8Array.from(sum.match(/../g), (x) => parseInt(x, 16));
      const marks = (await Promise.all(meta.filter((m) => m.flags & 1).map(async (m) => [...m.tag, ...await sha1(m.data)])))
        .sort((a, b) => { const i = a.findIndex((x, k) => x !== b[k]); return i < 0 ? 0 : a[i] - b[i]; });
      h.set(data, 64);
      h.set(await sha1(new Uint8Array([...data, ...marks.flat()])), 84);   // the disc and what the CHD says of it
    }
    return new Blob([h, ...metaBytes, ...parts, top, new Uint8Array(buf)], { type: "application/octet-stream" });
  }

  const chd = { file, read, walk, write, dataSha1: hex(head.subarray(64, 84)) };
  chd.tracks = tracks.map((t) => new ChdTrack(chd, t));
  return chd;
}

// A track of a CHD where the engine takes a file: its size, a slice's bytes, and the whole CHD with runs of it changed.
export class ChdTrack extends Blob {
  constructor(chd, track) { super(); this.chd = chd; this.track = track; }
  get name() { return this.chd.file.name; }
  get size() { return (this.track.frames - this.track.pad) * RAW; }
  slice(from = 0, to = this.size) { return { arrayBuffer: async () => (await this.chd.read(this.track, from, Math.min(to, this.size))).buffer }; }
  // runs: [[offset in the track, the bytes of whole sectors], ...]; known: {the disc's data SHA-1: the changed disc's}
  withRuns(runs, known = {}) {
    const changed = new Map();
    for (const [offset, raw] of runs) for (let k = 0; k < raw.length / RAW; k++) changed.set(this.track.begin + offset / RAW + k, raw.subarray(k * RAW, (k + 1) * RAW));
    return this.chd.write(changed, known[this.chd.dataSha1]);
  }
}

// What a worker is sent in place of a CHD's track, which cannot be sent, and that track again.
export const packed = (file) => file instanceof ChdTrack ? { chd: file.chd.file, number: file.track.number } : file;
export const unpacked = async (sent) => sent.chd ? (await openChd(sent.chd)).tracks.find((t) => t.track.number === sent.number) : sent;

function rawMap({ kind, length, offset, crc }) {
  const b = new Uint8Array(kind.length * 12), v = new DataView(b.buffer);
  for (let i = 0; i < kind.length; i++) { const o = i * 12; b[o] = kind[i]; b[o + 1] = length[i] >> 16; v.setUint16(o + 2, length[i] & 0xffff); v.setUint16(o + 4, Math.floor(offset[i] / 2 ** 32)); v.setUint32(o + 6, offset[i] % 2 ** 32); v.setUint16(o + 10, crc[i]); }
  return b;
}
