// The design system's building blocks, styled by ui.css. They know nothing of this site: what does is a
// component, in src/components/, made from these.

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

// A picture, offered in the other sizes there are of it (`sizes`: how wide it shows), so the browser loads the smallest
// that fills its space. Which sizes there are is the site's to say (setSizer); by default a picture has only its own file.
let sizer = () => null;
export const setSizer = (fn) => { sizer = fn; };
export function img(src, sizes, props = {}) {
  const set = sizer(src);
  return el("img", { ...(set ? { srcset: set, sizes } : {}), src, ...props });
}
// How wide a card's, a project card's and a gallery's pictures show, by the grids' columns in ui.css.
const CARD = "(max-width: 699px) 50vw, (max-width: 999px) 33vw, 250px";
const PROJECT = "(max-width: 699px) 100vw, (max-width: 999px) 50vw, 340px";
export const GALLERY = "(max-width: 859px) 50vw, 330px";

const line = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const solid = (d) => `<path fill="currentColor" d="${d}"/>`;
// Short words in the pixel font, one per row, for a place with no mark of its own to draw.
const word = (...rows) => rows.map((text, i) => `<text x="12" y="${rows.length > 1 ? 10.5 + i * 10 : 15.5}" text-anchor="middle" font-family="'Press Start 2P', monospace" font-size="${text.length > 2 ? 7 : 9}" fill="currentColor">${text}</text>`).join("");
// A 16 by 16 pixel mark, as a path of its lit runs, scaled to the icon's box.
const pixels = (d) => `<g transform="scale(1.5)" shape-rendering="crispEdges"><path fill="currentColor" d="${d}"/></g>`;
const ICONS = {
  instagram: `<g ${line}><rect x="2.5" y="2.5" width="19" height="19" rx="5.5"/><circle cx="12" cy="12" r="4.3"/></g><circle cx="17.4" cy="6.6" r="1.4" fill="currentColor"/>`,
  youtube: solid("M23.5 6.19a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.5A3.02 3.02 0 0 0 .5 6.19C0 8.07 0 12 0 12s0 3.93.5 5.81a3.02 3.02 0 0 0 2.12 2.14c1.88.5 9.38.5 9.38.5s7.5 0 9.38-.5a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.81zM9.55 15.57V8.43L15.82 12l-6.27 3.57z"),
  x: solid("M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.65l-5.22-6.82-5.96 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z"),
  reddit: `<g ${line}><ellipse cx="12" cy="14.5" rx="9" ry="6.5"/><path d="M12 8l1.3-5 4.4 1"/><path d="M8.5 16.8c2 1.5 5 1.5 7 0"/><circle cx="19.5" cy="4.5" r="1.8"/><path d="M4 11.3a2.3 2.3 0 1 1 2.2-2.2M20 11.3a2.3 2.3 0 1 0-2.2-2.2"/></g><circle cx="8.6" cy="13.2" r="1.4" fill="currentColor"/><circle cx="15.4" cy="13.2" r="1.4" fill="currentColor"/>`,
  discord: solid("M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.618-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.042-.106 13.11 13.11 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.099.246.198.373.292a.077.077 0 0 1-.007.128 12.3 12.3 0 0 1-1.873.891.077.077 0 0 0-.04.107c.36.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.029 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.055c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.029zM8.02 15.331c-1.183 0-2.157-1.086-2.157-2.419s.956-2.419 2.157-2.419c1.21 0 2.176 1.095 2.157 2.419 0 1.333-.956 2.419-2.157 2.419zm7.975 0c-1.183 0-2.157-1.086-2.157-2.419s.955-2.419 2.157-2.419c1.21 0 2.176 1.095 2.157 2.419 0 1.333-.946 2.419-2.157 2.419z"),
  substack: solid("M22.54 8.24H1.46V5.41h21.08v2.83zM1.46 10.81V24L12 18.11 22.54 24V10.81H1.46zM22.54 0H1.46v2.84h21.08V0z"),
  github: solid("M12 .3a12 12 0 0 0-3.8 23.4c.6.1.82-.26.82-.58v-2.04c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.3-1.55 3.3-1.23 3.3-1.23.66 1.66.25 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.8 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.21.7.83.58A12 12 0 0 0 12 .3z"),
  romhacking: word("RH", "DN"),
  buymeacoffee: solid("M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM18 10h1a2.5 2.5 0 0 1 0 5h-1.2a6.6 6.6 0 0 0 .2-1.6zM3 20.5h15V22H3zM8 3h1.6v4H8zM12 3h1.6v4H12z"),
  retrogametalk: solid("M12 1.8l3.1 6.6 7.1.9-5.2 5 1.3 7.1L12 17.9l-6.3 3.5L7 14.3l-5.2-5 7.1-.9z"),
  dreamcasttalk: pixels("M4 0h2v1h-2zM12 0h1v1h-1zM0 1h5v1h-5zM6 1h5v1h-5zM12 1h4v1h-4zM1 2h3v1h-3zM5 2h2v1h-2zM10 2h2v1h-2zM13 2h2v1h-2zM2 3h1v1h-1zM4 3h2v1h-2zM7 3h3v1h-3zM11 3h2v1h-2zM14 3h1v1h-1zM2 4h1v1h-1zM4 4h1v1h-1zM6 4h1v1h-1zM9 4h2v1h-2zM12 4h1v1h-1zM3 5h3v1h-3zM8 5h1v1h-1zM10 5h1v1h-1zM12 5h2v1h-2zM4 6h3v1h-3zM8 6h2v1h-2zM11 6h1v1h-1zM4 7h1v1h-1zM7 7h2v1h-2zM10 7h2v1h-2zM5 8h1v1h-1zM9 8h2v1h-2zM6 9h3v1h-3zM10 10h1v1h-1zM6 11h4v1h-4zM6 12h4v1h-4zM7 13h2v1h-2zM7 14h2v1h-2z"), // dreamcast-talk.com's own site icon
  email: `<g ${line}><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M3 7l9 6.5L21 7"/></g>`,
  upload: `<g ${line}><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/><path d="M12 15V3M7 8l5-5 5 5"/></g>`,
  download: `<g ${line}><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/><path d="M12 3v12M7 10l5 5 5-5"/></g>`,
  play: solid("M8 5v14l11-7z"),
  back: solid("M15 5v14L5 12z"),
};

