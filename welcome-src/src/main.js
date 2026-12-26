import "@fontsource-variable/plus-jakarta-sans";
import "./style.css";
import "./roles.js";

document.getElementById("year").textContent = new Date().getFullYear();

// The page is complete without 3D; the scene loads afterwards and any failure
// (no WebGL, blocked chunk) leaves the CSS gradient background in place.
const start = () =>
  import("./scene.js")
    .then((m) => m.startScene(document.getElementById("scene")))
    .catch((err) => console.warn("3D background unavailable:", err.message));

if (document.readyState === "complete") start();
else addEventListener("load", start, { once: true });
