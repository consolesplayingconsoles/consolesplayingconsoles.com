// Patches the visitor's own games on the page. A game is picked once and kept (by SHA-1) while the page
// is open, so every entry that needs it finds it.
import { readFile, build, isDisc, buildDisc, buildCart } from "../engine/patcher.js";
import { openChd, packed } from "../engine/chd/chd.js";
import { cdiLayout, CdiTrack } from "../engine/cdi.js";
import { get } from "../here.js";
import { counted, versionLink } from "./release.js";
import { tipLink } from "./tip.js";
import { el, icon, panel, button } from "../ui/ui.js";

const games = new Map(); // SHA-1 -> { bytes, name }, or { file, name } for a disc's track (a file, or inside a CHD), which is never loaded whole

// A picked file as one of the games the page knows: a disc's track by its size and first sectors (on its own or in a CHD,
// or a CDI the release knows), anything else by its SHA-1.
async function recognise(file, sources) {
  const discs = sources.filter((s) => s.check);
  for (const s of discs) { const layout = await cdiLayout(s, file); if (layout) return { sha1: s.sha1, file: new CdiTrack(file, layout, s) }; }
  const chd = discs.length ? await openChd(file) : null;
  for (const track of chd ? chd.tracks : [file]) for (const s of discs) if (await isDisc(s, track)) return { sha1: s.sha1, file: track };
  if (chd) return null;
  return sources.some((s) => s.check) ? null : readFile(await file.arrayBuffer());
}

// The files the patch copies from, made from the player's other games in a worker (the converters take a while), told as they go.
function generate(manifest, files, base, told) {
  const recipes = manifest.generated, names = recipes.map((g) => g.name);
  return new Promise((done, fail) => {
    const worker = new Worker(new URL("../engine/convert/worker.js", import.meta.url), { type: "module" });
    const end = (f, x) => { worker.terminate(); f(x); };
    worker.onmessage = ({ data }) => {
      if ("at" in data) told(`Preparing the mod's files (${data.at + 1} of ${names.length})…`);
      else if (data.error) end(fail, new Error(data.error));
      else end(done, data.made);
    };
    worker.onerror = (e) => end(fail, new Error(e.message || "the converter stopped"));
    worker.postMessage({ recipes, files: Object.fromEntries(Object.entries(files).map(([slot, f]) => [slot, packed(f)])), base });
  });
}

// An entry has one patch, or several (`patches`): a language each for one game, with a button each, or a console each
// (`console`), with a patch box each. Returns the boxes.
export async function patchPanels(mod) {
  const patches = await Promise.all((mod.patches ?? [{ file: "patch.bps", manifest: "manifest.js" }]).map(async (p) =>
    ({ ...p, manifest: (await import(new URL(`${mod.id}/${p.manifest}`, document.baseURI))).MANIFEST })));
  const consoles = [...new Set(patches.map((p) => p.console).filter(Boolean))];
  if (consoles.length < 2) return [patchPanel(mod, patches, "")];
  return consoles.map((c, i) => patchPanel(mod, patches.filter((p) => p.console === c), i ? `-${i + 1}` : "", c));
}

