import * as THREE from "./three.module.min.js";

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------
const params = new URLSearchParams(location.search);
let name = (params.get("name") || "Nikhila").trim();
name = name.charAt(0).toUpperCase() + name.slice(1);
const to = params.get("to") || "f";
const LIT = window.ROSE_LITERAL || {};
const phrases = [];
window.ROSE_LANGUAGES.forEach((l) => {
  const t = l.text || (to === "m" ? l.m : to === "f" ? l.f : null);
  if (t) phrases.push({ lang: l.lang, text: t.split("{n}").join(name), lit: LIT[l.lang] });
});
const english = "I like you, " + name;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

const segmenter = window.Intl && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const graphemes = (s) => (segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s));
// Scripts whose letters join or reorder: drawn as one straight run instead of letter by letter.
const JOINED = /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF]/;

// ---------------------------------------------------------------------------
// Shapes (petal outline in local units, base at 0,0, tip up at -y)
// ---------------------------------------------------------------------------
const PETAL = { start: [0, 0], segs: [
  [[-30, -10], [-52, -55], [-42, -92]],
  [[-34, -114], [-12, -114], [0, -104]],
  [[12, -114], [34, -114], [42, -92]],
  [[52, -55], [30, -10], [0, 0]],
] };
const BOX = { x: -64, y: -126, w: 128, h: 132 }; // texture covers this area of the shape

function bezier(p0, c1, c2, p, t) {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p[0],
    u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p[1],
  ];
}
function polyline(shape, scale, map) {
  const pts = [map(shape.start[0] * scale, shape.start[1] * scale)];
  let cur = shape.start;
  for (const [c1, c2, p] of shape.segs) {
    for (let i = 1; i <= 40; i++) {
      const q = bezier(cur, c1, c2, p, i / 40);
      pts.push(map(q[0] * scale, q[1] * scale));
    }
    cur = p;
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, L: cum[cum.length - 1] };
}
function pointAt(path, s) {
  const { pts, cum } = path;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m; else hi = m; }
  const f = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
  const a = pts[lo], b = pts[hi];
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

// Draw sentences along a path. Returns the sentences drawn with points for tap lookup.
function writeAlong(ctx, path, size, color, startCursor, highlight) {
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.textBaseline = "alphabetic";
  const out = [];
  let s = size * 0.3, cursor = startCursor;
  const up = (a) => [Math.sin(a) * size * 0.35, -Math.cos(a) * size * 0.35];
  const sep = "  ·  ", sepW = ctx.measureText(sep).width;
  while (s < path.L) {
    const i = cursor++ % phrases.length;
    const text = phrases[i].text;
    const hit = { i, pts: [] };
    const hi = highlight && highlight(out.length);
    ctx.fillStyle = hi ? "#ffffff" : color;
    if (hi) { ctx.save(); ctx.shadowColor = "rgba(255,255,255,.9)"; ctx.shadowBlur = size * 0.6; }
    if (JOINED.test(text)) {
      const w = ctx.measureText(text).width;
      if (s + w > path.L) { if (hi) ctx.restore(); break; }
      const a = pointAt(path, s), b = pointAt(path, s + w);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(ang); ctx.textAlign = "left"; ctx.fillText(text, 0, 0); ctx.restore();
      const u = up(ang);
      for (let k = 0; k <= 4; k++) hit.pts.push([a.x + (b.x - a.x) * k / 4 + u[0], a.y + (b.y - a.y) * k / 4 + u[1]]);
      s += w;
    } else {
      ctx.textAlign = "center";
      for (const g of graphemes(text)) {
        const w = ctx.measureText(g).width;
        if (s + w > path.L) break;
        const m = pointAt(path, s + w / 2);
        ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.a); ctx.fillText(g, 0, 0); ctx.restore();
        const u = up(m.a);
        hit.pts.push([m.x + u[0], m.y + u[1]]);
        s += w;
      }
    }
    if (hi) ctx.restore();
    out.push(hit);
    s += sepW;
  }
  return { hits: out, cursor };
}

// ---------------------------------------------------------------------------
// Petal textures
// ---------------------------------------------------------------------------
const CONTOURS = [1, 0.84, 0.68, 0.52, 0.36];
let cursor = 0;