// A 24x24 icon by name, drawn in the text's colour.
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  svg.innerHTML = ICONS[name];
  return svg;
}

// A link. One that leaves the site opens in a new tab.
// **Strong** and *emphasised* words are marked with stars.
// Text that may carry links written as [words](https://address), or [words](../section/entry/)
// for another page of the site: the pieces to put in an element.
export function rich(text) {
  return text.split(/(\[[^\]]+\]\((?:https?:|\.\.\/)[^)\s]+\)|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).map((part) => {
    const m = part.match(/^\[([^\]]+)\]\((.+)\)$/);
    if (m) return link({ href: m[2] }, ...rich(m[1]));
    if (/^\*\*[^*]+\*\*$/.test(part)) return el("strong", {}, ...rich(part.slice(2, -2)));
    return /^\*[^*]+\*$/.test(part) ? el("em", {}, ...rich(part.slice(1, -1))) : part;
  });
}

export function link(props, ...children) {
  const a = el("a", props, ...children);
  if (/^https?:/.test(a.getAttribute("href") ?? "") && a.origin !== location.origin) {
    a.target = "_blank";
    a.rel = "noopener";
  }
  return a;
}

// Element ids are for automated tests of the page: keep them stable.
export const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const lead = (text, props = {}) => el("p", { className: "lead", textContent: text, ...props });
export const copy = (text, props = {}) => el("p", { className: "copy", ...props }, ...rich(text));
// A paragraph said more quietly than the copy around it: a disclaimer or a side note.
export const aside = (text, props = {}) => el("p", { className: "copy aside", ...props }, ...rich(text));
export const overline = (text, props = {}) => el("span", { className: "overline", textContent: text, ...props });
export const day = (date) => new Date(date).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const tag = (text, tone = "") => el("span", { className: `tag ${tone}`, textContent: text });

