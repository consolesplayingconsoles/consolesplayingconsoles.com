// The About page: the site's own words (site.json), then a quieter note set apart from them.
import { section } from "./here.js";
import { el, img, copy, aside, heading, rich } from "./ui/ui.js";

// A line that starts with "## " is a headline over the paragraphs that follow.
const part = (made, words, id) => (words.startsWith("## ") ? heading(words.slice(3), { id }) : made(words, { id }));

// A picture beside the words, after the paragraph `after` counts: on a wide screen the text flows around it.
const pic = section.picture;
const picture = pic && el("figure", { id: "about-picture", className: "side-picture" },
  img(pic.src, "(max-width: 719px) 100vw, 360px", { alt: pic.alt, width: pic.width, height: pic.height, loading: "lazy" }),
  el("figcaption", { className: "copy aside" }, ...rich(pic.caption)));
const text = section.text.map((words, n) => part(copy, words, `about-text-${n + 1}`));
if (picture) text.splice(pic.after, 0, picture);

document.getElementById("view").replaceChildren(el("div", { id: "about-text", className: "prose" },
  ...text,
  ...section.note.map((words, n) => part(aside, words, `about-note-${n + 1}`))));
