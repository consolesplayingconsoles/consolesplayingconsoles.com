// The news: every post newest first, each cut at about a screen with a link to its own page, and one page per post.
import { section, wanted, get } from "./here.js";
import { feed, loadCards, newsPost } from "./components/post.js";
import { lead, copy, backLink, buttonLink, skeleton, loading } from "./ui/ui.js";

// In the feed a post shows about a screen of itself; one longer fades out into a link to its page (told again as it
// grows: pictures and videos load after it is drawn).
const teaser = (p, post) => {
  post.classList.add("teaser");
  post.append(buttonLink("Read More", { id: `post-${p.id}-more`, className: "cta more", href: `${p.id}/` }));
  new ResizeObserver(() => post.classList.toggle("cut", post.scrollHeight > post.clientHeight + 1)).observe(post);
  return post;
};

const view = document.getElementById("view");

view.replaceChildren(loading(skeleton("line"), skeleton("side"), skeleton("side")));
try {
  const posts = await get("entries.json");
  const one = posts.find((p) => p.id === wanted());
  await loadCards(one ? [one] : posts);
  view.replaceChildren(...(one ? [backLink(section.back, { id: "back", href: "./" }), feed({ id: "post" }, newsPost(one, true))]
    : [lead(section.tagline, { id: "tagline" }), feed({ id: "posts" }, ...posts.map((p) => teaser(p, newsPost(p))))]));
} catch (e) {
  view.replaceChildren(copy(`This page could not load: ${e.message}`, { id: "load-error" }));
}