function makePetal(ring, px) {
  const W = px, H = Math.round(px * BOX.h / BOX.w), k = W / BOX.w;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const map = (x, y) => [(x - BOX.x) * k, (y - BOX.y) * k];
  const start = cursor;
  const lines = ring.colors.map((color, ci) => ({
    path: polyline(PETAL, CONTOURS[ci], map),
    size: ((ci === 0 ? 6.4 : 5.4 - ci * 0.25) / ring.s) * k,
    color,
  }));

  function draw(hiLine, hiIndex) {
    ctx.clearRect(0, 0, W, H);
    // Velvet body: dark at the base, deep crimson toward the rim.
    const outline = polyline(PETAL, 1, map);
    ctx.beginPath();
    outline.pts.forEach((p, n) => (n ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    const base = map(0, 0), tip = map(0, -112);
    const g = ctx.createLinearGradient(base[0], base[1], tip[0], tip[1]);
    g.addColorStop(0, "#090205"); g.addColorStop(0.45, "#2a0510"); g.addColorStop(1, "#4d0a1d");
    ctx.fillStyle = g; ctx.fill();
    const r = ctx.createRadialGradient(base[0], base[1] - 70 * k, 4 * k, base[0], base[1] - 70 * k, 60 * k);
    r.addColorStop(0, "rgba(140,20,50,.35)"); r.addColorStop(1, "rgba(140,20,50,0)");
    ctx.fillStyle = r; ctx.fill();

    let c = start;
    ctx.shadowColor = "rgba(255,70,110,.55)";
    ctx.shadowBlur = 2.5 * k;
    const hits = lines.map((ln, li) => {
      const res = writeAlong(ctx, ln.path, ln.size, ln.color, c, li === hiLine ? (n) => n === hiIndex : null);
      c = res.cursor;
      return res.hits;
    });
    ctx.shadowBlur = 0;
    return { hits, end: c };
  }

  const first = draw(-1, -1);
  cursor = first.end;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, hits: first.hits, draw, W, H };
}

// Curved petal surface: cupped across, tip curled outward. +Z faces the rose center.
function petalGeometry(cup, curl) {
  const w = BOX.w / 100, h = BOX.h / 100;
  const g = new THREE.PlaneGeometry(w, h, 16, 20);
  const baseY = -h / 2 + (0 - BOX.y - BOX.h) / -100; // plane y of the petal base
  g.translate(0, -baseY, 0);
  const pos = g.attributes.position;
  const colors = [];
  for (let n = 0; n < pos.count; n++) {
    const x = pos.getX(n), y = pos.getY(n);
    const v = Math.max(0, y / 1.15), xn = x / 0.6;
    const z = cup * xn * xn * (0.3 + 0.7 * Math.min(v, 1)) - curl * Math.pow(Math.max(0, v - 0.5), 2) * 2;
    pos.setZ(n, z);
    const shade = (0.5 + 0.5 * Math.min(v, 1)) * (1 - 0.22 * Math.min(xn * xn, 1));
    colors.push(shade, shade, shade);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
const canvas = document.getElementById("gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
const rose = new THREE.Group();
scene.add(rose);

// Outer ring opens first and widest; the center stays tightly wrapped.
const RINGS = [
  { n: 7, s: 1.22, off: 0.20, turn: 0,  open: 1.32, delay: 0.25, cup: 0.16, curl: 0.38, px: 640, colors: ["#ff6f8c", "#f44d70", "#e03358", "#c42446", "#9d1836"] },
  { n: 6, s: 1.04, off: 0.15, turn: 28, open: 1.05, delay: 0.75, cup: 0.20, curl: 0.26, px: 576, colors: ["#ff7d97", "#f8587a", "#e73d61", "#c92a4c"] },
  { n: 5, s: 0.88, off: 0.11, turn: 10, open: 0.76, delay: 1.20, cup: 0.24, curl: 0.16, px: 512, colors: ["#ff8ea6", "#fb6585", "#ec476b", "#cf3254"] },
  { n: 5, s: 0.70, off: 0.07, turn: 46, open: 0.46, delay: 1.60, cup: 0.28, curl: 0.06, px: 384, colors: ["#ffa1b5", "#ff7896", "#f2577a"] },
  { n: 4, s: 0.52, off: 0.04, turn: 14, open: 0.24, delay: 1.95, cup: 0.30, curl: 0,    px: 320, colors: ["#ffb3c3", "#ff8aa4"] },
  { n: 3, s: 0.38, off: 0.015, turn: 75, open: 0.10, delay: 2.25, cup: 0.32, curl: 0,   px: 256, colors: ["#ffc2cf", "#ff97ae"] },
];

const petals = [];
const pickables = [];
RINGS.forEach((ring, ri) => {
  const geo = petalGeometry(ring.cup, ring.curl);
  for (let j = 0; j < ring.n; j++) {
    const p = makePetal(ring, ring.px);
    const front = new THREE.MeshBasicMaterial({ map: p.tex, vertexColors: true, alphaTest: 0.35, side: THREE.FrontSide });
    const back = new THREE.MeshBasicMaterial({ map: p.tex, color: 0x5a2030, alphaTest: 0.35, side: THREE.BackSide });
    const pivot = new THREE.Object3D();
    pivot.rotation.y = THREE.MathUtils.degToRad(j * 360 / ring.n + ring.turn);
    const hinge = new THREE.Object3D();
    hinge.position.set(0, ri * 0.01, -ring.off);
    hinge.scale.setScalar(ring.s);
    const mf = new THREE.Mesh(geo, front), mb = new THREE.Mesh(geo, back);
    hinge.add(mf, mb);
    pivot.add(hinge);
    rose.add(pivot);
    const petal = { ...p, hinge, ring, delay: ring.delay + j * 0.06, closed: 0.05 + ri * 0.01 };
    hinge.rotation.x = -petal.closed;
    mf.userData.petal = mb.userData.petal = petal;
    pickables.push(mf, mb);
    petals.push(petal);
  }
});

// Sepals: five green points under the petals.
(function sepals() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0, "#0e2a14"); g.addColorStop(1, "#3f8a4f");
  x.fillStyle = g;
  x.beginPath(); x.moveTo(64, 256); x.bezierCurveTo(10, 200, 30, 80, 64, 0); x.bezierCurveTo(98, 80, 118, 200, 64, 256); x.fill();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(0.45, 0.9, 4, 8); geo.translate(0, 0.45, 0);
  const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide });
  for (let j = 0; j < 5; j++) {
    const pivot = new THREE.Object3D(); pivot.rotation.y = j * Math.PI * 2 / 5 + 0.3;
    const h = new THREE.Object3D(); h.position.z = -0.12; h.position.y = -0.05; h.rotation.x = -2.05;
    h.add(new THREE.Mesh(geo, mat)); pivot.add(h); rose.add(pivot);
  }
})();

