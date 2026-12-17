// Crazy Skating's bundle for the NAOMI cart, made from the player's own cart and discs: the Dreamcast mod's parts (crazy-skating.js)
// with the cart in place of the Crazy Taxi disc, the Arcade city's rails only, and the sounds in a pack for the arcade's sound
// driver. The NAOMI mod's Python build (crazy-taxi/crazy-skating/tools: ct_cart.py, naomi_rails.py, naomi_sounds.py, and the
// Dreamcast tools they run) done step for step, so the bundle is the build's byte for byte. No page code.
import { u32, i32, Out, join, aligned } from "./py.js";
import { prs } from "./files.js";
import { shared } from "./crazy-skating.js";

const { playerFile, jsrMoves, MOVES, MOVES2, jsrSkates, ctRails, sa2Moves, sa2Board, STAGE, SOUNDS, LEVEL, BANK, PACK,
  afsNamed, taken, jsrShot, sa2Split } = shared;

// ---------------------------------------------------------------- Crazy Taxi's files, from the cart (ct_cart.py)
const PROGRAM_CART = 0x00000000, PROGRAM_NAOMI = 0x0C020000;
const COL_CART = 0x03800000, COL_NAOMI = 0x0D200000, COL_DC = 0x0CB40000, COL_SIZE = 0x30EA28;
const CITY_CART = 0x00800000, CITY_NAOMI = 0x0C300000, CITY_SIZE = 0xF00000;
const PIECES = 0x0C198808, PIECE_COUNT = 495;
const GRID_DC = 0x0C08F6E8, GRID_NAOMI = 0x0C097710, EXE_DC = 0x0C010000;
const MOT_DC = 0x0C880000, MOT_NAOMI = 0x0A600000, STANDING_DC = 0x0CAE3244, STANDING_CART = 0x03396DEC, RECORD = 396;
const TEXTURES = new Map([[194, 90], [195, 91], [196, 92], [197, 93], [136, 32], [150, 46], [151, 47], [152, 48], [153, 49], [154, 50],
  [155, 51], [156, 52]]);
const OTHER = 0x10000;
const set32 = (b, o, x) => new DataView(b.buffer, b.byteOffset).setUint32(o, x >>> 0, true);
const programWord = (cart, address) => u32(cart, PROGRAM_CART + address - PROGRAM_NAOMI);

function collision(cart) {          // COLDC1.BIN: the cart's block with its pointers moved back to the Dreamcast's load address
  const col = cart.slice(COL_CART, COL_CART + COL_SIZE);
  for (let o = 0; o < COL_SIZE - 3; o += 4) {
    const v = u32(col, o);
    if (COL_NAOMI <= v && v < COL_NAOMI + COL_SIZE) set32(col, o, v - COL_NAOMI + COL_DC);
  }
  return col;
}

function retexture(piece) {          // a piece with its records' texture numbers made the Dreamcast's
  const m = piece.slice();
  for (let p = 24; p + 0x50 <= m.length && u32(m, p); p += 0x50 + u32(m, p + 0x4C)) {
    const t = i32(m, p + 0x20);
    set32(m, p + 0x20, TEXTURES.get(t) ?? OTHER + t);
  }
  return m;
}

function city(cart) {               // BINC1.AFS: the Arcade city's pieces the arcade game draws
  let ptrs = Array.from({ length: PIECE_COUNT + 1 }, (_, i) => programWord(cart, PIECES + 4 * i));
  ptrs = ptrs.filter((p) => CITY_NAOMI <= p && p < CITY_NAOMI + CITY_SIZE);
  if (ptrs.length !== PIECE_COUNT || new Set(ptrs).size !== PIECE_COUNT) throw new Error("the cart's city is not the one this was measured on");
  const ends = [...ptrs].sort((a, b) => a - b).concat([CITY_NAOMI + CITY_SIZE]);
  const pieces = ptrs.map((p) => retexture(cart.subarray(CITY_CART + p - CITY_NAOMI, CITY_CART + ends[ends.indexOf(p) + 1] - CITY_NAOMI)));
  const out = new Out().bytes(new TextEncoder().encode("AFS\0")).u32(pieces.length).zeros(8 * pieces.length);
  pieces.forEach((p, i) => {
    out.align(2048);
    out.v.setUint32(8 + 8 * i, out.n, true);
    out.v.setUint32(12 + 8 * i, p.length, true);
    out.bytes(p);
  });
  return out.done();
}

