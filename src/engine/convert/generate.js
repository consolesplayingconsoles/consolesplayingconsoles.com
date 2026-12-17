// The files a release's patch copies from, made from the player's own games. The release says what to make: its manifest's
// `generated` is a list of recipes, {name, size, sha1, make, args, files}, `make` one of the converters here, `args` what that
// converter is given and `files` (optional) files the release itself ships beside the patch (a mod's WAD), handed to it in
// that order. The page only holds the converters. No page code: run in a worker (worker.js).
import { openTrack } from "./files.js";
import { openAfs } from "./dbz-iw.js";
import { crazySkating } from "./crazy-skating.js";
import { crazySkatingNaomi } from "./crazy-skating-naomi.js";
import { iwDriver } from "./iw-driver.js";
import { swColdc, nmColdc, gtColdc } from "./snake-way.js";
import { mdTiles } from "./md-tiles.js";
import { doomColdc } from "./doom.js";

// each converter, given the games ({slot: ROM bytes, or a disc's opened track}), Crazy Taxi's files by name, the recipe's args
// and the release's own files the recipe names (bytes, in its order)
const stage = (f) => async (g, ct, args) => f(await ct("COLDC2.BIN"), await ct("1ST_READ.BIN"), await afsOf(g.dbz), ...args);
const afss = new WeakMap(), afsOf = (iso) => { if (!afss.has(iso)) afss.set(iso, openAfs(iso)); return afss.get(iso); };
export const CONVERTERS = {
  crazySkating: async (g) => (await crazySkating({ ct: g.ct, jsr: g.jsr, sa2: g.sa2 })).file,   // MOVES.BIN
  crazySkatingNaomi: async (g) => crazySkatingNaomi({ cart: g.naomi, jsr: g.jsr, sa2: g.sa2 }),   // the NAOMI cart's BUNDLE.BIN
  swColdc: stage(swColdc),                                // Snake Way: args [scale, customers, least trip in metres]
  nmColdc: stage(nmColdc),                                // Namek's island: the same
  gtColdc: stage(gtColdc),                                // the GT ruined city: the same
  iwDriver: async (g, ct, [who]) =>                       // an Infinite World driver: args [goku | nail | satan | trunks]
    iwDriver(await afsOf(g.dbz), { exe: await ct("1ST_READ.BIN"), pol: await ct("POLDC0.BIN"), motdc: await ct("MOTDC.BIN") }, who),
  mdTiles: (g, ct, recipe) => mdTiles(g, recipe),         // a Mega Drive mod's art: args {size, nem, ops}
  doomColdc: async (g, ct, [map], [wad]) =>               // a Doom map as the Original city: args [map, e.g. "E1M1"], files [the WAD]
    doomColdc(await ct("COLDC2.BIN"), await ct("1ST_READ.BIN"), wad, map),
};

// A disc's data track (a GDI track starts with a sector's sync bytes) or an ISO, opened; a ROM is its bytes.
async function open(file) {
  if (!(file instanceof Blob)) return file;
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const raw = head[0] === 0 && head[11] === 0 && head.subarray(1, 11).every((b) => b === 0xff);
  return openTrack(file, raw ? {} : { start: 0, raw: 2048 });
}

// recipes: the manifest's `generated`; files: {slot: File or bytes}; told(k): before the k-th; shipped(name): the bytes of a file
// the release ships beside the patch. Returns [bytes] in order.
export async function generate(recipes, files, told = () => {}, shipped = null) {
  const g = {};
  for (const [slot, file] of Object.entries(files)) g[slot] = await open(file);
  const read = new Map(), ct = (name) => { if (!read.has(name)) read.set(name, g.ct.file(name)); return read.get(name); };
  const out = [];
  for (const [k, r] of recipes.entries()) {
    if (!CONVERTERS[r.make]) throw new Error(`this page cannot make ${r.name}: reload it for its newest version`);
    told(k);
    const own = await Promise.all((r.files ?? []).map((name) => {
      if (!shipped) throw new Error(`${r.name} needs ${name} from the release`);
      return shipped(name);
    }));
    out.push(await CONVERTERS[r.make](g, ct, r.args ?? [], own));
  }
  return out;
}
