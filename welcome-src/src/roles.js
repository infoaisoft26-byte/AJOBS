// Scroll-driven 3D for the image cards. Plain CSS transforms, so it works
// without WebGL. With reduced motion or a very short screen the cards stay a
// normal grid (see style.css).
const section = document.getElementById("roles");
const deck = section.querySelector(".deck");
const cards = [...deck.children];
const bar = section.querySelector(".meter span");
const collage = document.querySelector(".collage");
const portraits = [...document.querySelectorAll(".portrait")];
const still = matchMedia("(prefers-reduced-motion: reduce)");
const short = matchMedia("(max-height: 520px)");
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
let flow = false, frame = 0;

const travel = () => Math.max(1, section.offsetHeight - innerHeight);

function update() {
  frame = 0;
  if (still.matches) return;
  collage.style.setProperty("--sy", clamp(scrollY / innerHeight).toFixed(3));
  portraits.forEach((el) => {
    const r = el.getBoundingClientRect();
    el.style.setProperty("--turn", clamp((r.top + r.height / 2) / innerHeight - 0.5, -0.5, 0.5).toFixed(3));
  });
  if (!flow) return;
  const p = clamp(-section.getBoundingClientRect().top / travel());
  const at = p * (cards.length - 1);
  const step = cards[0].offsetWidth * 0.78;
  cards.forEach((card, i) => {
    const d = i - at, far = Math.abs(d);
    card.style.transform = `translate(-50%,-50%) translate3d(${(d * step).toFixed(1)}px,0,${(-far * 260).toFixed(1)}px) rotateY(${(-clamp(d, -1, 1) * 38).toFixed(1)}deg)`;
    card.style.opacity = clamp(1 - (far - 0.6) * 0.4).toFixed(2);
    card.style.visibility = far > 3 ? "hidden" : "";
    card.style.zIndex = String(100 - Math.round(far * 10));
  });
  bar.style.transform = `scaleX(${p.toFixed(3)})`;
}
const schedule = () => { frame ||= requestAnimationFrame(update); };

function setMode() {
  flow = !still.matches && !short.matches;
  section.classList.toggle("flow", flow);
  if (!flow) cards.forEach((c) => c.removeAttribute("style"));
  update();
}

// Keyboard users: bring the focused card to the front.
deck.addEventListener("focusin", (e) => {
  if (!flow || !e.target.matches(":focus-visible")) return;
  const i = cards.indexOf(e.target.closest(".card"));
  const top = section.getBoundingClientRect().top + scrollY;
  scrollTo({ top: top + (i / (cards.length - 1)) * travel(), behavior: "instant" });
});

// Gentle pointer tilt on the hero cards (mouse only).
addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse" || still.matches || scrollY > innerHeight) return;
  collage.style.setProperty("--px", (e.clientX / innerWidth - 0.5).toFixed(3));
  collage.style.setProperty("--py", (e.clientY / innerHeight - 0.5).toFixed(3));
}, { passive: true });

addEventListener("scroll", schedule, { passive: true });
addEventListener("resize", setMode);
still.addEventListener("change", setMode);
setMode();