// Stem made of green text, running down out of the frame.
(function stem() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 1024;
  const x = c.getContext("2d");
  x.fillStyle = "#0f2a17"; x.fillRect(0, 0, 256, 1024);
  x.font = `600 34px ${FONT}`; x.fillStyle = "#6fc07c";
  for (let col = 0; col < 4; col++) {
    x.save(); x.translate(20 + col * 64, 0); x.rotate(Math.PI / 2);
    let s = "", n = col * 7;
    while (s.length < 60) s += phrases[n++ % phrases.length].text + " · ";
    x.fillText(s, 0, 0); x.restore();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1, 6);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 18, 14, 1, true), new THREE.MeshBasicMaterial({ map: tex }));
  m.position.y = -9;
  rose.add(m);
})();

// Drifting sparkles.
const sparkles = (function () {
  const N = 140, pos = new Float32Array(N * 3), speed = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    const r = 0.6 + Math.random() * 2.4, a = Math.random() * Math.PI * 2;
    pos[n * 3] = Math.cos(a) * r; pos[n * 3 + 1] = -1.5 + Math.random() * 4; pos[n * 3 + 2] = Math.sin(a) * r;
    speed[n] = 0.05 + Math.random() * 0.12;
  }
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,220,230,1)"); g.addColorStop(0.3, "rgba(255,120,150,.6)"); g.addColorStop(1, "rgba(255,80,120,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ size: 0.07, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const pts = new THREE.Points(geo, mat);
  scene.add(pts);
  return { pts, pos, speed, mat, N };
})();

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
const view = { elev: 0.22, target: new THREE.Vector3(0, 0.15, 0), dist: 6 };
const zoom = { t: 0, from: null, to: null, active: false, dir: 0 };

