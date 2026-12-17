// Puts the header and footer on the page.
import { header } from "./components/header.js";
import { footer } from "./components/footer.js";

if (!document.getElementById("header")) document.body.prepend(header());   // the build puts it in the page
document.getElementById("main").append(footer());
