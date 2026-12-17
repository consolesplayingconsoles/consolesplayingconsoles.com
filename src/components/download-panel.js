import { counted, versionLink } from "./release.js";
import { el, link, panel, buttonLink, note } from "../ui/ui.js";

// An entry the page does not patch: its patch files and how to apply them.
export function downloadPanel(mod) {
  const { tool, need, hashes } = mod.apply;
  return panel({ id: "download", name: "Get It", aside: versionLink(mod) },
    ...mod.downloads.flatMap((d, i) => [buttonLink(`Download ${d.label}`, { id: `download-${i + 1}`, href: d.url, onclick: () => counted("download", mod, d.label) }, "download"),
      d.note ? note({ id: `download-${i + 1}-note`, textContent: d.note }) : null]),
    note({}, "Apply it with ", link({ id: "apply-tool", href: tool.url, textContent: tool.name }), "."),
    note({ id: "apply-need", textContent: need }),
    hashes ? el("pre", { id: "apply-hashes", textContent: hashes }) : null);
}