function program(cart) {            // 1ST_READ.BIN: the wall grid's header where the Dreamcast program has it
  const exe = new Uint8Array(GRID_DC - EXE_DC + 32), at = PROGRAM_CART + GRID_NAOMI - PROGRAM_NAOMI;
  exe.set(cart.subarray(at, at + 32), GRID_DC - EXE_DC);
  return exe;
}

function motions(cart) {            // MOTDC.BIN: the standing motion where the Dreamcast file has it
  const frames = i32(cart, STANDING_CART), bones = i32(cart, STANDING_CART + 4), data = u32(cart, STANDING_CART + 8);
  if (bones !== 15 || !(frames > 0 && frames < 1000) || data - MOT_NAOMI + RECORD * frames > cart.length)
    throw new Error("the standing motion is not where this was measured");
  const dcData = 0x0CADBCB4;
  const mot = new Uint8Array(Math.max(STANDING_DC, dcData + RECORD * frames) - MOT_DC + 12);
  const v = new DataView(mot.buffer);
  v.setInt32(STANDING_DC - MOT_DC, frames, true); v.setInt32(STANDING_DC - MOT_DC + 4, bones, true); v.setUint32(STANDING_DC - MOT_DC + 8, dcData, true);
  mot.set(cart.subarray(data - MOT_NAOMI, data - MOT_NAOMI + RECORD * frames), dcData - MOT_DC);
  return mot;
}

// ---------------------------------------------------------------- the rails, moved to the arcade's addresses (naomi_rails.py)
function naomiRails(rails) {
  const out = rails.slice(), lowest = u32(out, 8);
  if (u32(out, 0) !== 0x4C494152 || !(COL_DC <= lowest && lowest < COL_DC + COL_SIZE)) throw new Error("not the Dreamcast collision file's rails");
  set32(out, 8, lowest + COL_NAOMI - COL_DC);
  return out;
}

// ---------------------------------------------------------------- the sounds, for the arcade's driver (naomi_sounds.py)
const PACKS = [0x05010000, 0x05210000, 0x05410000], HEAD_PACK = 2, ONCE = [0, 9], HELD = [0, 71], SPLIT_LEVEL = 8, ADPCM = 1;

function cartPacks(cart) {
  return PACKS.map((at) => {
    if (cart[at] !== 0x44 || cart[at + 1] !== 0x54 || cart[at + 2] !== 0x50 || cart[at + 3] !== 0x4B)
      throw new Error("no sound pack in the cart where this was measured");
    return cart.subarray(at, at + u32(cart, at + 8));
  });
}

function split(pack, k) {
  const prog = u32(pack, 0x30) + u32(pack, u32(pack, 0x30) + 8);
  if (k > pack[prog]) throw new Error(`no split ${k} in the cart's pack`);
  return pack.subarray(prog + 0x40 + 0x40 * k, prog + 0x80 + 0x40 * k);
}

