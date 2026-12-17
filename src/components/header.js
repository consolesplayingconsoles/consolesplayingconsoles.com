// The header and menu every page shares. A section the build made no page for is shown off.
import { SECTIONS } from "../site.js";
import { el, link, img } from "../ui/ui.js";
import "./picture.js";

const root = new URL("../", import.meta.url).href;
const here = document.body.dataset.section;

export const header = () => el("header", { id: "header", className: "top" }, el("div", { className: "top-in" },
  link({ id: "home-logo", className: "brand", href: root }, img(root + "cpc-logo.jpeg", "72px", { alt: "" }),
    el("b", { id: "home-title" }, "Consoles ", el("em", { textContent: "Playing" }), " Consoles")),
  el("nav", { id: "menu", className: "menu" }, ...SECTIONS.map((s) => {
    if (!s.built) {
      const off = el("span", { id: `section-${s.id}`, className: "off", title: "Coming Soon", textContent: s.name });
      off.setAttribute("aria-disabled", "true");
      return off;
    }
    const a = link({ id: `section-${s.id}`, href: `${root}${s.id}/`, textContent: s.name });
    if (s.id === here) a.setAttribute("aria-current", "page");
    return a;
  }))));
