// Patch engine: a BPS patch plus the player's own ROMs make the mod's ROM. A manifest names
// the ROMs (the first one is the patch's base); blocks made from the other ones are scrambled
// in the patch and unscrambled with those ROMs. No page code.

import { RAW, readRuns, writeRuns } from "./disc.js";

const subtle = globalThis.crypto.subtle;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha1 = async (bytes) => hex(await subtle.digest("SHA-1", bytes));
const sha256 = async (bytes) => new Uint8Array(await subtle.digest("SHA-256", bytes));

// ---- zip: a ROM may come zipped (the first file in the archive) -------------
async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 30 || v.getUint32(0, true) !== 0x04034b50) return bytes;
  // sizes from the central directory: the local header may defer them
  let eocd = bytes.length - 22;
  while (eocd >= 0 && v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("damaged zip");
  const cd = v.getUint32(eocd + 16, true);
  const method = v.getUint16(cd + 10, true);
  const csize = v.getUint32(cd + 20, true);
  const local = v.getUint32(cd + 42, true);
  const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
  const data = bytes.subarray(start, start + csize);
  if (method === 0) return data;
  if (method !== 8) throw new Error("unsupported zip compression");
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---- a dropped file: its bytes (unzipped) and their SHA-1 ---------------------
export async function readFile(raw) {
  const bytes = await unzip(new Uint8Array(raw));
  return { bytes, sha1: await sha1(bytes) };
}

// ---- BPS ---------------------------------------------------------------------
const crc32 = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return (b) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

export function applyBps(source, patch) {
  const v = new DataView(patch.buffer, patch.byteOffset, patch.byteLength);
  if (String.fromCharCode(...patch.subarray(0, 4)) !== "BPS1") throw new Error("not a BPS patch");
  if (crc32(patch.subarray(0, patch.length - 4)) !== v.getUint32(patch.length - 4, true)) throw new Error("patch damaged");
  if (crc32(source) !== v.getUint32(patch.length - 12, true)) throw new Error("wrong source ROM for this patch");
  let p = 4;
  const num = () => {
    let n = 0, shift = 1;
    for (;;) {
      const x = patch[p++];
      n += (x & 0x7f) * shift;
      if (x & 0x80) return n;
      shift *= 128;
      n += shift;
    }
  };
  if (num() !== source.length) throw new Error("wrong source size");
  const target = new Uint8Array(num());
  const meta = num(); // (p += num() would add to p as it was before the read)
  p += meta;
  let out = 0, srcRel = 0, tgtRel = 0;
  const end = patch.length - 12;
  while (p < end) {
    const d = num(), len = (d >> 2) + 1, cmd = d & 3;
    if (cmd === 0) { target.set(source.subarray(out, out + len), out); out += len; }
    else if (cmd === 1) { target.set(patch.subarray(p, p + len), out); p += len; out += len; }
    else {
      const o = num(), delta = (o & 1 ? -1 : 1) * (o >> 1);
      if (cmd === 2) { srcRel += delta; target.set(source.subarray(srcRel, srcRel + len), out); srcRel += len; out += len; }
      else { tgtRel += delta; for (let i = 0; i < len; i++) target[out++] = target[tgtRel++]; }
    }
  }
  if (crc32(target) !== v.getUint32(patch.length - 8, true)) throw new Error("patch did not apply cleanly");
  return target;
}

// ---- unscramble the DBZ and Toy Story blocks with their own ROMs ---------------
async function unscramble(rom, roms, manifest) {
  const seeds = {};
  for (const [game, [a, b]] of Object.entries(manifest.keys || {})) seeds[game] = await sha256(roms[game].subarray(a, b));
  const block = new Uint8Array(36);
  for (const b of manifest.blocks || []) {
    const seed = seeds[b.game];
    block.set(seed);
    let key = null, keyAt = -1;
    for (let o = b.offset; o < b.offset + b.length; o++) {
      const i = Math.floor(o / 32);
      if (i !== keyAt) {
        new DataView(block.buffer).setUint32(32, i, false);
        key = await sha256(block);
        keyAt = i;
      }
      rom[o] ^= key[o % 32];
    }
  }
}

// ---- the files made from the player's other games -------------------------------
// The base's bytes and then `made` (the manifest's `generated`, in order, each checked against the release's size and SHA-1): a patch's source.
async function withMade(manifest, base, made) {
  const wanted = manifest.generated ?? [];
  if (made.length !== wanted.length) throw new Error("the mod's files are missing");
  for (const [k, g] of wanted.entries())
    if (made[k].length !== g.size || (await sha1(made[k])) !== g.sha1) throw new Error(`one of the mod's files (${g.name}) is not this release's`);
  if (!made.length) return base;
  const source = new Uint8Array(base.length + made.reduce((n, b) => n + b.length, 0));
  let at = base.length;
  source.set(base);
  for (const b of made) { source.set(b, at); at += b.length; }
  return source;
}

// ---- the whole job ----------------------------------------------------------
// manifest: the release's facts (without an output SHA-1, the BPS's own checksum is the check); patch: its bytes; roms: { game: bytes } for manifest.sources;
// made: the files made from them (generate.js), when the manifest lists any.
export async function build(manifest, patch, roms, made = []) {
  const rom = applyBps(await withMade(manifest, roms[manifest.sources[0].game], made), patch);
  await unscramble(rom, roms, manifest);
  if (manifest.output.sha1 && (await sha1(rom)) !== manifest.output.sha1) throw new Error("the result does not match this release");
  return rom;
}

// ---- a disc: the player's own track, with the sectors the patch changes ------
// Whether a file is the disc a manifest's source names: its size, then a range of its bytes, by SHA-1.
export async function isDisc(source, file) {
  const gap = gapOf(source, file), [from, to] = source.check.range;
  return gap >= 0 && gap <= 225 && Number.isInteger(gap) && (await sha1(await file.slice(gap * RAW + from, gap * RAW + to).arrayBuffer())) === source.check.sha1;
}

// Some copies of a disc keep the gap before a track (up to three seconds, 225 sectors) at the start of its file.
const gapOf = (source, file) => (file.size - source.size) / RAW;

// The patched track, as a Blob. The patch's source is the data of the disc's `read` sectors, then the files the page made
// from the player's other games (`made`, in the order of the manifest's `generated`), its target the data of the `write`
// sectors; its own checksums tell a changed disc from the right one before anything is made.
export async function buildDisc(manifest, patch, files, made = []) {
  const { read, write } = manifest.disc;
  const file = files[manifest.sources[0].game], start = manifest.disc.start - (file.layout ? 0 : gapOf(manifest.sources[0], file));
  const data = applyBps(await withMade(manifest, await readRuns(file, start, read), made), patch);
  if ((await sha1(data)) !== manifest.output.written) throw new Error("the result does not match this release");
  return writeRuns(file, start, write, data, manifest.output.chd);
}

// ---- a cart: the player's own cart image, with the blocks the patch changes ----
// The patched image, as a Blob. cart: the image's bytes. The patch's source is the cart's `read` blocks joined in order, then
// the files the page made from the player's other games (`made`); its target is the `write` blocks, put into a copy of the
// cart made output.size long (a mod's code may sit past the cart's end), the last block cut at that size.
export async function buildCart(manifest, patch, cart, made = []) {
  const { block, read, write } = manifest.cart;
  const blocks = (runs) => runs.reduce((n, [, count]) => n + count, 0);
  const base = new Uint8Array(blocks(read) * block);
  let at = 0;
  for (const [start, count] of read) { base.set(cart.subarray(start * block, (start + count) * block), at); at += count * block; }
  const data = applyBps(await withMade(manifest, base, made), patch);
  if ((await sha1(data)) !== manifest.output.written) throw new Error("the result does not match this release");
  const out = new Uint8Array(manifest.output.size);
  out.set(cart.subarray(0, Math.min(cart.length, out.length)));
  at = 0;
  for (const [start, count] of write) {
    const from = start * block, len = Math.min(count * block, out.length - from);
    out.set(data.subarray(at, at + len), from);
    at += count * block;
  }
  if ((await sha1(out)) !== manifest.output.sha1) throw new Error("the result does not match this release");
  return new Blob([out], { type: "application/octet-stream" });
}