// A page title, its second part in the accent colour: what follows ": ", else its second half.
export function title(text, props = {}) {
  const words = text.split(" ");
  const colon = text.indexOf(": ");
  const cut = colon > 0 ? colon + 1 : words.slice(0, Math.ceil(words.length / 2)).join(" ").length;
  return el("h1", { className: "title", ...props }, text.slice(0, cut), cut < text.length ? el("em", { textContent: text.slice(cut) }) : null);
}

export const heading = (text, props = {}) => el("h2", { className: "heading", textContent: text, ...props });

// A toggle in a row of choices; `on` marks the chosen one (also said by aria-pressed).
export function chip(label, { id, on = false, tone = "", onclick } = {}) {
  const b = el("button", { id, type: "button", className: `chip ${tone} ${on ? "on" : ""}`, textContent: label, onclick });
  b.setAttribute("aria-pressed", String(on));
  return b;
}
export const chips = (label, ...items) => el("div", { className: "chips" }, label ? el("span", { className: "chips-label", textContent: label }) : null, ...items);
export const toolbar = (...rows) => el("div", { className: "toolbar" }, ...rows);

// A picture card that links somewhere: overline, title and a line of tags.
// top: what it runs on (a console, tiny), over: what it is made on (a game), then its name, its tags and an optional status badge.
export const card = ({ id, href, image, top, over, name, tags = [], status }) => link({ id, className: "card", href },
  image ? img(image, CARD, { alt: "", loading: "lazy" }) : el("div", { className: "card-blank", textContent: over ?? name }),
  el("div", { className: "card-body" }, top ? el("span", { className: "card-top", textContent: top }) : null, over ? overline(over) : null,
    el("strong", { textContent: name }), el("span", { className: "tags" }, ...tags), status ?? null));

// A text card for a project: an optional photo, name, a short description, an optional progress meter and a line of tags.
export const projectCard = ({ id, href, image, name, text, progress, marks = [], tags = [] }) => link({ id, className: image ? "card project pictured" : "card project", href },
  image ? img(image, PROJECT, { alt: "", loading: "lazy" }) : null,
  el("div", { className: "card-body" }, el("strong", { textContent: name }), el("p", { className: "card-text", textContent: text }),
    progress ?? null, marks.length ? badges(...marks) : null, el("span", { className: "tags" }, ...tags)));

// A boxed label for something a project has (a port, mod sources), and a row of them.
export const badge = (text, tone = "") => el("span", { className: `badge ${tone}`, textContent: text });
export const badges = (...items) => el("span", { className: "badges" }, ...items);

// A label between the cards of one group, starting a new row.
export const part = (name, props = {}) => el("h4", { className: "group-part", textContent: name, ...props });

// How far along something is: a bar and the figure in words beside it.
export const meter = (percent, label) => el("div", { className: "meter", role: "img", ariaLabel: label },
  el("span", { className: "meter-bar" }, Object.assign(el("span"), { style: `width: ${Math.max(0, Math.min(100, percent))}%` })),
  el("span", { className: "meter-label", textContent: label }));

// Cards in columns: narrow picture cards by default, or wide text cards two across.
export const grid = (...children) => el("div", { className: "grid" }, ...children);
export const wideGrid = (...children) => el("div", { className: "grid wide" }, ...children);

// Cards under one heading, inside a grid: as wide as its cards, up to the grid's width.
export function group({ id, name, count, about }, ...cards) {
  const g = el("section", { id, className: "group" }, el("h3", {}, name, " ", el("span", { textContent: String(count) }),
    about ? el("small", { textContent: about }) : null), ...cards);
  // per column count: how many columns the group spans, and its rows (the name, then its rows of cards),
  // so groups side by side share the name's row and a name that wraps moves every card in the row
  for (const cols of [2, 3, 4]) {
    g.style.setProperty(`--span-${cols}`, Math.min(cards.length, cols));
    g.style.setProperty(`--rows-${cols}`, 1 + Math.ceil(cards.length / cols));
  }
  return g;
}

