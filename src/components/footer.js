// The footer every page shares: a way to support the site, and the socials.
import { SOCIALS } from "../site.js";
import { tipLink } from "./tip.js";
import { el, iconLink } from "../ui/ui.js";

const socials = () => el("div", { id: "socials", className: "socials" },
  ...SOCIALS.map((s) => iconLink({ id: `social-${s.id}`, name: s.name, url: s.url, mail: s.mail, glyph: s.id })));

export const footer = () => el("footer", { id: "footer", className: "foot" }, tipLink("tip"), socials());