function frame() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const vf = THREE.MathUtils.degToRad(camera.fov);
  const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  view.dist = Math.max(1.85 / Math.tan(hf / 2), 2.0 / Math.tan(vf / 2));
  camera.updateProjectionMatrix();
}
function baseCamera(elev, out) {
  // Look a little below the rose so it sits in the upper part of the screen.
  const t = view.target.clone().add(new THREE.Vector3(0, -0.35, 0));
  const p = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev)).multiplyScalar(view.dist).add(t);
  out.pos = p; out.look = t;
  return out;
}

// ---------------------------------------------------------------------------
// Animation loop
// ---------------------------------------------------------------------------
const ease = (t) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
let start = 0, last = 0, spin = 0, running = true, visible = true;
const hint = document.getElementById("hint");
const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
let slowFrames = 0, measured = 0;

function tick(now) {
  if (!running) return;
  requestAnimationFrame(tick);
  if (!visible) { last = now; return; }
  if (!start) start = now;
  const dt = Math.min((now - (last || now)) / 1000, 0.05);
  last = now;
  const t = (now - start) / 1000;

  // Drop resolution on slow phones after the first seconds.
  if (t > 1 && t < 4 && pixelRatio > 1.25) {
    measured++; if (dt > 0.024) slowFrames++;
    if (measured === 60 && slowFrames > 20) { pixelRatio = 1.25; renderer.setPixelRatio(pixelRatio); frame(); }
  }

  for (const p of petals) {
    const k = ease((t - p.delay) / 2.8);
    p.hinge.rotation.x = -(p.closed + (p.ring.open - p.closed) * k);
  }
  const b = ease(t / 4.5);
  rose.scale.setScalar(0.72 + 0.28 * b);
  if (!zoom.active && !zoom.dir) spin += dt * 0.16;
  rose.rotation.y = spin;
  if (t > 4.6 && !hint.classList.contains("on")) hint.classList.add("on");

  sparkles.mat.opacity = 0.85 * ease((t - 1.5) / 2);
  for (let n = 0; n < sparkles.N; n++) {
    let y = sparkles.pos[n * 3 + 1] + sparkles.speed[n] * dt;
    if (y > 2.6) y = -1.5;
    sparkles.pos[n * 3 + 1] = y;
  }
  sparkles.pts.geometry.attributes.position.needsUpdate = true;
  sparkles.pts.rotation.y = -spin * 0.4;

  baseCamera(0.25 + 0.7 * b, cam);
  if (zoom.dir) {
    zoom.t = Math.min(1, zoom.t + dt / 0.9);
    const k = easeIO(zoom.dir > 0 ? zoom.t : 1 - zoom.t);
    camera.position.lerpVectors(cam.pos, zoom.pos, k);
    camera.lookAt(new THREE.Vector3().lerpVectors(cam.look, zoom.look, k));
    if (zoom.t >= 1 && zoom.dir < 0) { zoom.dir = 0; zoom.active = false; }
  } else {
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
  }
  renderer.render(scene, camera);
}

frame();
canvas.classList.add("ready");
document.getElementById("loading").remove();
requestAnimationFrame(tick);
let lastW = window.innerWidth, lastH = window.innerHeight;
window.addEventListener("resize", () => {
  if (window.innerWidth === lastW && Math.abs(window.innerHeight - lastH) < 120) return;
  lastW = window.innerWidth; lastH = window.innerHeight;
  frame();
  buildStem();
});
new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(canvas);
document.addEventListener("visibilitychange", () => { visible = !document.hidden; });

