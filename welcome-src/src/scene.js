import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, EdgesGeometry, Fog, Group,
  IcosahedronGeometry, LineBasicMaterial, LineSegments, OctahedronGeometry, PerspectiveCamera,
  Points, PointsMaterial, Scene, TorusGeometry, WebGLRenderer,
} from "three";

const SKY = 0x38bdf8, BLUE = 0x4f7cff, ICE = 0xbae6fd;

export function startScene(canvas) {
  const small = matchMedia("(max-width: 640px)").matches;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  // Throws when WebGL is unavailable; the caller keeps the gradient.
  const renderer = new WebGLRenderer({ canvas, antialias: !small, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));

  const scene = new Scene();
  scene.fog = new Fog(0x060d22, 10, 34);
  const camera = new PerspectiveCamera(60, 1, 0.1, 60);
  const DEPTH = 60; // how far the camera travels from the top to the bottom of the page

  const line = (color, opacity) => new LineBasicMaterial({ color, transparent: true, opacity });
  const wire = (geo, color, opacity = 0.7) => new LineSegments(new EdgesGeometry(geo), line(color, opacity));

  // Seeded random, so the composition is the same on every visit.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // Network of nodes lining a tunnel along the camera path.
  const count = small ? 260 : 620;
  const nodes = [];
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2, r = 3.5 + rand() * 7;
    nodes.push([Math.cos(a) * r, Math.sin(a) * r, 8 - rand() * (DEPTH + 30)]);
  }
  const points = new BufferGeometry();
  points.setAttribute("position", new BufferAttribute(new Float32Array(nodes.flat()), 3));
  scene.add(new Points(points, new PointsMaterial({
    color: new Color(ICE), size: 0.09, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false,
  })));
  const links = [];
  for (let i = 0; i < count; i++) {
    let made = 0;
    for (let j = i + 1; j < count && made < 2; j++) {
      const d = Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1], nodes[i][2] - nodes[j][2]);
      if (d < 3.4) { links.push(...nodes[i], ...nodes[j]); made++; }
    }
  }
  const web = new BufferGeometry();
  web.setAttribute("position", new BufferAttribute(new Float32Array(links), 3));
  scene.add(new LineSegments(web, line(BLUE, 0.28)));

  // One landmark per section: globe, cluster, rings, core.
  const spinners = [];
  const station = (z, x, y, ...parts) => {
    const g = new Group();
    g.add(...parts);
    g.position.set(x, y, z);
    g.userData = { x, y };
    scene.add(g);
    spinners.push(g);
    return g;
  };
  const globe = station(-9, 0, 0, wire(new IcosahedronGeometry(2.8, 2), SKY, 0.55), wire(new IcosahedronGeometry(1.5, 0), ICE));
  const cluster = station(-29, 0, 0, ...Array.from({ length: 9 }, (_, i) => {
    const m = wire(new OctahedronGeometry(0.45 + rand() * 0.45), i % 2 ? SKY : ICE, 0.85);
    m.position.set((rand() - 0.5) * 4.5, (rand() - 0.5) * 4.5, (rand() - 0.5) * 3);
    return m;
  }));
  const rings = station(-49, 0, 0, ...[1.3, 2.1, 2.9].map((r, i) => {
    const m = wire(new TorusGeometry(r, 0.07, 4, 48), i === 1 ? ICE : SKY, 0.75);
    m.rotation.set(i * 0.7, i * 0.5, 0);
    return m;
  }));
  const core = station(-69, 0, 0, wire(new IcosahedronGeometry(3.2, 1), BLUE, 0.9), wire(new OctahedronGeometry(1.8), ICE));

  function layout() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Wide screens: landmarks sit beside the text. Tall screens: above it.
    const wide = camera.aspect > 1;
    [[globe, 1], [cluster, 1], [rings, -1], [core, 0]].forEach(([g, side]) => {
      g.userData.x = wide ? side * 3.8 : 0;
      g.userData.y = wide || !side ? 0 : 2.6;
      g.scale.setScalar(wide ? 1 : 0.55);
    });
  }

  const progress = () => scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
  let eased = progress(), frame = 0, last = 0, clock = 0;

  function draw() {
    camera.position.set(Math.sin(eased * Math.PI * 2) * 0.6, 0, 1 - eased * DEPTH);
    camera.rotation.z = eased * 0.25;
    spinners.forEach((g, i) => {
      g.rotation.set(clock * 0.07 + eased * 2 + i, clock * 0.11 + eased * 4, 0);
      g.position.set(g.userData.x, g.userData.y, g.position.z);
    });
    renderer.render(scene, camera);
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    clock += dt;
    eased += (progress() - eased) * Math.min(1, dt * 6);
    draw();
    frame = requestAnimationFrame(tick);
  }

  // Reduced motion: a single still frame, no loop and no scroll-driven movement.
  function run() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (document.hidden) return;
    if (still.matches) { eased = 0; clock = 0; draw(); }
    else { last = performance.now(); frame = requestAnimationFrame(tick); }
  }

  layout();
  run();
  canvas.classList.add("ready");
  addEventListener("resize", () => { layout(); draw(); });
  document.addEventListener("visibilitychange", run);
  still.addEventListener("change", run);
  canvas.addEventListener("webglcontextlost", () => { cancelAnimationFrame(frame); canvas.classList.remove("ready"); });
}