// The accent box beside a page's content: a heading, something at its right, and its content.
export const panel = ({ id, name, aside }, ...children) => el("aside", { id, className: "panel" },
  el("h2", { className: "panel-head" }, name, aside ?? null), ...children);

export const button = (label, props = {}) => el("button", { type: "button", className: "cta", textContent: label, ...props });
export const buttonLink = (label, props = {}, glyph) => link({ className: "cta", ...props }, glyph ? icon(glyph) : null, label);
export const note = (props, ...children) => el("p", { className: "note", ...props }, ...children);
export const backLink = (label, props = {}) => link({ className: "back", ...props }, icon("back"), label);

export const tiles = (props, ...children) => el("div", { className: "tiles", ...props }, ...children);

// A video player from another site, upright unless `wide`.
export const embed = ({ id, src, name, wide }) => el("iframe", { id, className: `embed ${wide ? "wide" : ""}`, src, title: name, loading: "lazy",
  allow: "encrypted-media; picture-in-picture; fullscreen", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" });
export const embeds = (props, ...children) => el("div", { className: "embeds", ...props }, ...children);

// A grey block that stands in for content while it loads; `shape` is one of ui.css's .skeleton shapes.
export const skeleton = (shape) => el("div", { className: `skeleton ${shape}` });
export function loading(...children) {
  const box = el("div", { className: "loading" }, ...children);
  box.setAttribute("aria-busy", "true");
  box.setAttribute("aria-label", "Loading");
  return box;
}

// Pictures side by side; `alt` is one text for all of them or a list with each one's; `sizes` how wide each shows.
export const gallery = (props, images, alt, name = "shot", sizes = GALLERY) => el("div", { className: "gallery", ...props },
  ...images.map((src, i) => img(src, sizes, { id: `${name}-${i + 1}`, alt: Array.isArray(alt) ? alt[i] : alt, loading: i < 2 ? "eager" : "lazy" })));

// A titled block the reader can fold, open to begin with.
export const fold = (name, ...children) => el("details", { className: "fold", open: true }, el("summary", { textContent: name }), ...children);

// Rows of facts. Up to three columns are a table; more would not fit a phone, so each column
// after the first becomes its own block: the column's name, then each row's name beside its cell
// there (empty cells left out).
export function table(id, head, rows) {
  if (head.length <= 3) return el("table", { id },
    el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { textContent: h })))),
    el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((c) => el("td", { textContent: c }))))));
  return el("div", { id, className: "facts" }, ...head.slice(1).map((name, i) => el("dl", {}, el("dt", { className: "facts-name", textContent: name }),
    ...rows.flatMap((r) => r[i + 1] === "" ? [] : [el("dt", { textContent: r[0] }), el("dd", { textContent: r[i + 1] })]))));
}

export const bullets = (id, items, kind = "ul") => el(kind, { id }, ...items.map((t) => el("li", {}, ...rich(t))));

// A square icon button that links out, named for screen readers; without a url it is shown off.
// An address given as `mail` ([name, domain]) is only put together when the button is used, so it is
// never written out in the page or its files for an address harvester to read.
export function iconLink({ id, name, url, mail, glyph }) {
  const node = url ? link({ id, className: "icon-link", href: url, title: name }, icon(glyph))
    : mail ? el("button", { id, type: "button", className: "icon-link", title: name,
        onclick: () => { location.href = `mailto:${mail.join("@")}`; } }, icon(glyph))
    : el("span", { id, className: "icon-link off", title: `${name}: Coming Soon` }, icon(glyph));
  node.setAttribute("aria-label", node.title);
  if (!url && !mail) node.setAttribute("aria-disabled", "true");
  return node;
}