function naomiSounds(cart, sndSe, ceSounds) {
  const packs = cartPacks(cart), head = packs[HEAD_PACK];
  const once = split(packs[ONCE[0]], ONCE[1]), held = split(packs[HELD[0]], HELD[1]);
  const eq = (a, b) => a.every((x, i) => x === b[i]);
  if (u32(head, 4) !== 5 || u32(head, 0x2C) !== 0x334 || u32(head, 0x38) !== 0 || once[1] !== 0x80 || held[1] !== 0
    || !eq(once.subarray(0xC, 0x10), [0x1f, 0, 0x1f, 0]) || !eq(held.subarray(0xC, 0x10), [0x1f, 0, 0x0c, 0]))
    throw new Error("the cart's sound packs are not the ones this was measured on");
  const shots = afsNamed(sndSe, "chara_se.osb");
  const got = SOUNDS.map(([, game, where, hold]) => (game === "jsr" ? taken(shots, ...jsrShot(shots, where), hold)
    : taken(...sa2Split(ceSounds, where[0], where[1]), hold)));
  const units = [];
  SOUNDS.forEach(([, , , hold], k) => {
    units.push([0xC0, 0xDF, k, LEVEL, 0x80, 0xFF]);
    if (hold) units.push([0xC0, 0xDF, k, 0, 0x80, 0xFF]);
  });
  const n = SOUNDS.length, first = 8 + 4 + 4 * units.length;
  const banks = new Out().u32(0).u16(8).u8(BANK, 0xA9).u32(units.length - 1);
  units.forEach((_, i) => banks.u32(first + 6 * i));
  units.forEach((u) => banks.u8(...u));
  banks.align(4);
  const prog = new Uint8Array(0x40);
  prog[0] = n - 1; prog[3] = 0x7F; prog[0x19] = 2; prog[0x1A] = 2;
  const programs = new Out().u32(2, 0, 0x10, 0).bytes(prog);
  got.forEach(([, , , semis], k) => {
    if (!(semis >= -128 && semis <= 127)) throw new Error(`${SOUNDS[k][0]}: out of the pitch's range`);
    const s = (SOUNDS[k][3] ? held : once).slice();
    s[0] = k; s[2] = k; s[7] = SPLIT_LEVEL; s[0xA] = semis & 0xFF; s[0xB] = 0;
    programs.bytes(s);
  });
  const out = new Out().bytes(head.subarray(0, u32(head, 0x2C)));
  const set = (o, x) => out.v.setUint32(o, x >>> 0, true);
  for (const o of [0x04, 0x2C, 0x30, 0x34, 0x38, 0x3C]) set(o, 0);
  set(0x04, PACK);
  set(0x2C, out.n);
  out.bytes(banks.done());
  set(0x30, out.n);
  out.bytes(programs.done());
  set(0x3C, out.n);
  const table = out.n;
  out.u32(n - 1).zeros(16 * n);
  got.forEach(([data, start, end], k) => {
    out.align(4);
    const e = table + 4 + 16 * k;
    set(e, (ADPCM << 24) | out.n);
    out.v.setUint16(e + 4, start, true);
    out.v.setUint16(e + 6, end, true);
    set(e + 8, 0);
    set(e + 12, data.length);
    out.bytes(data);
  });
  out.align(4);
  set(0x08, out.n);
  return out.done();
}

// ---------------------------------------------------------------- the bundle
// BUNDLE.BIN: the moves, the skates, the second clips, the rails, the board's moves, the board and the sounds, each from a
// 2048-byte boundary and the whole padded to one. cart: the cart image's bytes; jsr and sa2: the two discs' volumes.
export async function crazySkatingNaomi({ cart, jsr, sa2 }) {
  const motdc = motions(cart);
  const afs = await jsr.file("JETRADIO/PLAYER.AFS"), play = playerFile(afs, "ereki");
  const stage = prs(await sa2.file(STAGE));
  const parts = [
    jsrMoves(play, motdc, MOVES, 0),
    jsrSkates(afs),
    jsrMoves(play, motdc, MOVES2, MOVES.length),
    naomiRails(ctRails(collision(cart), program(cart), city(cart), "arcade")),
    sa2Moves(prs(await sa2.file("SONIC2/SONICMDL.PRS")), prs(await sa2.file("SONIC2/PLCOMMTN.PRS")), stage, motdc),
    sa2Board(stage, prs(await sa2.file("SONIC2/OBJTEX_STG13.PRS"))),
    naomiSounds(cart, await jsr.file("JETRADIO/SND_SE.AFS"), prs(await sa2.file("SONIC2/SE_AC_CE.PRS"))),
  ];
  return join(...parts.map((p) => aligned(p, 2048)));
}