// ---------------------------------------------------------------------------
// Tap: zoom in on the sentence and explain it
// ---------------------------------------------------------------------------
const root = document.documentElement;
const card = {
  lang: document.getElementById("card-lang"), native: document.getElementById("card-native"),
  en: document.getElementById("card-en"), lit: document.getElementById("card-lit"),
};
function showCard(p) {
  card.lang.textContent = p.lang;
  card.native.textContent = p.text;
  card.en.textContent = p.lang === "English" ? "" : "English: " + english;
  card.lit.textContent = p.lit ? "Word for word: \u201C" + p.lit + "\u201D" : "";
  root.classList.add("zoomed");
}

const raycaster = new THREE.Raycaster();
let zoomedPetal = null, zoomedDom = null;

function tapRose(x, y) {
  const r = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(pickables, false)[0];
  if (!hit || !hit.uv) return false;
  const petal = hit.object.userData.petal;
  const px = hit.uv.x * petal.W, py = (1 - hit.uv.y) * petal.H;
  let best = null, bd = Infinity;
  petal.hits.forEach((line, li) => line.forEach((s, si) => s.pts.forEach((q) => {
    const d = (q[0] - px) ** 2 + (q[1] - py) ** 2;
    if (d < bd) { bd = d; best = { li, si, i: s.i }; }
  })));
  if (!best) return false;

  petal.draw(best.li, best.si);
  petal.tex.needsUpdate = true;
  zoomedPetal = petal;

  const point = hit.point.clone();
  const dir = camera.position.clone().sub(point).normalize();
  zoom.pos = point.clone().add(dir.multiplyScalar(view.dist * 0.36));
  zoom.look = point;
  zoom.t = 0; zoom.dir = 1; zoom.active = true;
  showCard(phrases[best.i]);
  return true;
}

function unzoomRose() {
  zoom.t = 0; zoom.dir = -1;
  const p = zoomedPetal; zoomedPetal = null;
  setTimeout(() => { p.draw(-1, -1); p.tex.needsUpdate = true; }, 500);
  root.classList.remove("zoomed");
}

// Leaves and stem are flat page content: zoom them with a CSS transform.
function nearestSentence(x, y) {
  for (let r = 0; r <= 40; r += 8) {
    const steps = r ? 8 : 1;
    for (let n = 0; n < steps; n++) {
      const a = n / steps * Math.PI * 2;
      for (const h of document.elementsFromPoint(x + r * Math.cos(a), y + r * Math.sin(a))) {
        const t = h.closest && h.closest("tspan[data-i]");
        if (t) return t;
      }
    }
  }
  return null;
}
function tapDom(x, y) {
  const span = nearestSentence(x, y);
  if (!span) return;
  const cont = span.closest(".zoomable");
  const r = cont.getBoundingClientRect();
  cont.style.transformOrigin = (x - r.left) + "px " + (y - r.top) + "px";
  cont.style.transform = "translate(" + (innerWidth / 2 - x) + "px," + (innerHeight * 0.34 - y) + "px) scale(2.5)";
  cont.classList.add("zoom-target");
  span.classList.add("hit");
  zoomedDom = { cont, span };
  showCard(phrases[+span.getAttribute("data-i")]);
}
function unzoomDom() {
  const z = zoomedDom; zoomedDom = null;
  z.cont.style.transform = "";
  z.span.classList.remove("hit");
  setTimeout(() => z.cont.classList.remove("zoom-target"), 800);
  root.classList.remove("zoomed");
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#share")) return;
  if (zoomedPetal) return unzoomRose();
  if (zoomedDom) return unzoomDom();
  if (e.target === canvas) { if (tapRose(e.clientX, e.clientY)) return; }
  tapDom(e.clientX, e.clientY);
});

