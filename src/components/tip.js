import { buttonLink } from "../ui/ui.js";

// The one way to support the site: a secondary button, as wide as its words.
export const tipLink = (id) => buttonLink("Buy Me a Coffee", { id, className: "cta alt tip", href: "https://buymeacoffee.com/consolesplayingconsoles" }, "buymeacoffee");
