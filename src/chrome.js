// Puts the header and footer on the page, and counts the links followed from it.
import { header } from "./components/header.js";
import { footer } from "./components/footer.js";
import { countClicks } from "./components/clicks.js";

if (!document.getElementById("header")) document.body.prepend(header());   // the build puts it in the page
document.getElementById("main").append(footer());
countClicks();