// ---------------------------------------------------------------------------
// Below the rose: stem and photo leaves, revealed one by one on scroll
// ---------------------------------------------------------------------------
const NS = "http://www.w3.org/2000/svg", XL = "http://www.w3.org/1999/xlink";
function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
let svgCursor = 0, pid = 0;
function svgAlong(svg, d, size, color) {
  const defs = svg.querySelector("defs") || el("defs", {}, svg);
  const id = "p" + pid++;
  const p = el("path", { id, d, fill: "none" }, defs);
  const need = p.getTotalLength() / (size * 0.42) + 8;
  const t = el("text", { "font-size": size, fill: color }, svg);
  const tp = el("textPath", { href: "#" + id }, t);
  tp.setAttributeNS(XL, "xlink:href", "#" + id);
  let chars = 0;
  while (chars < need) {
    const i = svgCursor++ % phrases.length;
    const s = el("tspan", { "data-i": i }, tp);
    s.textContent = phrases[i].text + "  ·  ";
    chars += s.textContent.length;
  }
}
const LEAF = { start: [0, 0], segs: [[[35, -42], [115, -52], [165, 0]], [[115, 52], [35, 42], [0, 0]]] };
function shapeD(shape, s, rot, tx, ty) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  const f = (p) => [(p[0] * s * c - p[1] * s * sn + tx).toFixed(2), (p[0] * s * sn + p[1] * s * c + ty).toFixed(2)].join(",");
  return "M" + f(shape.start) + shape.segs.map((seg) => " C" + seg.map(f).join(" ")).join("") + " Z";
}
function setPhoto(img, srcs) {
  const probe = new Image();
  probe.onload = () => { img.setAttribute("href", srcs[0]); img.setAttributeNS(XL, "xlink:href", srcs[0]); };
  probe.onerror = () => { if (srcs.length > 1) setPhoto(img, srcs.slice(1)); };
  probe.src = srcs[0];
}

const leavesEl = document.getElementById("leaves");
for (let i = 0; i < 5; i++) {
  const right = i % 2 === 1;
  const blk = document.createElement("div");
  blk.className = "leafblk zoomable";
  leavesEl.appendChild(blk);
  const svg = el("svg", { viewBox: "0 0 400 300" }, blk);
  const d = shapeD(LEAF, 1.35, (right ? -28 : -152) * Math.PI / 180, 200, 275);
  const defs = el("defs", {}, svg);
  el("path", { d }, el("clipPath", { id: "leafclip" + i }, defs));
  const bb = el("path", { d }, defs).getBBox();
  const g = el("g", { class: "leafg", style: "--r:" + (right ? -35 : 35) + "deg" }, svg);
  el("path", { d, fill: "url(#leafgrad)" }, g);
  const img = el("image", { x: bb.x, y: bb.y, width: bb.width, height: bb.height, preserveAspectRatio: "xMidYMid slice", "clip-path": "url(#leafclip" + i + ")" }, g);
  setPhoto(img, ["leaf" + (i + 1) + ".jpg", "photos/leaf" + (i + 1) + ".jpg"]);
  el("path", { d, fill: "none", stroke: "#2f6b3c", "stroke-width": 1.6 }, g);
  svgAlong(g, d, 7, "#8fe09c");
}
document.getElementById("end-text").textContent = english;
document.getElementById("end-count").textContent = "in " + phrases.length + " languages";

const stemwrap = document.getElementById("stemwrap");
function buildStem() {
  const top = document.getElementById("bloom").offsetHeight;
  const last = leavesEl.lastElementChild;
  const bottom = last.offsetTop + last.offsetHeight * (275 / 300);
  const H = bottom - top, W = document.documentElement.clientWidth;
  stemwrap.style.top = top + "px";
  stemwrap.style.height = H + "px";
  stemwrap.innerHTML = "";
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" }, stemwrap);
  [-3, 3].forEach((dx, n) => svgAlong(svg, `M${W / 2 + dx},0 L${W / 2 + dx},${H.toFixed(0)}`, 7, ["#4f9e5e", "#6fc07c"][n]));
}
buildStem();

const io = new IntersectionObserver((entries) => {
  entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("shown"); io.unobserve(e.target); } });
}, { threshold: 0.45 });
document.querySelectorAll(".leafblk").forEach((b) => io.observe(b));

function onScroll() {
  if (window.scrollY > 30) { root.classList.add("scrolled"); window.removeEventListener("scroll", onScroll); }
}
window.addEventListener("scroll", onScroll, { passive: true });

// ---------------------------------------------------------------------------
// Share
// ---------------------------------------------------------------------------
const share = document.getElementById("share");
share.addEventListener("click", () => {
  const url = location.href;
  if (navigator.share) navigator.share({ title: "A rose for " + name, url }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => { share.textContent = "Link copied"; });
});