function patchPanel(mod, patches, key, console) {
  const sources = [...new Map(patches.flatMap((p) => p.manifest.sources).map((s) => [s.sha1, s])).values()];
  const needs = el("ul", { id: `roms${key}`, className: "needs" });
  const said = el("p", { id: `drop-message${key}`, className: "note" });
  const status = el("span", { id: `make-status${key}`, className: "status", role: "status" });
  const thanks = tipLink(`make-tip${key}`);
  const makes = patches.map((p, i) => button(p.label ?? (p.manifest.disc ? "Patch the Disc" : p.manifest.cart ? "Patch the Cart" : "Make the ROM"),
    { id: `make-rom${key}${i ? `-${i + 1}` : ""}`, onclick: () => run(p) }));
  const input = el("input", { id: `rom-input${key}`, type: "file", multiple: true });
  const drop = el("label", { id: `drop${key}`, className: "drop" }, icon("upload"), "Drop your games here, or tap to choose", input);
  const cartOf = (s) => patches.some((p) => p.manifest.cart && p.manifest.sources[0].sha1 === s.sha1);

  const refresh = () => {
    needs.replaceChildren(...sources.map((s) => {
      const have = games.get(s.sha1);
      const where = cartOf(s) ? `${s.file}, the cart image` : s.check ? /\.iso$/i.test(s.file) ? s.file : `${s.file}, from its GDI folder, or the disc as a CHD${s.cdi ? " or CDI" : ""}` : `SHA-1 ${s.sha1}`;
      return el("li", { id: `rom${key}-${s.game}` }, el("span", { textContent: s.name }),
        el("span", { id: `rom${key}-${s.game}-state`, className: `state ${have ? "ready" : ""}`, textContent: have ? "✓ Ready" : "○ Needed" }),
        el("span", { id: `rom${key}-${s.game}-file`, className: "file", textContent: have ? have.name : where }));
    }));
    makes.forEach((make, i) => { make.disabled = patches[i].manifest.sources.some((s) => !games.get(s.sha1)); });
  };

  const take = async (files) => {
    const notes = [];
    for (const file of files) {
      said.textContent = `Checking ${file.name}…`;
      try {
        const f = await recognise(file, sources);
        if (!f) {
          const meant = sources.find((s) => s.size === file.size);
          if (meant) notes.push(`${file.name} is not from ${meant.name}: another release of the game, or a changed copy.`);
          else if (files.length === 1) notes.push(`${file.name} is not the file this mod needs (${sources.map((s) => s.file).join(", ")}).`);
          continue;
        }
        games.set(f.sha1, { ...f, name: file.name });
        if (!sources.some((s) => s.sha1 === f.sha1))
          notes.push(`${file.name} is not one of the games this mod needs (SHA-1 ${f.sha1}).`);
      } catch (e) {
        notes.push(`Could not read ${file.name}: ${e.message}`);
      }
    }
    said.textContent = notes.join(" ");
    refresh();
  };

  input.addEventListener("change", () => take([...input.files]));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); take([...e.dataTransfer.files]); });

  async function run({ manifest, file, label }) {
    const track = manifest.disc ? manifest.sources[0].file : null;   // a disc: the one track of the player's GDI that changes
    const cart = manifest.cart ? manifest.sources[0].game : null;     // a cart: the player's image, its discs beside it
    const doing = track ? "Patching the disc…" : cart ? "Patching the cart…" : "Making the ROM…";
    // the steps, told as they go: preparing the mod's files (when it has any), then patching
    const steps = manifest.generated ? 2 : 1;
    const step = (n, text) => { status.textContent = steps > 1 ? `Step ${n} of ${steps}: ${text}` : text; };
    makes.forEach((make) => { make.disabled = true; });
    step(1, steps > 1 ? "Preparing the mod's files…" : doing);
    status.classList.add("busy");
    try {
      const patch = await get(`${mod.id}/${file}`, "bytes");
      const bySlot = Object.fromEntries(manifest.sources.map((s) => [s.game, games.get(s.sha1)[track || cart ? "file" : "bytes"]]));
      if (cart) bySlot[cart] = new Uint8Array(await bySlot[cart].arrayBuffer());
      const generated = manifest.generated ? await generate(manifest, bySlot, new URL(`${mod.id}/`, document.baseURI).href, (text) => step(1, text)) : [];
      step(steps, doing);
      const made = track ? await buildDisc(manifest, patch, bySlot, generated) : cart ? await buildCart(manifest, patch, bySlot[cart], generated)
        : new Blob([await build(manifest, patch, bySlot, generated)], { type: "application/octet-stream" });
      const given = track && bySlot[manifest.sources[0].game], chd = given?.chd ? "chd" : given?.cdi ? "cdi" : null;   // a disc given as a CHD or CDI comes back as one
      // a track keeps the name its GDI calls it by
      const name = chd ? manifest.patch.name.replace(/\.bps$/, `.${chd}`) : track ? bySlot[manifest.sources[0].game].name : manifest.output.name;
      const a = el("a", { id: `rom-download${key}`, href: URL.createObjectURL(made), download: name });
      a.click();
      status.classList.remove("busy");
      status.textContent = track && !chd ? `Done. Put this ${name} in place of the one in a copy of your GDI folder.` : `Done: ${name}`;
      status.after(thanks);   // the moment the page has given something
      counted("patch", mod, [label, chd?.toUpperCase()].filter(Boolean).join(" "));
    } catch (e) {
      status.classList.remove("busy");
      status.textContent = `Could not ${track ? "patch the disc" : cart ? "patch the cart" : "make the ROM"}: ${e.message}`;
    }
    refresh();
  }

  refresh();
  return panel({ id: `make${key}`, name: console ? `Patch Your ${console.replace("Sega ", "")} ROM Here` : "Patch Your ROM Here", aside: versionLink(mod) },
    drop, said, needs, ...makes, status);
}
